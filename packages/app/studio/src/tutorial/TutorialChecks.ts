import {asInstanceOf, int, isDefined, isInstanceOf, Option, panic, UUID} from "@opendaw/lib-std"
import {Box, EffectDeviceSchemaBox, Int32Field, SchemaBox} from "@opendaw/lib-box"
import {ppqn} from "@opendaw/lib-dsp"
import {
    AudioRegionBox, AudioUnitBox, NoteEventBox, NoteEventCollectionBox, NoteRegionBox, TrackBox, WclapInstrumentBox
} from "@opendaw/studio-boxes"
import {
    AudioRegionBoxAdapter, AutomatableParameterFieldAdapter, ChordEventBoxAdapter, Devices, InstrumentBox, InstrumentFactories, PluginBoxes, SignatureTrackAdapter, TrackType
} from "@opendaw/studio-adapters"
import {EffectFactories, Project} from "@opendaw/studio-core"
import {TutorialActionOf, TutorialEffectAction, TutorialInstrumentAction, TutorialNote} from "./Tutorial"

export type NoteIssue =
    | { readonly type: "extra", readonly note: TutorialNote }
    // drawn right next to where "note" belongs
    | { readonly type: "misplaced", readonly note: TutorialNote }
    | { readonly type: "length", readonly note: TutorialNote, readonly tooLong: boolean }
    | { readonly type: "missing", readonly note: TutorialNote }

export type PlacedSample = { readonly unit: AudioUnitBox, readonly region: AudioRegionBox }

export type EffectChain = "audio" | "midi"

export type BarRange = { readonly from: ppqn, readonly to: ppqn }

export namespace TutorialChecks {
    export const instrumentUnits = ({rootBox}: Project): ReadonlyArray<AudioUnitBox> =>
        rootBox.audioUnits.pointerHub.incoming().map(({box}) => box)
            .filter(box => isInstanceOf(box, AudioUnitBox))
            .filter(unit => instrumentOf(unit).nonEmpty())

    export const instrumentOf = ({input}: AudioUnitBox): Option<InstrumentBox> =>
        Option.wrap(input.pointerHub.incoming().map(({box}) => box).find(isInstrumentBox))

    // a preset shows as the label of its device
    export const isInstrument = (unit: AudioUnitBox, action: TutorialInstrumentAction): boolean => {
        if (action.type === "add-plugin") {return isSameInstrument(unit, action)}
        const {instrument, preset} = action
        return isSameInstrument(unit, action) && instrumentOf(unit).mapOr(({label}) => isDefined(preset)
            ? label.getValue() === preset
            : label.getValue().replace(/ \d+$/, "") === InstrumentFactories.Named[instrument].defaultName, false)
    }

    // whatever its name is
    export const isSameInstrument = (unit: AudioUnitBox, action: TutorialInstrumentAction): boolean =>
        instrumentOf(unit).mapOr(box => action.type === "add-plugin"
            ? isInstanceOf(box, WclapInstrumentBox) && box.clapId.getValue() === action.plugin
            : InstrumentFactories.keyOfBox(box) === action.instrument, false)

    export const isNamed = ({label}: InstrumentBox, name: string): boolean =>
        label.getValue().trim().toLowerCase() === name.toLowerCase()

    export const hasRegionTrack = ({tracks}: AudioUnitBox): boolean => tracks.pointerHub.incoming().some(({box}) =>
        isInstanceOf(box, TrackBox) && (box.type.getValue() === TrackType.Notes || box.type.getValue() === TrackType.Audio))

    export const chainOf = ({type}: TutorialEffectAction): EffectChain => type === "add-midi-effect" ? "midi" : "audio"

    export const effectsOf = ({audioEffects, midiEffects}: AudioUnitBox, chain: EffectChain = "audio"): ReadonlyArray<EffectDeviceSchemaBox> =>
        (chain === "midi" ? midiEffects : audioEffects).pointerHub.incoming()
            .map(({box}) => box).filter(box => isInstanceOf(box, EffectDeviceSchemaBox))

    export const isEffect = (box: Box, key: TutorialEffectAction["effect"]): boolean => EffectFactories.keyOfBox(box) === key

    export const parameterOf = (project: Project, device: Box, path: string): AutomatableParameterFieldAdapter => {
        // a device registers its parameters with its adapter
        project.boxAdapters.adapterFor(device, Devices.isAny)
        return project.parameterFieldAdapters.opt(PluginBoxes.fieldAt(asInstanceOf(device, SchemaBox), path).address).unwrap(path)
    }

    export const menuFieldOf = (device: Box, path: string): Int32Field => {
        const field = PluginBoxes.fieldAt(asInstanceOf(device, SchemaBox), path)
        return isInstanceOf(field, Int32Field) ? field : panic(`'${path}' is no whole number`)
    }

    // the text shown for a value is as exact as a user can see it
    export const isValue = (project: Project, device: Box, path: string, value: number): boolean => {
        const parameter = parameterOf(project, device, path)
        return parameter.stringMapping.x(value).value === parameter.getPrintValue().value
    }

    export const barRange = (signatureTrack: SignatureTrackAdapter, {bar, bars}: TutorialActionOf<"loop-bars">): BarRange =>
        ({from: barStart(signatureTrack, bar), to: barStart(signatureTrack, bar + bars)})

    export const barStart = (signatureTrack: SignatureTrackAdapter, bar: int): ppqn =>
        Array.from({length: bar - 1}).reduce<ppqn>(position => position + signatureTrack.barLengthAt(position), 0)

