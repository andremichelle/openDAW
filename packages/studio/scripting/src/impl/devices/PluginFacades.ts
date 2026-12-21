import {isDefined, isNull, Nullable, panic, Strings} from "@opendaw/lib-std"
import {
    InstrumentDeviceSchemaBox,
    ArrayField,
    DeviceSchemaBox,
    FieldRecord,
    PointerField,
    PointerTypes,
    PrimitiveField,
    SchemaObjectField,
    StringField
} from "@opendaw/lib-box"
import {PluginDevices} from "@opendaw/studio-adapters"
import {AnyGroove, Sample, SideChainSource, SoundfontFile} from "../../Api"
import {GrooveImpls} from "../Grooves"
import {AudioFileBox, SoundfontFileBox} from "@opendaw/studio-boxes"
import {Accessors} from "../Common"
import {AudioFiles} from "../AudioFiles"
import {SideChains} from "./SideChains"
import {Context} from "../Context"
import {Fields, FieldSpec} from "../Fields"
import {Guard} from "../Guard"

// The facade of a plugin without a script module, read from its schema (plans/done/opendaw-plugin-euclid.md, step 3)
export namespace PluginFacades {
    // the key of a plugin installed from a file, the script API lists only the stock keys
    export type AddedKey = string & {}

    // the fields every device has, the script API reaches them through its common interface
    const EffectCommon: ReadonlySet<string> = new Set(["host", "index", "label", "icon", "enabled", "minimized"])
    // an instrument sits alone in its host, a field "index" is its own (openDrum Perc's FM index)
    const InstrumentCommon: ReadonlySet<string> = new Set(["host", "label", "icon", "enabled", "minimized"])

