import {asInstanceOf, int, isDefined, isInstanceOf, Option, panic, StringResult, UUID} from "@opendaw/lib-std"
import {Box, DeviceSchemaBox, Field, Int32Field, SchemaBox} from "@opendaw/lib-box"
import {ppqn} from "@opendaw/lib-dsp"
import {
    AudioRegionBox, AudioUnitBox, NoteEventBox, NoteEventCollectionBox, NoteRegionBox, SpielwerkDeviceBox, TrackBox,
    WclapInstrumentBox, WerkstattDeviceBox, WerkstattParameterBox
} from "@opendaw/studio-boxes"
import {
    AudioRegionBoxAdapter, AudioUnitBoxAdapter, AutomatableParameterFieldAdapter, ChordEventBoxAdapter, DeviceBoxUtils, Devices, EffectDeviceBox, InstrumentBox, InstrumentFactories, PluginBoxes,
    PluginCatalogue, PluginManifest, SignatureTrackAdapter, TrackType
} from "@opendaw/studio-adapters"
import {EffectFactories, Project, WclapBoxes} from "@opendaw/studio-core"
import {PluginPresetChoice} from "@/ui/plugins/PluginPresetChoice"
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
            ? isPlugin(box, action)
            : InstrumentFactories.keyOfBox(box) === action.instrument, false)

    export const isNamed = ({label}: InstrumentBox, name: string): boolean =>
        label.getValue().trim().toLowerCase() === name.toLowerCase()

    export const hasRegionTrack = ({tracks}: AudioUnitBox): boolean => tracks.pointerHub.incoming().some(({box}) =>
        isInstanceOf(box, TrackBox) && (box.type.getValue() === TrackType.Notes || box.type.getValue() === TrackType.Audio))

    export const chainOf = ({type, effect}: TutorialEffectAction): EffectChain =>
        type === "add-midi-effect" || (type === "add-script" && effect === "Spielwerk") ? "midi" : "audio"

    export const effectsOf = ({audioEffects, midiEffects}: AudioUnitBox, chain: EffectChain = "audio"): ReadonlyArray<EffectDeviceBox> =>
        (chain === "midi" ? midiEffects : audioEffects).pointerHub.incoming()
            .map(({box}) => box).filter(DeviceBoxUtils.isEffectDeviceBox)

    // a preset and a script show as the label of their device
    export const labelOf = (action: TutorialEffectAction): Option<string> =>
        Option.wrap(action.type === "add-script" ? action.name : action.preset)

    export const isEffect = (box: EffectDeviceBox, action: TutorialEffectAction): boolean =>
        EffectFactories.keyOfBox(box) === action.effect && labelOf(action).mapOr(label => box.label.getValue() === label, true)

    export const isScript = (box: Box): box is SpielwerkDeviceBox | WerkstattDeviceBox =>
        isInstanceOf(box, SpielwerkDeviceBox) || isInstanceOf(box, WerkstattDeviceBox)

    // a changed state is a new array
    const texts = new WeakMap<Readonly<Int8Array>, ReadonlySet<string>>()

    const textsOf = (state: Readonly<Int8Array>): ReadonlySet<string> => {
        const known = texts.get(state)
        if (isDefined(known)) {return known}
        const found = new Set(new TextDecoder().decode(new Uint8Array(state)).split(/[\p{C}\u{fffd}"]+/u))
        texts.set(state, found)
        return found
    }

    // a WebCLAP saves the name between other data, "Strings 1" is not "Strings 10"
    export const hasSound = (box: Box, name: string): boolean => WclapBoxes.is(box)
        ? textsOf(box.pluginState.getValue()).has(name)
        : isOdplug(box) && PluginPresetChoice.broughtOf(box).mapOr(preset => preset.name === name, false)

    export const isOdplug = (box: Box): box is DeviceSchemaBox => box instanceof DeviceSchemaBox && odplugOf(box).nonEmpty()

    // none when a script no longer brings the parameter
    export const findParameter = (project: Project, device: Box, path: string): Option<AutomatableParameterFieldAdapter> => {
        // a device registers its parameters with its adapter
        project.boxAdapters.adapterFor(device, Devices.isAny)
        return isScript(device)
            ? scriptFieldOf(device, path).flatMap(({address}) => project.parameterFieldAdapters.opt(address))
            : project.parameterFieldAdapters.opt(PluginBoxes.fieldAt(asInstanceOf(device, SchemaBox), path).address)
    }

    export const parameterOf = (project: Project, device: Box, path: string): AutomatableParameterFieldAdapter =>
        findParameter(project, device, path).unwrap(path)

    export const volumeOf = ({boxAdapters}: Project, unit: AudioUnitBox): AutomatableParameterFieldAdapter<number> =>
        boxAdapters.adapterFor(unit, AudioUnitBoxAdapter).namedParameter.volume

    const scriptFieldOf = ({parameters}: SpielwerkDeviceBox | WerkstattDeviceBox, label: string): Option<Field> =>
        Option.wrap(parameters.pointerHub.incoming().map(({box}) => box)
            .filter(box => isInstanceOf(box, WerkstattParameterBox))
            .find(box => box.label.getValue() === label)).map(({value}) => value)

    export const menuFieldOf = (device: Box, path: string): Int32Field => {
        const field = PluginBoxes.fieldAt(asInstanceOf(device, SchemaBox), path)
        return isInstanceOf(field, Int32Field) ? field : panic(`'${path}' is no whole number`)
    }

    // the text shown for a value is as exact as a user can see it
    export const isValue = (parameter: AutomatableParameterFieldAdapter, value: number): boolean => {
        const target = printOf(parameter, value)
        const shown = parameter.getPrintValue()
        return target.value === shown.value && target.unit === shown.unit
    }

    const isSwitch = (parameter: AutomatableParameterFieldAdapter): boolean => typeof parameter.getValue() === "boolean"

    // a field holds a 32 bit number, a tutorial has 0 and 1 for a switch
    const printOf = (parameter: AutomatableParameterFieldAdapter, value: number): StringResult =>
        parameter.stringMapping.x(isSwitch(parameter) ? value === 1 : Math.fround(value))

    // whether the control can have the value at all
    export const isReachable = (parameter: AutomatableParameterFieldAdapter, value: number): boolean => {
        if (isSwitch(parameter)) {return value === 0 || value === 1}
        const {valueMapping} = parameter
        const nearest = valueMapping.floating() ? valueMapping.clamp(value) : valueMapping.y(valueMapping.x(value))
        return Math.fround(nearest) === Math.fround(value)
    }

    // what the user types, a number without a unit gets the one the control shows
    export const entryOf = (parameter: AutomatableParameterFieldAdapter, value: number): string => {
        const {value: text, unit} = printOf(parameter, value)
        const number = Number(text)
        if (Number.isNaN(number)) {return text}
        return unit === parameter.getPrintValue().unit ? String(number) : `${number} ${unit}`
    }

    export const isTempo = ({timelineBox: {bpm}}: Project, value: number): boolean => bpm.getValue().toFixed(3) === value.toFixed(3)

    export const barRange = (signatureTrack: SignatureTrackAdapter, {bar, bars}: TutorialActionOf<"loop-bars">): BarRange =>
        ({from: barStart(signatureTrack, bar), to: barStart(signatureTrack, bar + bars)})

    export const barStart = (signatureTrack: SignatureTrackAdapter, bar: int): ppqn =>
        Array.from({length: bar - 1}).reduce<ppqn>(position => position + signatureTrack.barLengthAt(position), 0)

    export const chordRange = (signatureTrack: SignatureTrackAdapter, {bar, start, duration}: TutorialActionOf<"add-chord">): BarRange => {
        const from = barStart(signatureTrack, bar)
        const position = from + (start ?? 0)
        return {from: position, to: position + (duration ?? signatureTrack.barLengthAt(from) - (start ?? 0))}
    }

    // the chord that starts there, else one that sounds anywhere in the range
    export const chordIn = ({timelineBoxAdapter: {chordTrack}}: Project, {from, to}: BarRange): Option<ChordEventBoxAdapter> => {
        const chords = chordTrack.events.asArray()
        return Option.wrap(chords.find(({position}) => position === from)
            ?? chords.find(({position, complete}) => position < to && complete > from))
    }

    export const fillsRange = ({position, complete}: ChordEventBoxAdapter, {from, to}: BarRange): boolean =>
        position === from && complete === to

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

    const isInstrumentBox = (box: Box): box is InstrumentBox =>
        isDefined(InstrumentFactories.keyOfBox(box)) || odplugOf(box).nonEmpty()

    // a device installed from an .odplug
    const odplugOf = (box: Box): Option<PluginManifest> =>
        Option.wrap(PluginCatalogue.byBoxType(box.name).unwrapOrUndefined())

    const isPlugin = (box: Box, {plugin, name}: TutorialActionOf<"add-plugin">): boolean => isInstanceOf(box, WclapInstrumentBox)
        ? box.clapId.getValue() === plugin
        : odplugOf(box).mapOr(manifest => manifest.id === plugin || manifest.name.toLowerCase() === name.toLowerCase(), false)

    const isNextTo = (first: TutorialNote, second: TutorialNote): boolean =>
        Math.abs(first.pitch - second.pitch) <= 1 && Math.abs(first.position - second.position) < first.duration

    const isSamePlace = (first: TutorialNote, second: TutorialNote): boolean =>
        first.pitch === second.pitch && first.position === second.position
}
