import {asInstanceOf, Class, Option} from "@opendaw/lib-std"
import {Field} from "./field"
import {PointerField, PointerTypes} from "./pointer"
import {BooleanField, Int32Field, StringField} from "./primitive"
import {BoxSchema} from "./schema"

// the fields every device box has: a plugin box built from its schema, or its placeholder while the plugin is missing
export interface DeviceFields {
    readonly host: PointerField<PointerTypes>
    readonly label: StringField
    readonly enabled: BooleanField
    readonly minimized: BooleanField
}

// an audio or a MIDI effect: its place in the chain
export interface EffectDeviceFields extends DeviceFields {
    readonly index: Int32Field
}

// an instrument: the icon of its unit
export interface InstrumentDeviceFields extends DeviceFields {
    readonly icon: StringField
}

export namespace DeviceFields {
    // the shape of a device's common fields, from its device-type tag
    export type Shape = "effect" | "instrument" | "device"

    export const isDevice = (schema: BoxSchema<PointerTypes>): boolean => schema.tags?.type === "device"

    export const shapeOf = (schema: BoxSchema<PointerTypes>): Shape => {
        const kind = schema.tags?.["device-type"]
        return kind === "instrument" ? "instrument" : kind === "audio-effect" || kind === "midi-effect" ? "effect" : "device"
    }

    export const typed = <F extends Field>(box: { field(name: string): Option<Field> }, name: string, type: Class<F>): F =>
        asInstanceOf(box.field(name).unwrap(name), type)
}
