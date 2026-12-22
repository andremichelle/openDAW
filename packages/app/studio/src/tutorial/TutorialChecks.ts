import {asInstanceOf, int, isDefined, isInstanceOf, Option} from "@opendaw/lib-std"
import {Box, EffectDeviceSchemaBox, SchemaBox} from "@opendaw/lib-box"
import {ppqn} from "@opendaw/lib-dsp"
import {AudioUnitBox, NoteEventBox, NoteEventCollectionBox, NoteRegionBox, TrackBox} from "@opendaw/studio-boxes"
import {
    AutomatableParameterFieldAdapter, Devices, InstrumentBox, InstrumentFactories, PluginBoxes, SignatureTrackAdapter, TrackType
} from "@opendaw/studio-adapters"
import {EffectFactories, Project} from "@opendaw/studio-core"
import {TutorialActionOf, TutorialNote} from "./Tutorial"

export type NoteIssue =
    | { readonly type: "extra", readonly note: TutorialNote }
    // drawn right next to where "note" belongs
    | { readonly type: "misplaced", readonly note: TutorialNote }
    | { readonly type: "length", readonly note: TutorialNote, readonly tooLong: boolean }
    | { readonly type: "missing", readonly note: TutorialNote }

export type BarRange = { readonly from: ppqn, readonly to: ppqn }

export namespace TutorialChecks {
    export const instrumentUnits = ({rootBox}: Project): ReadonlyArray<AudioUnitBox> =>
        rootBox.audioUnits.pointerHub.incoming().map(({box}) => box)
            .filter(box => isInstanceOf(box, AudioUnitBox))
            .filter(unit => instrumentOf(unit).nonEmpty())

    export const instrumentOf = ({input}: AudioUnitBox): Option<InstrumentBox> =>
        Option.wrap(input.pointerHub.incoming().map(({box}) => box).find(isInstrumentBox))

    // a preset shows as the label of its device
    export const isInstrument = (unit: AudioUnitBox, {instrument, preset}: TutorialActionOf<"add-instrument">): boolean =>
        instrumentOf(unit).mapOr(box => InstrumentFactories.keyOfBox(box) === instrument && (isDefined(preset)
            ? box.label.getValue() === preset
            : box.label.getValue().replace(/ \d+$/, "") === InstrumentFactories.Named[instrument].defaultName), false)

    export const isNamed = ({label}: InstrumentBox, name: string): boolean =>
        label.getValue().trim().toLowerCase() === name.toLowerCase()

    export const hasNoteTrack = ({tracks}: AudioUnitBox): boolean => tracks.pointerHub.incoming()
        .some(({box}) => isInstanceOf(box, TrackBox) && box.type.getValue() === TrackType.Notes)

    export const effectsOf = ({audioEffects}: AudioUnitBox): ReadonlyArray<EffectDeviceSchemaBox> =>
        audioEffects.pointerHub.incoming().map(({box}) => box).filter(box => isInstanceOf(box, EffectDeviceSchemaBox))

    export const isEffect = (box: Box, key: EffectFactories.AudioEffectKeys): boolean => EffectFactories.keyOfBox(box) === key

    export const parameterOf = (project: Project, device: Box, path: string): AutomatableParameterFieldAdapter => {
        // a device registers its parameters with its adapter
        project.boxAdapters.adapterFor(device, Devices.isAny)
        return project.parameterFieldAdapters.opt(PluginBoxes.fieldAt(asInstanceOf(device, SchemaBox), path).address).unwrap(path)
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
