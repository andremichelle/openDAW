import {Option, panic} from "@opendaw/lib-std"
import {Pointers} from "@opendaw/studio-enums"
import {
    Address,
    Box,
    BooleanField,
    DeviceFields,
    Float32Field,
    InstrumentDeviceSchemaBox,
    Int32Field,
    PointerField,
    SchemaBox,
    StringField
} from "@opendaw/lib-box"
import {AudioFileBox} from "@opendaw/studio-boxes"
import {AutomatableParameterFieldAdapter} from "../../../AutomatableParameterFieldAdapter"
import {AudioFileBoxAdapter} from "../../../audio/AudioFileBoxAdapter"
import {BoxAdapters} from "../../../BoxAdapters"
import {PluginInstrumentAdapter} from "../../plugins/PluginInstrumentAdapter"
import {SchemaParameters} from "../../plugins/SchemaParameters"
import {PluginDevices} from "../../../plugins/PluginDevices"

// The fields of a Nano plugin box by their schema names, for the Playfield whose pads play Nanos
export namespace NanoFields {
    export type Fields = {
        readonly file: PointerField<Pointers.AudioFile>, readonly volume: Float32Field, readonly octave: Int32Field, readonly tune: Float32Field
        readonly rootKey: Int32Field, readonly attack: Float32Field, readonly release: Float32Field
        readonly sampleStart: Float32Field, readonly sampleEnd: Float32Field, readonly loop: BooleanField
        readonly loopFade: Float32Field, readonly loopStart: Float32Field, readonly loopEnd: Float32Field
        readonly panning: Float32Field, readonly polyphone: BooleanField, readonly oneShot: BooleanField
        readonly fixedPitch: BooleanField, readonly tail: BooleanField, readonly transpose: Float32Field
    }

    export const BoxType = "NanoDeviceBox"

    const asAudioFile = (pointer: PointerField): PointerField<Pointers.AudioFile> =>
        PluginDevices.isAudioFile(pointer) ? pointer : panic(`'${pointer.fieldName}' is no audio file pointer`)

    export const isNano = (box: Box | undefined): box is InstrumentDeviceSchemaBox =>
        box instanceof InstrumentDeviceSchemaBox && box.name === BoxType

    export const asNano = (box: Box | undefined): Option<InstrumentDeviceSchemaBox> => isNano(box) ? Option.wrap(box) : Option.None

    export const of = (box: SchemaBox): Fields => {
        const float = (name: string) => DeviceFields.typed(box, name, Float32Field)
        const bool = (name: string) => DeviceFields.typed(box, name, BooleanField)
        return {
            file: asAudioFile(DeviceFields.typed(box, "file", PointerField)), volume: float("volume"),
            octave: DeviceFields.typed(box, "octave", Int32Field), tune: float("tune"),
            rootKey: DeviceFields.typed(box, "rootKey", Int32Field), attack: float("attack"), release: float("release"),
            sampleStart: float("sampleStart"), sampleEnd: float("sampleEnd"), loop: bool("loop"), loopFade: float("loopFade"),
            loopStart: float("loopStart"), loopEnd: float("loopEnd"), panning: float("panning"), polyphone: bool("polyphone"),
            oneShot: bool("oneShot"), fixedPitch: bool("fixedPitch"), tail: bool("tail"), transpose: float("transpose")
        }
    }

    // a pad's Nano as the Playfield's editor reads it: its sample, label, region and playheads
    export type View = {
        readonly box: InstrumentDeviceSchemaBox
        readonly fileField: PointerField<Pointers.AudioFile>
        readonly labelField: StringField
        readonly namedParameter: {
            readonly sampleStart: AutomatableParameterFieldAdapter<number>
            readonly sampleEnd: AutomatableParameterFieldAdapter<number>
        }
        readonly positionsAddress: Address
        file(): Option<AudioFileBoxAdapter>
    }

    export const viewOf = (boxAdapters: BoxAdapters, box: InstrumentDeviceSchemaBox): View => {
        const {parameters, labelField} = boxAdapters.adapterFor(box, PluginInstrumentAdapter)
        const fileField = of(box).file
        return {
            box, fileField, labelField,
            namedParameter: {
                sampleStart: SchemaParameters.knob(parameters, "sampleStart"),
                sampleEnd: SchemaParameters.knob(parameters, "sampleEnd")
            },
            positionsAddress: box.address.append(1001),
            file: () => fileField.targetVertex.flatMap(({box: target}) => target instanceof AudioFileBox
                ? Option.wrap(boxAdapters.adapterFor(target, AudioFileBoxAdapter)) : Option.None)
        }
    }
}
