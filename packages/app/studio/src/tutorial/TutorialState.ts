import {int, isDefined, isInstanceOf, Option} from "@opendaw/lib-std"
import {Address} from "@opendaw/lib-box"
import {ppqn} from "@opendaw/lib-dsp"
import {AudioRegionBox, AudioUnitBox, NoteRegionBox} from "@opendaw/studio-boxes"
import {EffectDeviceBox, InstrumentBox} from "@opendaw/studio-adapters"
import {Project} from "@opendaw/studio-core"
import {
    Tutorial, TutorialAction, TutorialActionOf, TutorialEffectAction, TutorialInstrumentAction, TutorialNote
} from "./Tutorial"
import {EffectChain, NoteIssue, TutorialChecks} from "./TutorialChecks"

export type TutorialDevice = InstrumentBox | EffectDeviceBox

// "loop" is the length it had when it was placed
export type TutorialSample = { readonly unit: AudioUnitBox, readonly region: AudioRegionBox, readonly loop: ppqn }

export type TutorialPosition = {
    readonly headline: string
    readonly text: string
    readonly action: TutorialAction
    readonly chapter: int
    readonly chapters: int
    readonly step: int
    readonly steps: int
}

const isEffectAction = (action: TutorialAction): action is TutorialEffectAction =>
    action.type === "add-effect" || action.type === "add-midi-effect" || action.type === "add-script"

// what the project already has of a tutorial, the open step is the first one with a missing result
export class TutorialState {
    // the first step whose result a project does not have
    static missingIn(project: Project, tutorial: Tutorial): Option<TutorialPosition> {
        const state = new TutorialState(project, tutorial)
        state.#positions.filter(({action}) => action.type === "listen").forEach(position => state.markConfirmed(position))
        return state.find(false)
    }

    readonly #project: Project
    readonly #positions: ReadonlyArray<TutorialPosition>
    readonly #instruments: Map<string, AudioUnitBox>
    readonly #effects: Map<string, EffectDeviceBox>
    readonly #regions: Map<string, NoteRegionBox>
    readonly #regionOwners: Map<string, AudioUnitBox>
    readonly #samples: Map<string, TutorialSample>
    // outlives a deletion, undo brings back a new box with the same id
    readonly #addresses: Map<string, Address>
    readonly #confirmed: Set<TutorialPosition>

