import {isDefined, Nullable, panic, Strings} from "@opendaw/lib-std"
import {ArrayField, DeviceSchemaBox, PointerField, PrimitiveField, StringField} from "@opendaw/lib-box"
import {PluginDevices} from "@opendaw/studio-adapters"
import {SideChainSource} from "../../Api"
import {SideChains} from "./SideChains"
import {Context} from "../Context"
import {Fields, FieldSpec} from "../Fields"
import {Guard} from "../Guard"

// The facade of a plugin without a script module, read from its schema (plans/opendaw-plugin-euclid.md, step 3)
export namespace PluginFacades {
    // the fields every device has, the script API reaches them through its common interface
    const COMMON: ReadonlySet<string> = new Set(["host", "index", "label", "icon", "enabled", "minimized"])

    // every own primitive field of the plugin's device box by its script name, a string field with values takes
    // only those
    export const bindFields = (context: Context, target: object, box: DeviceSchemaBox): void => {
        const record = box.record()
        const spec: Record<string, PrimitiveField | ReadonlyArray<PrimitiveField>> = {}
        Object.entries(box.schema.class.fields).forEach(([key, schema]) => {
            const field = record[key]
            if (field instanceof PointerField && PluginDevices.isSideChain(field) && !COMMON.has(schema.name)) {
                if (field.deprecated) {return}
                const name = Strings.hyphenToCamelCase(schema.name)
                if (Reflect.has(target, name) || Reflect.has(spec, name)) {return panic(`${box.name}: the field '${schema.name}' takes the script name '${name}', which is taken`)}
                Object.defineProperty(target, name, {
                    enumerable: true,
                    get: (): Nullable<SideChainSource> => SideChains.read(context, field),
                    set: (source: Nullable<SideChainSource>) => SideChains.write(context, box, field, source)
                })
                return
            }
            if (field instanceof ArrayField && !COMMON.has(schema.name) && !field.deprecated) {
                const elements = field.fields()
                const primitives = elements.filter((element): element is PrimitiveField => element instanceof PrimitiveField)
                if (primitives.length !== elements.length) {return}
                const name = Strings.hyphenToCamelCase(schema.name)
                if (Reflect.has(target, name) || Reflect.has(spec, name)) {return panic(`${box.name}: the field '${schema.name}' takes the script name '${name}', which is taken`)}
                spec[name] = primitives
                return
            }
            if (schema.type === "reserved" || COMMON.has(schema.name) || !(field instanceof PrimitiveField)) {return}
            if (field.deprecated) {return}
            const name = (schema.type === "int32" || schema.type === "float32" || schema.type === "boolean") && isDefined(schema.parameter?.script)
                ? schema.parameter.script : Strings.hyphenToCamelCase(schema.name)
            if (Reflect.has(target, name) || Reflect.has(spec, name)) {return panic(`${box.name}: the field '${schema.name}' takes the script name '${name}', which is taken`)}
            if (schema.type === "string" && isDefined(schema.values) && field instanceof StringField) {
                const values = schema.values
                Object.defineProperty(target, name, {
                    enumerable: true,
                    get: () => field.getValue(),
                    set: (value: unknown) => {
                        const validated = Guard.oneOf(Guard.string(value, name), values, name)
                        context.edit(() => field.setValue(validated))
                    }
                })
                return
            }
            spec[name] = field
        })
        const fieldSpec: FieldSpec = spec
        Fields.bind(context, target, fieldSpec)
    }
}
