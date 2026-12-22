import {int, isDefined, isInstanceOf, Option} from "@opendaw/lib-std"
import {Address, EffectDeviceSchemaBox} from "@opendaw/lib-box"
import {AudioUnitBox, NoteRegionBox} from "@opendaw/studio-boxes"
import {InstrumentBox, InstrumentFactories} from "@opendaw/studio-adapters"
import {Project} from "@opendaw/studio-core"
import {Tutorial, TutorialAction, TutorialActionOf, TutorialNote} from "./Tutorial"
import {NoteIssue, TutorialChecks} from "./TutorialChecks"

export type TutorialDevice = InstrumentBox | EffectDeviceSchemaBox

export type TutorialPosition = {
    readonly headline: string
    readonly text: string
    readonly action: TutorialAction
    readonly chapter: int
    readonly chapters: int
    readonly step: int
    readonly steps: int
}

// what the project already has of a tutorial, the open step is the first one with a missing result
export class TutorialState {
    // the first step whose result a project does not have
    static missingIn(project: Project, tutorial: Tutorial): Option<TutorialPosition> {
        const state = new TutorialState(project, tutorial)
        state.#positions.filter(({action}) => action.type === "listen").forEach(position => state.markHeard(position))
        return state.find(false)
    }

    readonly #project: Project
    readonly #positions: ReadonlyArray<TutorialPosition>
    readonly #instruments: Map<string, AudioUnitBox>
    readonly #effects: Map<string, EffectDeviceSchemaBox>
    readonly #regions: Map<string, NoteRegionBox>
    readonly #regionOwners: Map<string, AudioUnitBox>
    // outlives a deletion, undo brings back a new box with the same id
    readonly #addresses: Map<string, Address>
    readonly #heard: Set<TutorialPosition>

    constructor(project: Project,
                {chapters}: Tutorial) {
        this.#project = project
        this.#positions = chapters.flatMap(({headline, steps}, chapter) => steps.map(({text, action}, step) =>
            ({headline, text, action, chapter, chapters: chapters.length, step, steps: steps.length})))
        this.#instruments = new Map()
        this.#effects = new Map()
        this.#regions = new Map()
        this.#regionOwners = new Map()
        this.#addresses = new Map()
        this.#heard = new Set()
    }

    get project(): Project {return this.#project}

    // a device picked in the open Device Browser can still be cancelled
    find(isBrowsing: boolean): Option<TutorialPosition> {
        return Option.wrap(this.#positions.find(position => !this.#isDone(position, isBrowsing)))
    }

    instrument(name: string): AudioUnitBox {return Option.wrap(this.#instruments.get(name)).unwrap("tutorial instrument")}
    unitOf(device: string): AudioUnitBox {
        const owner = this.#positions.map(({action}) => action)
            .find(action => action.type === "add-effect" && action.as === device)
        return this.instrument(isDefined(owner) && owner.type === "add-effect" ? owner.instrument : device)
    }
    region(name: string): NoteRegionBox {return Option.wrap(this.#regions.get(name)).unwrap("tutorial region")}
    regionOwner(name: string): AudioUnitBox {return Option.wrap(this.#regionOwners.get(name)).unwrap("tutorial region owner")}
    device(name: string): TutorialDevice {
        const effect = this.#effects.get(name)
        return isDefined(effect) ? effect : TutorialChecks.instrumentOf(this.instrument(name)).unwrap("tutorial device")
    }

    strayInstrument(): Option<AudioUnitBox> {
        return Option.wrap(TutorialChecks.instrumentUnits(this.#project).find(unit => !this.#isTaken(unit)))
    }

    strayEffect(instrument: string): Option<EffectDeviceSchemaBox> {
        const taken = [...this.#effects.values()]
        return Option.wrap(TutorialChecks.effectsOf(this.instrument(instrument)).find(box => !taken.includes(box)))
    }

    // the effect that has to come before this one but does not
    misorderedBefore(action: TutorialActionOf<"add-effect">): Option<EffectDeviceSchemaBox> {
        const effect = this.#effects.get(action.as)
        if (!isDefined(effect)) {return Option.None}
        const names = this.#positions.flatMap(({action: other}) =>
            other.type === "add-effect" && other.instrument === action.instrument ? [other.as] : [])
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

    markHeard(position: TutorialPosition): void {this.#heard.add(position)}

    #drawings(region: string): ReadonlyArray<TutorialActionOf<"draw-notes">> {
        return this.#positions.flatMap(({action}) => action.type === "draw-notes" && action.region === region ? [action] : [])
    }

    // a finished project has only the names of the later steps
    #hasFinalName(unit: AudioUnitBox, {as, instrument}: TutorialActionOf<"add-instrument">): boolean {
        const names = this.#positions.flatMap(({action}) => action.type === "rename" && action.instrument === as ? [action.name] : [])
        return TutorialChecks.instrumentOf(unit).mapOr(box => InstrumentFactories.keyOfBox(box) === instrument
            && names.some(name => TutorialChecks.isNamed(box, name)), false)
    }

    #isTaken(box: AudioUnitBox): boolean {return [...this.#instruments.values()].includes(box)}

    #known({as, instrument}: TutorialActionOf<"add-instrument">): Option<AudioUnitBox> {
        return Option.wrap(this.#addresses.get(as))
            .flatMap(({uuid}) => this.#project.boxGraph.findBox(uuid))
            .flatMap(box => isInstanceOf(box, AudioUnitBox) && TutorialChecks.instrumentOf(box)
                .mapOr(device => InstrumentFactories.keyOfBox(device) === instrument, false) ? Option.wrap(box) : Option.None)
    }

    #knownEffect({as, instrument}: TutorialActionOf<"add-effect">): Option<EffectDeviceSchemaBox> {
        return Option.wrap(this.#addresses.get(as)).flatMap(address => Option.wrap(
            TutorialChecks.effectsOf(this.instrument(instrument)).find(box => box.address.equals(address))))
    }

    #isDone(position: TutorialPosition, isBrowsing: boolean): boolean {
        const {action} = position
        switch (action.type) {
            case "add-instrument": {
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
            case "add-effect": {
                const known = this.#knownEffect(action).unwrapOrUndefined()
                if (isDefined(known)) {
                    this.#effects.set(action.as, known)
                    return this.misorderedBefore(action).isEmpty()
                }
                this.#effects.delete(action.as)
                if (isBrowsing) {return false}
                const taken = [...this.#effects.values()]
                const found = TutorialChecks.effectsOf(this.instrument(action.instrument))
                    .find(box => !taken.includes(box) && TutorialChecks.isEffect(box, action.effect))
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
                return region.duration.getValue() === duration
                    && (this.hasOwnLoop(action.as) || region.loopDuration.getValue() === duration)
            }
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
                return TutorialChecks.isValue(this.#project, this.device(action.device), action.parameter, action.value)
            case "rename":
                return TutorialChecks.instrumentOf(this.instrument(action.instrument))
                    .mapOr(box => TutorialChecks.isNamed(box, action.name), false)
            case "listen":
                return this.#heard.has(position)
        }
    }
}