    // a string field with values takes only those
    export const bindFields = (context: Context, target: object, box: DeviceSchemaBox): void => {
        const COMMON = box instanceof InstrumentDeviceSchemaBox ? InstrumentCommon : EffectCommon
        const record = box.record()
        const spec: Record<string, PrimitiveField | ReadonlyArray<PrimitiveField> | ReadonlyArray<FieldSpec> | FieldSpec> = {}
        // values and objects of values only, a list holding pointers is left to the plugin's script module (Euclid)
        const isPlain = (fields: FieldRecord<PointerTypes>): boolean => Object.values(fields).every(schema =>
            schema.type === "reserved" || schema.deprecated === true || schema.type === "int32" || schema.type === "float32"
            || schema.type === "boolean" || schema.type === "string" || (schema.type === "object" && isPlain(schema.class.fields)))
        // an object of plain fields (a Revamp band) as a nested object, its fields by their names
        const objectSpec = (object: SchemaObjectField, fields: FieldRecord<PointerTypes>): FieldSpec =>
            Object.fromEntries(Object.entries(fields).flatMap(([key, schema]): Array<[string, PrimitiveField | FieldSpec]> => {
                if (schema.type === "reserved" || schema.deprecated === true) {return []}
                const field = object.field(Strings.hyphenToCamelCase(schema.name)).unwrapOrUndefined()
                if (field instanceof PrimitiveField) {return [[Strings.hyphenToCamelCase(schema.name), field]]}
                if (field instanceof SchemaObjectField && schema.type === "object") {return [[Strings.hyphenToCamelCase(schema.name), objectSpec(field, schema.class.fields)]]}
                return panic(`${box.name}: '${schema.name}' of '${key}' is neither a value nor an object`)
            }))
        Object.entries(box.schema.class.fields).forEach(([key, schema]) => {
            const field = record[key]
            const pointerName = (): string => schema.type === "pointer" && isDefined(schema.script) ? schema.script : Strings.hyphenToCamelCase(schema.name)
            if (field instanceof PointerField && PluginDevices.isAudioFile(field) && !COMMON.has(schema.name)) {
                if (field.deprecated) {return}
                const name = pointerName()
                if (Reflect.has(target, name) || Reflect.has(spec, name)) {return panic(`${box.name}: the field '${schema.name}' takes the script name '${name}', which is taken`)}
                Object.defineProperty(target, name, {
                    enumerable: true,
                    get: (): Nullable<Sample> => {
                        const fileBox = Accessors.pointerBox(field, AudioFileBox)
                        return isNull(fileBox) ? null : AudioFiles.toSample(context, fileBox)
                    },
                    set: (sample: Nullable<Sample>) =>
                        AudioFiles.assign(context, field, () => isNull(sample) ? null : AudioFiles.use(context, sample))
                })
                return
            }
            if (field instanceof PointerField && PluginDevices.isSoundfontFile(field) && !COMMON.has(schema.name)) {
                if (field.deprecated) {return}
                const name = pointerName()
                if (Reflect.has(target, name) || Reflect.has(spec, name)) {return panic(`${box.name}: the field '${schema.name}' takes the script name '${name}', which is taken`)}
                Object.defineProperty(target, name, {
                    enumerable: true,
                    get: (): Nullable<SoundfontFile> => {
                        const fileBox = Accessors.pointerBox(field, SoundfontFileBox)
                        return isNull(fileBox) ? null : AudioFiles.toSoundfont(fileBox)
                    },
                    set: (file: Nullable<SoundfontFile>) => AudioFiles.assign(context, field,
                        () => isNull(file) ? null : AudioFiles.useSoundfont(context.boxGraph, file))
                })
                return
            }
            if (field instanceof PointerField && PluginDevices.isGroove(field) && !COMMON.has(schema.name)) {
                if (field.deprecated) {return}
                const name = pointerName()
                if (Reflect.has(target, name) || Reflect.has(spec, name)) {return panic(`${box.name}: the field '${schema.name}' takes the script name '${name}', which is taken`)}
                Object.defineProperty(target, name, {
                    enumerable: true,
                    get: (): Nullable<AnyGroove> => field.targetVertex.mapOr(vertex => GrooveImpls.wrap(context, vertex.box), null),
                    set: (groove: unknown) => GrooveImpls.write(context, field, groove)
                })
                return
            }
            if (field instanceof PointerField && PluginDevices.isSideChain(field) && !COMMON.has(schema.name)) {
                if (field.deprecated) {return}
                const name = pointerName()
                if (Reflect.has(target, name) || Reflect.has(spec, name)) {return panic(`${box.name}: the field '${schema.name}' takes the script name '${name}', which is taken`)}
                Object.defineProperty(target, name, {
                    enumerable: true,
                    get: (): Nullable<SideChainSource> => SideChains.read(context, field),
                    set: (source: Nullable<SideChainSource>) => SideChains.write(context, box, field, source)
                })
                return
            }
            if (field instanceof SchemaObjectField && schema.type === "object" && !COMMON.has(schema.name) && !field.deprecated) {
                if (schema.script === false) {return}
                const name = Strings.hyphenToCamelCase(schema.name)
                if (Reflect.has(target, name) || Reflect.has(spec, name)) {return panic(`${box.name}: the field '${schema.name}' takes the script name '${name}', which is taken`)}
                spec[name] = objectSpec(field, schema.class.fields)
                return
            }
            if (field instanceof ArrayField && !COMMON.has(schema.name) && !field.deprecated) {
                if (schema.type === "array" && schema.script === false) {return}
                const elements = field.fields()
                const name = schema.type === "array" && typeof schema.script === "string" ? schema.script : Strings.hyphenToCamelCase(schema.name)
                // a list of objects of plain fields (Vaporisateur's oscillators) as a list of nested objects
                if (schema.type === "array" && schema.element.type === "object") {
                    const element = schema.element
                    if (!isPlain(element.class.fields)) {return}
                    const objects = elements.filter((entry): entry is SchemaObjectField => entry instanceof SchemaObjectField)
                    if (objects.length !== elements.length) {return}
                    if (Reflect.has(target, name) || Reflect.has(spec, name)) {return panic(`${box.name}: the field '${schema.name}' takes the script name '${name}', which is taken`)}
                    spec[name] = objects.map(object => objectSpec(object, element.class.fields))
                    return
                }
                const primitives = elements.filter((entry): entry is PrimitiveField => entry instanceof PrimitiveField)
                if (primitives.length !== elements.length) {return}
                if (Reflect.has(target, name) || Reflect.has(spec, name)) {return panic(`${box.name}: the field '${schema.name}' takes the script name '${name}', which is taken`)}
                spec[name] = primitives
                return
            }
            if (schema.type === "reserved" || COMMON.has(schema.name) || !(field instanceof PrimitiveField)) {return}
            if ((schema.type === "int32" || schema.type === "float32" || schema.type === "boolean" || schema.type === "string")
                && schema.script === false) {return}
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
