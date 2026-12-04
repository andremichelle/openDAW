// Prepares a stock device's move to a plugin (packages/studio/stock-plugins/docs/moving-a-stock-device.md), run while
// its generated class and adapter still exist: `npx tsx scripts/move-stock-device.ts <BoxName>`
// 1. writes the forge schema as crates/stock-devices/<crate>/schema.json, pointer types by name, with the parameter
//    entries that make the schema show every parameter as the old adapter did, and reports what it cannot match
// 2. records fixtures/stock/<BoxName>.json (the default and an edited box as the generated class writes them, the old
//    adapter's parameters as they map, show and parse) and fixtures/stock/<BoxName>.od with its checksum (a project with
//    the device and an automation of its first parameter), StockPluginParity.test.ts checks the plugin against them
import {existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from "node:fs"
import * as path from "node:path"
import {fileURLToPath} from "node:url"
import {asInstanceOf, isDefined, Option, panic, UUID} from "@opendaw/lib-std"
import {
    BooleanField, Box, BoxGraph, BoxSchema, EffectDeviceSchemaBox, Field, Float32Field, Int32Field, InstrumentDeviceSchemaBox,
    ObjectField, PointerField, PointerTypes, SchemaBox, StringField
} from "@opendaw/lib-box"
import {AudioUnitBox, BoxIO, TrackBox} from "@opendaw/studio-boxes"
import {Pointers} from "@opendaw/studio-enums"
import {DeviceDefinitions} from "../../forge-boxes/src/schema/devices"
import {ProjectSkeleton} from "../src/project/ProjectSkeleton"
import {TrackType} from "../src/timeline/TrackType"
import {SchemaParameters} from "../src/devices/plugins/SchemaParameters"
import {StockDeviceRecords} from "./StockDeviceRecords"

const root = path.dirname(fileURLToPath(import.meta.url))
const STOCK_DEVICES = path.resolve(root, "../../../../crates/stock-devices")
const FIXTURES = path.resolve(root, "../src/plugins/fixtures/stock")

type Json = null | boolean | number | string | ReadonlyArray<Json> | { readonly [key: string]: Json }
type JsonRecord = { [key: string]: Json }

const boxName = process.argv[2] ?? panic("usage: move-stock-device.ts <BoxName>")
const forge: BoxSchema<Pointers> = DeviceDefinitions.find(schema => schema.class.name === boxName)
    ?? panic(`${boxName} is no forge device schema (already moved?)`)

// the crate whose plugin.json names the box
const crate = readdirSync(STOCK_DEVICES).map(name => path.join(STOCK_DEVICES, name))
    .find(folder => existsSync(path.join(folder, "plugin.json"))
        && JSON.parse(readFileSync(path.join(folder, "plugin.json"), "utf8")).boxType === boxName)
    ?? panic(`no crate's plugin.json names ${boxName}`)

// pointer types by name in the file, by number for the boxes built here
const named = (value: unknown, key: string = ""): Json => {
    if (Array.isArray(value)) {return value.map(entry => key === "accepts" ? Pointers[entry] : named(entry))}
    if (typeof value === "object" && value !== null) {
        return Object.fromEntries(Object.entries(value).map(([name, entry]) =>
            [name, name === "pointerType" && typeof entry === "number" ? Pointers[entry] : named(entry, name)]))
    }
    return value as Json
}
const numbered = (value: Json, key: string = ""): Json => {
    if (Array.isArray(value)) {return value.map(entry => key === "accepts" && typeof entry === "string" ? Pointers[entry as keyof typeof Pointers] : numbered(entry))}
    if (typeof value === "object" && value !== null) {
        return Object.fromEntries(Object.entries(value).map(([name, entry]) =>
            [name, name === "pointerType" && typeof entry === "string" ? Pointers[entry as keyof typeof Pointers] : numbered(entry, name)]))
    }
    return value
}

const schemaJson = named(forge) as JsonRecord
const kind = (schemaJson.tags as JsonRecord)["device-type"]

// the generated class and its old adapter
const graph = new BoxGraph<BoxIO.TypeMap>(Option.None)
const context = StockDeviceRecords.context(graph)
graph.beginTransaction()
const generated = BoxIO.create(boxName as keyof BoxIO.TypeMap, graph, UUID.parse("0f1e2d3c-4b5a-4968-8776-a5b4c3d2e1f0"))
graph.endTransaction()
const old = StockDeviceRecords.parameters(context, generated)

// the schema field (and its path of names) behind a field key path
const fieldSchemaOf = (keys: ReadonlyArray<number>): { schema: JsonRecord, names: ReadonlyArray<string> } => {
    let fields = ((schemaJson.class as JsonRecord).fields) as JsonRecord
    let schema: JsonRecord = {}
    const names: Array<string> = []
    keys.forEach((key, index) => {
        schema = fields[String(key)] as JsonRecord
        names.push(String(schema.name))
        if (index < keys.length - 1) {fields = ((schema.class as JsonRecord).fields) as JsonRecord}
    })
    return {schema, names}
}

const decimalsOf = (text: string): number => text.includes(".") ? text.length - text.indexOf(".") - 1 : 0

// what the schema shows for a field
const describeAll = (): ReadonlyArray<SchemaParameters.Description> => {
    const probe = new BoxGraph(Option.None)
    probe.beginTransaction()
    const schema = numbered(schemaJson) as unknown as BoxSchema<PointerTypes>
    const box: SchemaBox = kind === "instrument"
        ? InstrumentDeviceSchemaBox.create(probe, UUID.generate(), schema)
        : EffectDeviceSchemaBox.create(probe, UUID.generate(), schema)
    probe.endTransaction()
    return SchemaParameters.describe(box)
}
const keysOf = (field: Field): string => field.address.fieldKeys.join("/")

const unmatched: Array<string> = []
const propose = (): void => {
    const described = new Map(describeAll().map(description => [keysOf(description.field), description]))
    old.forEach(parameter => {
        const keys = parameter.field.address.fieldKeys
        const {schema} = fieldSchemaOf(Array.from(keys))
        const entry: JsonRecord = {...(schema.parameter as JsonRecord ?? {})}
        entry.name = parameter.name
        if ((parameter.anchor ?? 0) !== 0) {entry.anchor = parameter.anchor}
        const description = described.get(keys.join("/"))
        if (!isDefined(description)) {
            unmatched.push(`${keys.join("/")} ${parameter.name}: the schema makes no parameter of it (constraints ${JSON.stringify(schema.constraints)})`)
            return
        }
        if (description.type === "number" && (parameter.field instanceof Float32Field || parameter.field instanceof Int32Field)) {
            const probes = StockDeviceRecords.probes(parameter)
            const printed = probes.map(value => parameter.stringMapping.x(value))
            const shown = description.type === "number" ? probes.map(value => description.stringMapping.x(value)) : []
            if (printed.some(text => text.unit === "kHz")) {
                entry.format = "frequency"
                schema.parameter = entry
                return
            }
            if (printed.some((text, index) => text.unit !== shown[index]?.unit)) {entry.unit = printed[0].unit}
            const digits = Math.max(...printed.filter(text => /^-?\d/.test(text.value)).map(text => decimalsOf(text.value)), 0)
            if (printed.some((text, index) => text.value !== shown[index]?.value) && printed.every(text => /^-?[\d.]+$/.test(text.value))) {
                entry.fractionDigits = digits
            }
            if (parameter.field instanceof Int32Field && printed.some(text => !/^-?[\d.]+$/.test(text.value))) {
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
// verify against the old adapter, field by field
const described = new Map(describeAll().map(description => [keysOf(description.field), description]))
old.forEach(parameter => {
    const keys = keysOf(parameter.field)
    const description = described.get(keys)
    if (!isDefined(description)) {return}
    const problems = StockDeviceRecords.compare(StockDeviceRecords.record(parameter), {
        name: description.name, anchor: description.type === "number" ? description.anchor : undefined,
        valueMapping: description.valueMapping, stringMapping: description.stringMapping
    })
    problems.forEach(problem => unmatched.push(`${keys} ${parameter.name}: ${problem}`))
})

writeFileSync(path.join(crate, "schema.json"), JSON.stringify([schemaJson], null, 4) + "\n")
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
    const schema = schemaFields[String(field.fieldKey)] as JsonRecord
    if (!isDefined(schema) || schema.deprecated === true) {return}
    if (field instanceof ObjectField) {return edit(field.fields(), (schema.class as JsonRecord).fields as JsonRecord)}
    if (field instanceof BooleanField) {return field.setValue(!field.getValue())}
    if (field instanceof StringField) {
        const values = schema.values
        return field.setValue(Array.isArray(values) && values.length > 1 ? String(values[values.length - 1]) : `${field.fieldName} fixture`)
    }
    if (field instanceof Int32Field) {
        const constraints = schema.constraints
        const next = (min: number, max: number) => field.getValue() === max ? min : Math.min(max, field.getValue() + 1)
        if (constraints === "index") {return field.setValue(2)}
        const record: JsonRecord = typeof constraints === "object" && !Array.isArray(constraints) && isDefined(constraints) ? {...constraints} : {}
        if (isDefined(record.min)) {return field.setValue(next(Number(record.min), Number(record.max)))}
        if (isDefined(record.length)) {return field.setValue(next(0, Number(record.length) - 1))}
        if (Array.isArray(record.values)) {return field.setValue(Number(record.values[record.values.length - 1]))}
        return field.setValue(field.getValue() + 7)
    }
    if (field instanceof Float32Field) {
        const constraints = schema.constraints
        if (constraints === "unipolar") {return field.setValue(field.getValue() === 0.375 ? 0.625 : 0.375)}
        if (constraints === "bipolar") {return field.setValue(-0.375)}
        const record: JsonRecord = typeof constraints === "object" && !Array.isArray(constraints) && isDefined(constraints) ? {...constraints} : {}
        if (isDefined(record.min)) {return field.setValue(Number(record.min) + (Number(record.max) - Number(record.min)) * 0.375)}
        return field.setValue(field.getValue() - 1.25)
    }
})
const fixtureOf = (uuid: string, editing: boolean) => {
    const fixtureGraph = new BoxGraph<BoxIO.TypeMap>(Option.None)
    fixtureGraph.beginTransaction()
    const box: Box = BoxIO.create(boxName as keyof BoxIO.TypeMap, fixtureGraph, UUID.parse(uuid))
    if (editing) {edit(box.fields(), (schemaJson.class as JsonRecord).fields as JsonRecord)}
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
const device = BoxIO.create(boxName as keyof BoxIO.TypeMap, boxGraph, UUID.parse("2b3c4d5e-6f7a-4b8c-9d0e-1f2a3b4c5d6e"), box => {
    const target = kind === "midi-effect" ? unit.midiEffects : kind === "instrument" ? unit.input : unit.audioEffects
    asInstanceOf(box.record()["1"], PointerField).refer(target)
    edit(box.fields(), (schemaJson.class as JsonRecord).fields as JsonRecord)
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
