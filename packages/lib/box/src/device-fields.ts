import {asInstanceOf, Class, Option} from "@opendaw/lib-std"
import {Field} from "./field"
import {PointerField, PointerTypes} from "./pointer"
import {BooleanField, Int32Field, StringField} from "./primitive"
import {BoxSchema} from "./schema"

// the fields every device box has: a plugin box built from its schema, or its placeholder while the plugin is missing
export interface DeviceFields {
    readonly host: PointerField<PointerTypes>
    readonly index: Int32Field
    readonly label: StringField
    readonly enabled: BooleanField
    readonly minimized: BooleanField
}

export namespace DeviceFields {
    export const isDevice = (schema: BoxSchema<PointerTypes>): boolean => schema.tags?.type === "device"

    export const typed = <F extends Field>(box: { field(name: string): Option<Field> }, name: string, type: Class<F>): F =>
        asInstanceOf(box.field(name).unwrap(name), type)
}