    // the chord that sounds anywhere in the bar
    export const chordIn = ({timelineBoxAdapter: {chordTrack, signatureTrack}}: Project, bar: int): Option<ChordEventBoxAdapter> => {
        const start = barStart(signatureTrack, bar)
        const end = start + signatureTrack.barLengthAt(start)
        return Option.wrap(chordTrack.events.asArray().find(({position, complete}) => position < end && complete > start))
    }

    export const fillsBar = ({position, duration}: ChordEventBoxAdapter, {timelineBoxAdapter: {signatureTrack}}: Project, bar: int): boolean => {
        const start = barStart(signatureTrack, bar)
        return position === start && duration === signatureTrack.barLengthAt(start)
    }

    export const isPlainChord = ({box: {shift, shape, notes, inversion}}: ChordEventBoxAdapter): boolean =>
        shift.getValue() === 0 && shape.getValue() === 0 && notes.getValue() === 3 && inversion.getValue() === 0

    export const lengthOfBars = (signatureTrack: SignatureTrackAdapter, position: ppqn, bars: int): ppqn =>
        Array.from({length: bars}).reduce<ppqn>(end => end + signatureTrack.barLengthAt(end), position) - position

    // a sample without a tempo keeps its duration in seconds
    export const durationOf = ({boxAdapters}: Project, region: NoteRegionBox | AudioRegionBox): ppqn =>
        isInstanceOf(region, AudioRegionBox)
            ? boxAdapters.adapterFor(region, AudioRegionBoxAdapter).duration
            : region.duration.getValue()

    export const placedSamples = (project: Project, sample: string): ReadonlyArray<PlacedSample> =>
        instrumentUnits(project).flatMap(unit => audioRegionsOf(unit)
            .filter(({file}) => file.targetVertex.mapOr(({box}) => UUID.toString(box.address.uuid) === sample, false))
            .map(region => ({unit, region})))

    const audioRegionsOf = ({tracks}: AudioUnitBox): ReadonlyArray<AudioRegionBox> => tracks.pointerHub.incoming()
        .map(({box}) => box)
        .filter(box => isInstanceOf(box, TrackBox))
        .flatMap(({regions}) => regions.pointerHub.incoming().map(({box}) => box))
        .filter(box => isInstanceOf(box, AudioRegionBox))

    export const regionsOf = ({tracks}: AudioUnitBox): ReadonlyArray<NoteRegionBox> => tracks.pointerHub.incoming()
        .map(({box}) => box)
        .filter(box => isInstanceOf(box, TrackBox))
        .flatMap(({regions}) => regions.pointerHub.incoming().map(({box}) => box))
        .filter(box => isInstanceOf(box, NoteRegionBox))

    export const findRegion = (audioUnit: AudioUnitBox, position: ppqn): Option<NoteRegionBox> =>
        Option.wrap(regionsOf(audioUnit).find(region => region.position.getValue() === position))

    // notes of a later step are no mistake
    export const findIssue = (region: NoteRegionBox, expected: ReadonlyArray<TutorialNote>,
                              allowed: ReadonlyArray<TutorialNote>): Option<NoteIssue> => {
        const drawn = notesOf(region)
        const extra = drawn.find((note, index) => !allowed.some(other => isSamePlace(other, note))
            || drawn.findIndex(other => isSamePlace(other, note)) !== index)
        if (!isDefined(extra)) {return findUnfinished(region, expected)}
        const target = missingOf(region, expected).find(note => isNextTo(note, extra))
        return Option.wrap(isDefined(target) ? {type: "misplaced", note: target} : {type: "extra", note: extra})
    }

    export const findUnfinished = (region: NoteRegionBox, expected: ReadonlyArray<TutorialNote>): Option<NoteIssue> => {
        const drawn = notesOf(region)
        for (const note of expected) {
            const match = drawn.find(other => isSamePlace(other, note))
            if (isDefined(match) && match.duration !== note.duration) {
                return Option.wrap({type: "length", note, tooLong: match.duration > note.duration})
            }
        }
        return Option.wrap(missingOf(region, expected).at(0)).map(note => ({type: "missing", note}))
    }

    export const missingOf = (region: NoteRegionBox, expected: ReadonlyArray<TutorialNote>): ReadonlyArray<TutorialNote> => {
        const drawn = notesOf(region)
        return expected.filter(note => !drawn.some(other => isSamePlace(other, note)))
    }

    export const eventsOf = ({events}: NoteRegionBox): ReadonlyArray<NoteEventBox> => events.targetVertex.mapOr(({box}) =>
        isInstanceOf(box, NoteEventCollectionBox)
            ? box.events.pointerHub.incoming().map(({box}) => box).filter(box => isInstanceOf(box, NoteEventBox))
            : [], [])

    export const noteOf = ({pitch, position, duration}: NoteEventBox): TutorialNote =>
        ({pitch: pitch.getValue(), position: position.getValue(), duration: duration.getValue()})

    const notesOf = (region: NoteRegionBox): ReadonlyArray<TutorialNote> => eventsOf(region).map(noteOf)

    const isInstrumentBox = (box: Box): box is InstrumentBox => isDefined(InstrumentFactories.keyOfBox(box))

    const isNextTo = (first: TutorialNote, second: TutorialNote): boolean =>
        Math.abs(first.pitch - second.pitch) <= 1 && Math.abs(first.position - second.position) < first.duration

    const isSamePlace = (first: TutorialNote, second: TutorialNote): boolean =>
        first.pitch === second.pitch && first.position === second.position
}