    constructor(project: Project,
                {chapters}: Tutorial) {
        this.#project = project
        this.#positions = chapters.flatMap(({headline, steps}, chapter) => steps.map(({text, action}, step) =>
            ({headline, text, action, chapter, chapters: chapters.length, step, steps: steps.length})))
        this.#instruments = new Map()
        this.#effects = new Map()
        this.#regions = new Map()
        this.#regionOwners = new Map()
        this.#samples = new Map()
        this.#addresses = new Map()
        this.#confirmed = new Set()
    }

    get project(): Project {return this.#project}

    // a device picked in the open Device Browser can still be cancelled
    find(isBrowsing: boolean): Option<TutorialPosition> {
        return Option.wrap(this.#positions.find(position => !this.#isDone(position, isBrowsing)))
    }

    instrument(name: string): AudioUnitBox {return Option.wrap(this.#instruments.get(name)).unwrap("tutorial instrument")}
    unitOf(device: string): AudioUnitBox {
        const owner = this.#positions.map(({action}) => action)
            .filter(isEffectAction).find(({as}) => as === device)
        return this.instrument(isDefined(owner) ? owner.instrument : device)
    }
    // an instrument or a sample
    track(name: string): AudioUnitBox {return this.sample(name).mapOr(({unit}) => unit, () => this.instrument(name))}
    region(name: string): NoteRegionBox {return Option.wrap(this.#regions.get(name)).unwrap("tutorial region")}
    regionOwner(name: string): AudioUnitBox {return Option.wrap(this.#regionOwners.get(name)).unwrap("tutorial region owner")}
    sample(name: string): Option<TutorialSample> {return Option.wrap(this.#samples.get(name))}
    device(name: string): TutorialDevice {
        const effect = this.#effects.get(name)
        return isDefined(effect) ? effect : TutorialChecks.instrumentOf(this.instrument(name)).unwrap("tutorial device")
    }

    strayInstrument(): Option<AudioUnitBox> {
        return Option.wrap(TutorialChecks.instrumentUnits(this.#project).find(unit => !this.#isTaken(unit)))
    }

    strayEffect(instrument: string, chain: EffectChain): Option<EffectDeviceBox> {
        const taken = [...this.#effects.values()]
        return Option.wrap(TutorialChecks.effectsOf(this.instrument(instrument), chain).find(box => !taken.includes(box)))
    }

    // the effect that has to come before this one but does not
    misorderedBefore(action: TutorialEffectAction): Option<EffectDeviceBox> {
        const effect = this.#effects.get(action.as)
        if (!isDefined(effect)) {return Option.None}
        const names = this.#positions.flatMap(({action: other}) =>
            isEffectAction(other) && other.type === action.type && other.instrument === action.instrument ? [other.as] : [])
        return Option.wrap(names.slice(0, names.indexOf(action.as)).map(name => this.#effects.get(name))
            .find(other => isDefined(other) && other.index.getValue() > effect.index.getValue()))
    }

    notesOf(region: string): ReadonlyArray<TutorialNote> {return this.#drawings(region).flatMap(({notes}) => notes)}

    // a note that does not belong into the region is a matter of the step the user draws in
    issueOf(action: TutorialActionOf<"draw-notes">): Option<NoteIssue> {
        const region = this.region(action.region)
        const drawings = this.#drawings(action.region)
        const current = drawings.find(({notes}) => TutorialChecks.missingOf(region, notes).length > 0) ?? drawings.at(-1)
        return current === action
            ? TutorialChecks.findIssue(region, action.notes, this.notesOf(action.region))
            : TutorialChecks.findUnfinished(region, action.notes)
    }

    // a later step may shorten the loop of the region
    hasOwnLoop(region: string): boolean {
        return this.#positions.some(({action}) => action.type === "loop-region" && action.region === region)
    }

    // a later step may change the length of the region
    hasOwnLength(region: string): boolean {
        return this.#positions.some(({action}) => action.type === "region-length" && action.region === region)
    }

    // the repeated part is as long as when the region was made, or as a step asks for
    isLoopIntact(name: string): boolean {
        return this.sample(name).match({
            none: () => {
                const {position, loopDuration} = this.region(name)
                const loop = loopDuration.getValue()
                return loop === this.#project.timelineBoxAdapter.signatureTrack.barLengthAt(position.getValue())
                    || this.#positions.some(({action}) =>
                        action.type === "loop-region" && action.region === name && action.duration === loop)
            },
            some: ({region, loop}) => region.loopDuration.getValue() === loop
        })
    }

    markConfirmed(position: TutorialPosition): void {this.#confirmed.add(position)}

    #drawings(region: string): ReadonlyArray<TutorialActionOf<"draw-notes">> {
        return this.#positions.flatMap(({action}) => action.type === "draw-notes" && action.region === region ? [action] : [])
    }

    // a finished project has only the names of the later steps
    #hasFinalName(unit: AudioUnitBox, action: TutorialInstrumentAction): boolean {
        const names = this.#positions.flatMap(({action: other}) => other.type === "rename" && other.instrument === action.as ? [other.name] : [])
        return TutorialChecks.isSameInstrument(unit, action) && TutorialChecks.instrumentOf(unit)
            .mapOr(box => names.some(name => TutorialChecks.isNamed(box, name)), false)
    }

    #isTaken(box: AudioUnitBox): boolean {
        return [...this.#instruments.values()].includes(box) || [...this.#samples.values()].some(({unit}) => unit === box)
    }

    #known(action: TutorialInstrumentAction): Option<AudioUnitBox> {
        return Option.wrap(this.#addresses.get(action.as))
            .flatMap(({uuid}) => this.#project.boxGraph.findBox(uuid))
            .flatMap(box => isInstanceOf(box, AudioUnitBox) && TutorialChecks.isSameInstrument(box, action)
                ? Option.wrap(box) : Option.None)
    }

    #knownEffect(action: TutorialEffectAction): Option<EffectDeviceBox> {
        return Option.wrap(this.#addresses.get(action.as)).flatMap(address => Option.wrap(
            TutorialChecks.effectsOf(this.instrument(action.instrument), TutorialChecks.chainOf(action)).find(box => box.address.equals(address))))
    }

    #placeSample({sample, bar, as}: TutorialActionOf<"place-sample">): boolean {
        const start = TutorialChecks.barStart(this.#project.timelineBoxAdapter.signatureTrack, bar)
        const others = [...this.#samples].filter(([name]) => name !== as).map(([_, {unit}]) => unit)
        const placed = TutorialChecks.placedSamples(this.#project, sample)
            .filter(({unit}) => !others.includes(unit) && ![...this.#instruments.values()].includes(unit))
        const found = placed.find(({region}) => region.position.getValue() === start) ?? placed.at(0)
        if (!isDefined(found)) {
            this.#samples.delete(as)
            return false
        }
        const {unit, region} = found
        if (!this.sample(as).mapOr(known => known.region === region && known.unit === unit, false)) {
            this.#samples.set(as, {unit, region, loop: region.loopDuration.getValue()})
        }
        return region.position.getValue() === start
    }

    #hasLength({region: name, bars}: TutorialActionOf<"region-length">): boolean {
        const {signatureTrack} = this.#project.timelineBoxAdapter
        const region = this.sample(name).mapOr<NoteRegionBox | AudioRegionBox>(({region}) => region, () => this.region(name))
        const length = TutorialChecks.lengthOfBars(signatureTrack, region.position.getValue(), bars)
        return this.isLoopIntact(name) && Math.abs(TutorialChecks.durationOf(this.#project, region) - length) < 1
    }

    #isDone(position: TutorialPosition, isBrowsing: boolean): boolean {
        const {action} = position
        switch (action.type) {
            case "add-instrument":
            case "add-plugin": {
                const known = this.#known(action).unwrapOrUndefined()
                if (isDefined(known)) {
                    this.#instruments.set(action.as, known)
                    return true
                }
                this.#instruments.delete(action.as)
                if (isBrowsing) {return false}
                const found = TutorialChecks.instrumentUnits(this.#project)
                    .find(unit => !this.#isTaken(unit)
                        && (TutorialChecks.isInstrument(unit, action) || this.#hasFinalName(unit, action)))
                if (!isDefined(found)) {return false}
                this.#instruments.set(action.as, found)
                this.#addresses.set(action.as, found.address)
                return true
            }
            case "add-effect":
            case "add-midi-effect":
            case "add-script": {
                const known = this.#knownEffect(action).unwrapOrUndefined()
                if (isDefined(known)) {
                    this.#effects.set(action.as, known)
                    return this.misorderedBefore(action).isEmpty()
                }
                this.#effects.delete(action.as)
                if (isBrowsing) {return false}
                const taken = [...this.#effects.values()]
                const found = TutorialChecks.effectsOf(this.instrument(action.instrument), TutorialChecks.chainOf(action))
                    .find(box => !taken.includes(box) && TutorialChecks.isEffect(box, action))
                if (!isDefined(found)) {return false}
                this.#effects.set(action.as, found)
                this.#addresses.set(action.as, found.address)
                return this.misorderedBefore(action).isEmpty()
            }
            case "create-region": {
                const owner = this.instrument(action.instrument)
                const {signatureTrack} = this.#project.timelineBoxAdapter
                const start = TutorialChecks.barStart(signatureTrack, action.bar)
                const found = TutorialChecks.findRegion(owner, start)
                if (found.isEmpty()) {return false}
                const region = found.unwrap()
                this.#regions.set(action.as, region)
                this.#regionOwners.set(action.as, owner)
                const duration = signatureTrack.barLengthAt(start)
                return (this.hasOwnLength(action.as) || region.duration.getValue() === duration)
                    && (this.hasOwnLength(action.as) || this.hasOwnLoop(action.as) || region.loopDuration.getValue() === duration)
            }
            case "set-key": {
                const {root, bits} = this.#project.timelineBoxAdapter.keyTrack.keyAt(0)
                return root === action.root && bits === action.scale
            }
            case "set-tempo":
                return TutorialChecks.isTempo(this.#project, action.bpm)
            case "set-volume":
                return TutorialChecks.isValue(TutorialChecks.volumeOf(this.#project, this.track(action.track)), action.value)
            case "add-chord": {
                const range = TutorialChecks.chordRange(this.#project.timelineBoxAdapter.signatureTrack, action)
                return TutorialChecks.chordIn(this.#project, range).mapOr(chord =>
                    TutorialChecks.fillsRange(chord, range) && TutorialChecks.isPlainChord(chord)
                    && chord.box.degree.getValue() === action.degree, false)
            }
            case "place-sample":
                return this.#placeSample(action)
            case "region-length":
                return this.#hasLength(action)
            case "draw-notes":
                return this.issueOf(action).isEmpty()
            case "loop-region":
                return this.region(action.region).loopDuration.getValue() === action.duration
            case "loop-bars": {
                const {from, to} = this.#project.timelineBox.loopArea
                const range = TutorialChecks.barRange(this.#project.timelineBoxAdapter.signatureTrack, action)
                return from.getValue() === range.from && to.getValue() === range.to
            }
            case "loop-on":
                return this.#project.timelineBox.loopArea.enabled.getValue()
            case "set-value":
            case "choose-value":
                return TutorialChecks.isValue(
                    TutorialChecks.parameterOf(this.#project, this.device(action.device), action.parameter), action.value)
            case "choose-menu":
                return TutorialChecks.menuFieldOf(this.device(action.device), action.field).getValue() === action.value
            case "rename":
                return TutorialChecks.instrumentOf(this.instrument(action.instrument))
                    .mapOr(box => TutorialChecks.isNamed(box, action.name), false)
            case "listen":
                return this.#confirmed.has(position)
            case "choose-sound":
                return TutorialChecks.hasSound(this.device(action.device), action.sound)
        }
    }
}
