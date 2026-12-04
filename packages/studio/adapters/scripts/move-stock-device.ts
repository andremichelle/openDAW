// `npx tsx scripts/move-stock-device.ts <BoxName>` before the class goes: schema.json and fixtures/stock (moving-a-stock-device.md)
import {existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from "node:fs"
import * as path from "node:path"
import {fileURLToPath} from "node:url"
import {asInstanceOf, isAbsent, isDefined, Nullable, Option, panic, UUID, ValueMapping} from "@opendaw/lib-std"
import {
    BooleanField, Box, BoxGraph, BoxSchema, EffectDeviceSchemaBox, Field, Float32Field, Int32Field, InstrumentDeviceSchemaBox,
    ObjectField, PointerField, PointerTypes, SchemaBox, StringField
} from "@opendaw/lib-box"
import {AudioUnitBox, BoxIO, TrackBox} from "@opendaw/studio-boxes"
import {Pointers} from "@opendaw/studio-enums"
import {MidiKeys} from "@opendaw/lib-dsp"
import {DeviceDefinitions} from "../../forge-boxes/src/schema/devices"
import {ProjectSkeleton} from "../src/project/ProjectSkeleton"
import {TrackType} from "../src/timeline/TrackType"
import {PluginSchemas} from "../src/plugins/PluginSchemas"
import {SchemaParameters} from "../src/devices/plugins/SchemaParameters"
import {StockDeviceRecords} from "./StockDeviceRecords"

const root = path.dirname(fileURLToPath(import.meta.url))
const STOCK_DEVICES = path.resolve(root, "../../../../crates/stock-devices")
const FIXTURES = path.resolve(root, "../src/plugins/fixtures/stock")

type Json = Nullable<boolean | number | string | ReadonlyArray<Json> | { [key: string]: Json }>
type JsonRecord = { [key: string]: Json }

const boxName = process.argv[2] ?? panic("usage: move-stock-device.ts <BoxName>")
const forge: BoxSchema<Pointers> = DeviceDefinitions.find(schema => schema.class.name === boxName)
    ?? panic(`${boxName} is no forge device schema (already moved?)`)

// the crate whose plugin.json names the box
const crate = readdirSync(STOCK_DEVICES).map(name => path.join(STOCK_DEVICES, name))
    .find(folder => existsSync(path.join(folder, "plugin.json"))
        && JSON.parse(readFileSync(path.join(folder, "plugin.json"), "utf8")).boxType === boxName)
    ?? panic(`no crate's plugin.json names ${boxName}`)

// pointer types by name in the file
const named = (value: unknown, key: string = ""): Json => {
    if (Array.isArray(value)) {return value.map(entry => key === "accepts" && typeof entry === "number" ? Pointers[entry] : named(entry))}
    if (typeof value === "object" && isDefined(value)) {
        return Object.fromEntries(Object.entries(value).map(([name, entry]) =>
            [name, name === "pointerType" && typeof entry === "number" ? Pointers[entry] : named(entry, name)]))
    }
    return typeof value === "boolean" || typeof value === "number" || typeof value === "string" ? value : null
}
const isList = (value: Json): value is ReadonlyArray<Json> => Array.isArray(value)
// the record itself, proposals write into the schema through it
const recordOf = (value: Json): JsonRecord => typeof value === "object" && isDefined(value) && !isList(value) ? value : {}
const isBoxSchema = (value: unknown): value is BoxSchema<PointerTypes> =>
    typeof value === "object" && isDefined(value) && Reflect.get(value, "type") === "box"
const isBoxName = (name: string): name is keyof BoxIO.TypeMap => BoxIO.names.some(each => each === name)
if (!isBoxName(boxName)) {panic(`${boxName} has no generated class`)}
const generatedName: keyof BoxIO.TypeMap = isBoxName(boxName) ? boxName : panic(boxName)

const schemaJson = recordOf(named(forge))
const kind = recordOf(schemaJson.tags)["device-type"]

// the generated class and its old adapter
const graph = new BoxGraph<BoxIO.TypeMap>(Option.None)
const context = StockDeviceRecords.context(graph)
graph.beginTransaction()
const generated = BoxIO.create(generatedName, graph, UUID.parse("0f1e2d3c-4b5a-4968-8776-a5b4c3d2e1f0"))
graph.endTransaction()
const old = StockDeviceRecords.parameters(context, generated)

// the schema field (and its path of names) behind a field key path
const fieldSchemaOf = (keys: ReadonlyArray<number>): { schema: JsonRecord, names: ReadonlyArray<string> } => {
    let fields = recordOf(recordOf(schemaJson.class).fields)
    let schema: JsonRecord = {}
    const names: Array<string> = []
    // a list's key is followed by an element index, its elements share one schema
    let indexNext = false
    keys.forEach(key => {
        if (indexNext) {
            indexNext = false
            fields = recordOf(recordOf(recordOf(schema.element).class).fields)
            return
        }
        schema = recordOf(fields[String(key)])
        names.push(String(schema.name))
        if (schema.type === "array") {indexNext = true} else if (isDefined(schema.class)) {fields = recordOf(recordOf(schema.class).fields)}
    })
    return {schema, names}
}

const decimalsOf = (text: string): number => text.includes(".") ? text.length - text.indexOf(".") - 1 : 0

// what the schema shows for a field
const describeAll = (): ReadonlyArray<SchemaParameters.Description> => {
    const probe = new BoxGraph(Option.None)
    probe.beginTransaction()
    const numbered: unknown = PluginSchemas.pointerNumbers(schemaJson)
    const schema = isBoxSchema(numbered) ? numbered : panic("the converted schema is no box schema")
    const box: SchemaBox = kind === "instrument"
        ? InstrumentDeviceSchemaBox.create(probe, UUID.generate(), schema)
        : EffectDeviceSchemaBox.create(probe, UUID.generate(), schema)
    probe.endTransaction()
    return SchemaParameters.describe(box)
}
const keysOf = (field: Field): string => field.address.fieldKeys.join("/")

const unmatched: Array<string> = []
// a float the old adapter mapped as decibels (its bottom is -inf) though the forge schema says linear
const proposeDecibels = (): void => old.forEach(parameter => {
    if (!(parameter.field instanceof Float32Field) || parameter.valueMapping.y(0.0) !== Number.NEGATIVE_INFINITY) {return}
    const {schema} = fieldSchemaOf(Array.from(parameter.field.address.fieldKeys))
    const constraints = schema.constraints
    const [mid, max] = [parameter.valueMapping.y(0.5), parameter.valueMapping.y(1.0)]
    if (constraints === "decibel") {
        // the preset's floor (-72 dB) with the old adapter's middle and top, when the whole curve agrees
        const candidate = ValueMapping.decibel(-72.0, mid, max)
        const agrees = Array.from({length: 101}, (_, index) => index / 100)
            .every(unit => Object.is(candidate.y(unit), parameter.valueMapping.y(unit)))
        if (agrees && (mid !== -12.0 || max !== 0.0)) {schema.constraints = {min: -72.0, mid, max, scaling: "decibel"}}
        return
    }
    if (typeof constraints !== "object" || isAbsent(constraints) || Array.isArray(constraints) || constraints.scaling !== "linear") {return}
    schema.constraints = {min: constraints.min, mid, max, scaling: "decibel"}
})
proposeDecibels()
// a linear float the old adapter bent around a centre value (Convolver's pre-delay): the value at the knob's middle
const proposeCentres = (): void => old.forEach(parameter => {
    if (!(parameter.field instanceof Float32Field)) {return}
    const {schema} = fieldSchemaOf(Array.from(parameter.field.address.fieldKeys))
    const constraints = schema.constraints
    if (typeof constraints !== "object" || isAbsent(constraints) || Array.isArray(constraints) || constraints.scaling !== "linear") {return}
    const [min, max, centre] = [parameter.valueMapping.y(0.0), parameter.valueMapping.y(1.0), parameter.valueMapping.y(0.5)]
    if (!Number.isFinite(centre) || Math.abs(centre - (min + max) / 2) < 1e-9 * Math.max(1, Math.abs(max - min))) {return}
    const entry = recordOf(schema.parameter ?? null)
    if (isDefined(entry.curve)) {return}
    entry.curve = {type: "center", center: Number(centre.toPrecision(12))}
    schema.parameter = entry
})
proposeCentres()
// a float without a range the old adapter stepped through whole numbers (Delay's note values): its range as constraints
const proposeSteps = (): void => old.forEach(parameter => {
    if (!(parameter.field instanceof Float32Field)) {return}
    const {schema} = fieldSchemaOf(Array.from(parameter.field.address.fieldKeys))
    if (schema.constraints !== "any") {return}
    const [min, max, middle] = [parameter.valueMapping.y(0.0), parameter.valueMapping.y(1.0), parameter.valueMapping.y(0.5)]
    if (![min, max, middle].every(value => Number.isInteger(value)) || max - min < 1 || max - min > 64) {return}
    schema.constraints = {min, max, scaling: "linear"}
})
proposeSteps()
const propose = (): void => {
    const described = new Map(describeAll().map(description => [keysOf(description.field), description]))
    old.forEach(parameter => {
        const keys = parameter.field.address.fieldKeys
        const {schema} = fieldSchemaOf(Array.from(keys))
        const entry: JsonRecord = recordOf(schema.parameter ?? null)
        // a list element's own number in its name becomes "#", the elements share one schema (Tubular's "OP1")
        const element = Array.from(keys).findIndex((_, index) => index > 0 && fieldSchemaOf(Array.from(keys).slice(0, index)).schema.type === "array")
        entry.name = element < 0 ? parameter.name
            : parameter.name.replace(new RegExp(`(?<!\\d)${keys[element] + 1}(?!\\d)`), "#")
        if ((parameter.anchor ?? 0) !== 0) {entry.anchor = parameter.anchor}
        // a reset the old adapter gave apart from the field's default (a Revamp band's own frequency)
        if (parameter.resetValue !== parameter.field.initValue) {entry.reset = parameter.resetValue}
        const description = described.get(keys.join("/"))
        if (!isDefined(description)) {
            unmatched.push(`${keys.join("/")} ${parameter.name}: the schema makes no parameter of it (constraints ${JSON.stringify(schema.constraints)})`)
            return
        }
        if (description.type === "boolean" && parameter.field instanceof BooleanField) {
            // a switch the old adapter named other than On and Off (Nano's Mono and Poly)
            const labels = [false, true].map(value => parameter.stringMapping.x(value).value)
            if (labels.some((label, index) => label !== description.stringMapping.x(index === 1).value)) {entry.labels = labels}
            schema.parameter = entry
            return
        }
        if (description.type === "number" && (parameter.field instanceof Float32Field || parameter.field instanceof Int32Field)) {
            const probes = StockDeviceRecords.probes(parameter)
            const printed = probes.map(value => parameter.stringMapping.x(value))
            const shown = description.type === "number" ? probes.map(value => description.stringMapping.x(value)) : []
            // the house frequency format shows whole hertz, decimals below a kilohertz mean prefixed numbers (openDrum)
            if (printed.some(text => text.unit === "kHz")) {
                const decimalHertz = printed.some(text => text.unit === "Hz" && text.value.includes("."))
                if (decimalHertz) {
                    entry.unitPrefix = true
                    entry.fractionDigits = Math.max(...printed.filter(text => text.unit === "Hz").map(text => decimalsOf(text.value)))
                } else {
                    entry.format = "frequency"
                }
                schema.parameter = entry
                return
            }
            // semitones the old adapter showed in octaves (Surgeon's range)
            if (schema.unit === "st" && printed.every(text => text.unit === "oct")) {
                entry.format = "octaves"
                entry.fractionDigits = Math.max(...printed.map(text => decimalsOf(text.value)))
                schema.parameter = entry
                return
            }
            // integers with one value shown as "Off" (Surgeon's restart at 0)
            const offs = printed.flatMap((text, index) => text.value === "Off" ? [probes[index]] : [])
            if (parameter.field instanceof Int32Field && new Set(offs).size === 1 && printed.every(text => text.value === "Off"
                || /^-?\d+$/.test(text.value)) && new Set(printed.flatMap(({value}, index) => value === "Off" ? [] : [Number(value) - probes[index]])).size <= 1) {
                const [shift] = printed.flatMap(({value}, index) => value === "Off" ? [] : [Number(value) - probes[index]])
                const min = parameter.valueMapping.y(0.0)
                const max = parameter.valueMapping.y(1.0)
                if (max - min >= 64) {
                    entry.off = offs[0]
                    if ((shift ?? 0) !== 0) {entry.offset = shift}
                    schema.parameter = entry
                    return
                }
            }
            // integers shown shifted by a constant (Cubed's pattern from 1)
            const shifts = new Set(printed.map(({value}, index) => Number(value) - probes[index]))
            if (parameter.field instanceof Int32Field && printed.every(text => /^-?\d+$/.test(text.value)) && shifts.size === 1
                && !shifts.has(0)) {
                entry.offset = Array.from(shifts)[0]
                schema.parameter = entry
                return
            }
            const unit = String(schema.unit ?? "")
            if (unit.length > 0 && printed.some(text => text.unit !== unit && text.unit.length === unit.length + 1 && text.unit.endsWith(unit))) {
                entry.unitPrefix = true
            } else if (printed.some((text, index) => text.unit !== shown[index]?.unit)) {entry.unit = printed[0].unit}
            const digits = Math.max(...printed.filter(text => /^-?\d/.test(text.value)).map(text => decimalsOf(text.value)), 0)
            const numeric = (text: { value: string }): boolean => /^-?[\d.]+$/.test(text.value)
            if (printed.some((text, index) => numeric(text) && text.value !== shown[index]?.value) && printed.some(numeric)
                && printed.every(text => numeric(text) || !/\d/.test(text.value))) {
                entry.fractionDigits = digits
            }
            if (schema.constraints === "unipolar" && printed.some(text => text.value.startsWith("-"))) {
                entry.format = "bipolar-percent"
                delete entry.unit
            }
            if (parameter.field instanceof Int32Field && printed.every(({value}, index) => value === MidiKeys.toFullString(probes[index]))) {
                entry.format = "note"
            } else if (printed.some(text => !/^-?[\d.]+$/.test(text.value)) || (parameter.field instanceof Int32Field
                && new Set(printed.map(({value}, index) => Number(value) - probes[index])).size > 1)) {
                const min = parameter.valueMapping.y(0.0)
                const max = parameter.valueMapping.y(1.0)
                if (typeof min === "number" && typeof max === "number" && max - min < 64) {
                    entry.labels = Array.from({length: max - min + 1}, (_, index) => parameter.stringMapping.x(min + index).value)
                }
            }
        }
        schema.parameter = entry
    })
}
propose()
// the script name and doc of every own field, read from the old script facade and the API it implements
// the common device fields, the script API documents them on its device interfaces
const COMMON_FIELDS: ReadonlySet<string> = new Set(["host", "index", "label", "enabled", "minimized", "icon"])
const proposeScript = (): void => {
    const scripting = path.resolve(root, "../../scripting/src")
    const key = String(JSON.parse(readFileSync(path.join(crate, "plugin.json"), "utf8")).key)
    const facade = ["AudioEffects.ts", "MIDIEffects.ts", "Instruments.ts"]
        .map(file => path.join(scripting, "impl/devices", file)).filter(file => existsSync(file))
        .flatMap(file => readFileSync(file, "utf8").split(/\n(?=export class )/))
        .find(text => new RegExp(`box: ${boxName}\\b`).test(text)) ?? ""
    // a list the old facade reached element by element (Arpeggio's steps) is composed by the plugin's script module
    const composed = new Set(Array.from(facade.matchAll(/box\.(\w+)\.(?:getField\(|fields\(\)\.map)/g), ([, field]) => field))
    const scriptNames = new Map(Array.from(facade.matchAll(/(\w+): box\.(\w+)\b(?!\.getField|\.fields\(\)|\.\w)/g),
        ([, script, field]): [string, string] => [field, script]).filter(([field]) => !composed.has(field)))
    const api = readFileSync(path.join(scripting, "Api.ts"), "utf8")
    // the interface's own members and those of the interfaces it extends (SideChainable), its own win
    const membersOf = (name: string): ReadonlyArray<readonly [string, string]> => {
        const match = new RegExp(`export interface ${name}\\b([^{]*)\\{([\\s\\S]*?)\\n\\}`).exec(api)
        if (!isDefined(match)) {return []}
        const own = Array.from(match[2].matchAll(/\/\*\*\s*([\s\S]*?)\s*\*\/\s*\n\s*(?:readonly )?(\w+)\??:/g),
            ([, doc, member]): readonly [string, string] => [member, doc.replace(/^\*\s*/, "").replace(/(\s*\n\s*\*)+\s*/g, " ").trim()])
        const bases = Array.from(match[1].matchAll(/\b(\w+)\b/g), ([base]) => base).filter(base => base !== "extends")
        return [...bases.flatMap(membersOf), ...own]
    }
    const docs = new Map([`${key}Effect`, `${key}Instrument`, key].flatMap(membersOf))
    Object.values(recordOf(recordOf(schemaJson.class).fields)).forEach(value => {
        const schema = recordOf(value)
        // an instrument has no index of its own, a field "index" is its own (openDrum Perc's FM index)
        if (COMMON_FIELDS.has(String(schema.name)) && !(kind === "instrument" && schema.name === "index")) {return}
        const name = String(schema.name).replace(/-([a-z0-9])/g, (_, char: string) => char.toUpperCase())
        // a list of objects binds as a list of objects, a composed list of values (Arpeggio's steps) stays out
        if (composed.has(name) && schema.type === "array" && recordOf(schema.element).type !== "object") {schema.script = false}
        // a field the old facade neither bound nor documented stays out of the script API (a migration's version)
        const primitive = ["int32", "float32", "boolean", "string"].includes(String(schema.type))
        if (primitive && facade !== "" && !COMMON_FIELDS.has(String(schema.name)) && !scriptNames.has(name)
            && !new RegExp(`\\b${name}\\b`).test(facade) && !docs.has(name)) {schema.script = false}
        const script = scriptNames.get(name) ?? name
        const doc = docs.get(script)
        const parameter = isDefined(schema.parameter) ? recordOf(schema.parameter) : undefined
        if (script !== name) {
            if (isDefined(parameter)) {
                parameter.script = script
            } else if (schema.type === "pointer" || schema.type === "array") {
                schema.script = script
            } else {
                unmatched.push(`${name}: scripts call it ${script}, only a parameter or a pointer can rename`)
            }
        }
        if (isDefined(doc)) {
            if (isDefined(parameter)) {parameter.description = doc} else {schema.description = doc}
        }
    })
}
proposeScript()
// verify against the old adapter, field by field
const described = new Map(describeAll().map(description => [keysOf(description.field), description]))
old.forEach(parameter => {
    const keys = keysOf(parameter.field)
    const description = described.get(keys)
    if (!isDefined(description)) {return}
    const recorded = StockDeviceRecords.record(parameter)
    const problems = description.type === "number"
        ? StockDeviceRecords.compare(recorded, description)
        : StockDeviceRecords.compare(recorded, {...description, anchor: undefined})
    problems.forEach(problem => unmatched.push(`${keys} ${parameter.name}: ${problem}`))
})

// the plugin's own boxes: every forge device box pointing into a field the device or another of its boxes accepts it in
const ownBoxes = (): ReadonlyArray<BoxSchema<Pointers>> => {
    const accepted = (schema: BoxSchema<Pointers>): ReadonlyArray<Pointers> => Object.values(schema.class.fields)
        .flatMap(field => field.type === "field" && isDefined(field.pointerRules) ? field.pointerRules.accepts : [])
    const pointers = (schema: BoxSchema<Pointers>): ReadonlyArray<Pointers> => Object.values(schema.class.fields)
        .flatMap(field => field.type === "pointer" ? [field.pointerType] : [])
    const found: Array<BoxSchema<Pointers>> = []
    const visit = (owner: BoxSchema<Pointers>): void => DeviceDefinitions
        .filter(candidate => candidate !== forge && !found.includes(candidate)
            && pointers(candidate).some(type => accepted(owner).includes(type)))
        .forEach(candidate => {
            found.push(candidate)
            visit(candidate)
        })
    visit(forge)
    return found
}
writeFileSync(path.join(crate, "schema.json"), JSON.stringify([schemaJson, ...ownBoxes().map(schema => named(schema))], null, 4) + "\n")
const manifestFile = path.join(crate, "plugin.json")
const manifest: JsonRecord = JSON.parse(readFileSync(manifestFile, "utf8"))
if (!isDefined(manifest.version)) {
    const ordered: JsonRecord = {}
    Object.entries(manifest).forEach(([key, value]) => {
        if (key === "kind") {ordered.version = "1.0.0"}
        ordered[key] = value
    })
    writeFileSync(manifestFile, JSON.stringify(ordered, null, 4) + "\n")
}

// fixtures: the default box, every primitive field changed, a project automating the first parameter
const hex = (bytes: Uint8Array): string => Array.from(bytes, byte => byte.toString(16).padStart(2, "0")).join("")
const edit = (fields: ReadonlyArray<Field>, schemaFields: JsonRecord): void => fields.forEach(field => {
    const schema = recordOf(schemaFields[String(field.fieldKey)] ?? null)
    if (!isDefined(schema.type) || schema.deprecated === true) {return}
    if (field instanceof ObjectField) {return edit(field.fields(), recordOf(recordOf(schema.class).fields))}
    if (field instanceof BooleanField) {return field.setValue(!field.getValue())}
    if (field instanceof StringField) {
        const values = schema.values
        return field.setValue(Array.isArray(values) && values.length > 1 ? String(values[values.length - 1]) : `${field.fieldName} fixture`)
    }
    if (field instanceof Int32Field) {
        const constraints = schema.constraints
        const next = (min: number, max: number) => field.getValue() === max ? min : Math.min(max, field.getValue() + 1)
        if (constraints === "index") {return field.setValue(2)}
        const record = recordOf(constraints ?? null)
        if (isDefined(record.min)) {return field.setValue(next(Number(record.min), Number(record.max)))}
        if (isDefined(record.length)) {return field.setValue(next(0, Number(record.length) - 1))}
        if (Array.isArray(record.values)) {return field.setValue(Number(record.values[record.values.length - 1]))}
        return field.setValue(field.getValue() + 7)
    }
    if (field instanceof Float32Field) {
        const constraints = schema.constraints
        if (constraints === "unipolar") {return field.setValue(field.getValue() === 0.375 ? 0.625 : 0.375)}
        if (constraints === "bipolar") {return field.setValue(-0.375)}
        const record = recordOf(constraints ?? null)
        if (isDefined(record.min)) {return field.setValue(Number(record.min) + (Number(record.max) - Number(record.min)) * 0.375)}
        return field.setValue(field.getValue() - 1.25)
    }
})
const fixtureOf = (uuid: string, editing: boolean) => {
    const fixtureGraph = new BoxGraph<BoxIO.TypeMap>(Option.None)
    fixtureGraph.beginTransaction()
    const box: Box = BoxIO.create(generatedName, fixtureGraph, UUID.parse(uuid))
    if (editing) {edit(box.fields(), recordOf(recordOf(schemaJson.class).fields))}
    fixtureGraph.endTransaction()
    return {uuid, bytes: hex(new Uint8Array(box.toArrayBuffer())), checksum: hex(new Uint8Array(fixtureGraph.checksum()))}
}
mkdirSync(FIXTURES, {recursive: true})
const {boxGraph, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
    ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
boxGraph.beginTransaction()
const unit = AudioUnitBox.create(boxGraph, UUID.parse("1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d"), box => {
    box.collection.refer(rootBox.audioUnits)
    box.output.refer(primaryAudioBusBox.input)
    box.index.setValue(1)
})
const device = BoxIO.create(generatedName, boxGraph, UUID.parse("2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e"), box => {
    const target = kind === "midi-effect" ? unit.midiEffects : kind === "instrument" ? unit.input : unit.audioEffects
    asInstanceOf(box.record()["1"], PointerField).refer(target)
    edit(box.fields(), recordOf(recordOf(schemaJson.class).fields))
})
const projectContext = StockDeviceRecords.context(boxGraph)
const automated = Option.wrap(StockDeviceRecords.parameters(projectContext, device)[0]).map(parameter => parameter.field)
projectContext.boxAdapters.terminate()
automated.ifSome(field => TrackBox.create(boxGraph, UUID.parse("3c4d5e6f-7a8b-4c9d-8e0f-2a3b4c5d6e7f"), box => {
    box.type.setValue(TrackType.Value)
    box.enabled.setValue(true)
    box.index.setValue(0)
    box.target.refer(field)
    box.tracks.refer(unit.tracks)
}))
boxGraph.endTransaction()
writeFileSync(path.join(FIXTURES, `${boxName}.od`), new Uint8Array(ProjectSkeleton.encode(boxGraph)))
writeFileSync(path.join(FIXTURES, `${boxName}.json`), JSON.stringify({
    note: `${boxName} as the generated class and its adapter wrote it before the device became a plugin (scripts/move-stock-device.ts)`,
    kind, device: UUID.toString(device.address.uuid),
    automated: automated.mapOr(field => field.address.fieldKeys.join("/"), ""),
    checksum: hex(new Uint8Array(boxGraph.checksum())),
    defaults: fixtureOf("4d5e6f7a-8b9c-4dae-9f1a-3b4c5d6e7f80", false),
    edited: fixtureOf("5e6f7a8b-9cad-4ebf-8a2b-4c5d6e7f8091", true),
    parameters: old.map(StockDeviceRecords.record)
}, null, 4) + "\n")

console.log(`wrote ${path.relative(process.cwd(), path.join(crate, "schema.json"))} and fixtures/stock/${boxName}.*`)
console.log(unmatched.length === 0 ? "every parameter shows as the old adapter did" : `UNMATCHED:\n${unmatched.join("\n")}`)
