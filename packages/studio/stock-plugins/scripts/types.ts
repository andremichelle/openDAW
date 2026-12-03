import {existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from "node:fs"
import * as path from "node:path"
import {fileURLToPath} from "node:url"

const root = path.dirname(fileURLToPath(import.meta.url))
const STOCK_DEVICES = path.resolve(root, "../../../../crates/stock-devices")
const DIST = path.resolve(root, "../dist/plugins")

type Json = Record<string, unknown>
const isJson = (value: unknown): value is Json => value !== null && typeof value === "object" && !Array.isArray(value)
const object = (value: unknown): Json => isJson(value) ? value : {}

// the common fields of every device kind, typed on the box class already
const COMMON = new Set(["host", "index", "label", "icon", "enabled", "minimized"])

// as the box classes name a field: valid identifiers stay, hyphenated names are camel cased
const identifierOf = (name: string): string =>
    /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name) ? name : name.replace(/-([a-z0-9])/g, (_, char: string) => char.toUpperCase())
const typeNameOf = (name: string): string => identifierOf(name).replace(/^./, first => first.toUpperCase())

const baseOf = (schema: Json): string => {
    const kind = object(schema.tags)["device-type"]
    return kind === "instrument" ? "InstrumentDeviceSchemaBox"
        : kind === "audio-effect" || kind === "midi-effect" ? "EffectDeviceSchemaBox" : "DeviceSchemaBox"
}

// what a field's doc comment says when its parameter entry has no description: its range, unit and default
const documentationOf = (field: Json): string => {
    const description = object(field.parameter).description ?? field.description
    const values = Array.isArray(field.values) ? ` (one of ${field.values.map(value => JSON.stringify(value)).join(", ")})` : ""
    if (typeof description === "string") {return `${description}${values}`}
    const constraints = field.constraints
    const unit = typeof field.unit === "string" && field.unit !== "" ? ` ${field.unit}` : ""
    const range = typeof constraints === "string" ? `${constraints}${unit}`
        : isJson(constraints) && typeof constraints.length === "number" ? `0 to ${constraints.length - 1}${unit}`
            : isJson(constraints) && Array.isArray(constraints.values) ? `one of ${constraints.values.join(", ")}${unit}`
                : isJson(constraints) ? `${String(constraints.min)} to ${String(constraints.max)}${unit}` : unit.trim()
    const value = field.value !== undefined ? `default ${JSON.stringify(field.value)}${values}` : ""
    return [String(field.name), [range, value].filter(part => part !== "").join(", ")].filter(part => part !== "").join(": ")
}

type Rendered = { readonly interfaces: Array<string>, readonly classes: Set<string> }

// the class of one field, a nested object gets its own typed interfaces
const fieldType = (field: Json, owner: string, rendered: Rendered): string => {
    const use = (name: string): string => {
        rendered.classes.add(name)
        return name
    }
    switch (field.type) {
        case "float32": return `${use("Float32Field")}<PointerTypes>`
        case "int32": return `${use("Int32Field")}<PointerTypes>`
        case "boolean": return `${use("BooleanField")}<PointerTypes>`
        case "string": return `${use("StringField")}<PointerTypes>`
        case "bytes": return `${use("ByteArrayField")}<PointerTypes>`
        case "pointer": return `${use("PointerField")}<PointerTypes>`
        case "field": return `${use("Field")}<PointerTypes>`
        case "array": return `${use("ArrayField")}<${fieldType(object(field.element), owner, rendered)}>`
        case "object": {
            const name = `${owner}${typeNameOf(String(field.name))}`
            renderTyped(name, use("SchemaObjectField"), object(object(field.class).fields), new Set(), rendered)
            return name
        }
        default: return use("Field")
    }
}

// `<name>Fields` maps field names to their classes, `<name>` types `field(name)` with it
const renderTyped = (name: string, base: string, fields: Json, skip: ReadonlySet<string>, rendered: Rendered,
                     documentation: string = ""): void => {
    const entries = Object.entries(fields)
        .map(([key, value]) => ({key: Number(key), field: object(value)}))
        .filter(({field}) => field.type !== "reserved" && field.deprecated !== true && !skip.has(String(field.name)))
        .sort((a, b) => a.key - b.key)
        .map(({field}) => `    /** ${documentationOf(field)} */\n    readonly ${identifierOf(String(field.name))}: ${fieldType(field, name, rendered)}`)
    rendered.classes.add("Field")
    rendered.interfaces.push([
        `export interface ${name}Fields {`, ...entries, `}`,
        ``,
        ...(documentation === "" ? [] : [`/** ${documentation} */`]),
        `export interface ${name} extends ${base} {`,
        `    field<K extends keyof ${name}Fields>(name: K): Option<${name}Fields[K]>`,
        `    field(name: string): Option<Field>`,
        `}`
    ].join("\n"))
}

// the typed view of a plugin's boxes for SDK users, generated from its schema.json: the device box the manifest names
// on the box class of its kind, the plugin's other boxes on SchemaBox
export const renderTypes = (manifest: Json, schemas: unknown): string => {
    const list = Array.isArray(schemas) ? schemas.map(object) : []
    const isDevice = (schema: Json): boolean => object(schema.class).name === manifest.boxType
    const device = list.find(isDevice)
    if (device === undefined) {throw new Error(`${String(manifest.id)}: schema.json declares no '${String(manifest.boxType)}'`)}
    const classes = new Set<string>()
    const render = (schema: Json, base: string, skip: ReadonlySet<string>, documentation: string): Array<string> => {
        const rendered: Rendered = {interfaces: [], classes}
        classes.add(base)
        renderTyped(typeNameOf(String(object(schema.class).name)), base, object(object(schema.class).fields), skip, rendered,
            documentation)
        return rendered.interfaces.reverse()
    }
    const interfaces = [
        ...render(device, baseOf(device), COMMON, String(manifest.description)),
        ...list.filter(schema => !isDevice(schema)).flatMap(schema => render(schema, "SchemaBox", new Set(), ""))
    ]
    return [
        `// @generated from the schema.json of ${String(manifest.id)} ${String(manifest.version)}, do not edit.`,
        `import type {Option} from "@opendaw/lib-std"`,
        `import type {${[...classes, "PointerTypes"].sort().join(", ")}} from "@opendaw/lib-box"`,
        ``,
        ...interfaces.flatMap(text => [text, ""])
    ].join("\n")
}

// every stock plugin with a schema: <outDir>/<id>/types.d.ts, returns the files written
export const buildTypes = (outDir: string = DIST): ReadonlyArray<string> => readdirSync(STOCK_DEVICES)
    .map(folder => path.join(STOCK_DEVICES, folder))
    .filter(folder => existsSync(path.join(folder, "plugin.json")) && existsSync(path.join(folder, "schema.json")))
    .map(folder => {
        const manifest = object(JSON.parse(readFileSync(path.join(folder, "plugin.json"), "utf8")))
        const schema: unknown = JSON.parse(readFileSync(path.join(folder, "schema.json"), "utf8"))
        const outfile = path.join(outDir, String(manifest.id), "types.d.ts")
        mkdirSync(path.dirname(outfile), {recursive: true})
        writeFileSync(outfile, renderTypes(manifest, schema))
        return outfile
    })
