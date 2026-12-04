import {existsSync, readdirSync, readFileSync} from "node:fs"
import * as path from "node:path"
import {fileURLToPath} from "node:url"

const scripts = path.dirname(fileURLToPath(import.meta.url))
export const STOCK_DEVICES = path.resolve(scripts, "../../../../crates/stock-devices")
export const PLUGIN_API_FILE = path.resolve(scripts, "../src/PluginApi.ts")
export const PLUGIN_IMPLS_FILE = path.resolve(scripts, "../src/impl/devices/PluginAudioEffectImpls.ts")
export const PLUGIN_MIDI_IMPLS_FILE = path.resolve(scripts, "../src/impl/devices/PluginMIDIEffectImpls.ts")
export const PLUGIN_INSTRUMENT_IMPLS_FILE = path.resolve(scripts, "../src/impl/devices/PluginInstrumentImpls.ts")

type Json = Record<string, unknown>

// the fields every device has, the script API reaches them through its common interface
const COMMON = new Set(["host", "index", "label", "icon", "enabled", "minimized"])
// an instrument sits alone in its host, a field "index" is its own (openDrum Perc's FM index)
const INSTRUMENT_COMMON = new Set(["host", "label", "icon", "enabled", "minimized"])
type Kind = {
    readonly base: string, readonly map: string, readonly suffix: string, readonly group: string, readonly noun: string
    readonly impl: string, readonly impls: string, readonly union: string, readonly box: string, readonly unit: boolean
}
const KINDS: Record<string, Kind> = {
    "audio-effect": {
        base: "AudioEffect", map: "PluginAudioEffects", suffix: "Effect", group: "Audio Effects", noun: "audio effect",
        impl: "PluginAudioEffectImpl", impls: "PluginAudioEffectImpls", union: "AnyPluginAudioEffectImpl",
        box: "EffectDeviceSchemaBox", unit: true
    },
    "midi-effect": {
        base: "MIDIEffect", map: "PluginMIDIEffects", suffix: "Effect", group: "MIDI Effects", noun: "MIDI effect",
        impl: "PluginMIDIEffectImpl", impls: "PluginMIDIEffectImpls", union: "AnyPluginMIDIEffectImpl",
        box: "EffectDeviceSchemaBox", unit: true
    },
    "instrument": {
        base: "Instrument", map: "PluginInstruments", suffix: "", group: "Instruments", noun: "instrument",
        impl: "PluginInstrumentImpl", impls: "PluginInstrumentImpls", union: "AnyPluginInstrumentImpl",
        box: "InstrumentDeviceSchemaBox", unit: false
    }
}

const isJson = (value: unknown): value is Json => value !== null && typeof value === "object" && !Array.isArray(value)
const object = (value: unknown): Json => isJson(value) ? value : {}

// as the box classes name a field: valid identifiers stay, hyphenated names are camel cased
const identifierOf = (name: string): string =>
    /^[A-Za-z_$][A-Za-z0-9_]*$/.test(name) ? name : name.replace(/-([a-z0-9])/g, (_, char: string) => char.toUpperCase())

const typeOf = (field: Json): string | undefined => {
    switch (field.type) {
        case "float32": return field.constraints === "unipolar" ? "unitValue" : field.constraints === "bipolar" ? "bipolar" : "float"
        case "boolean": return "boolean"
        case "string": {
            const values = field.values
            return Array.isArray(values) ? values.map(value => JSON.stringify(String(value))).join(" | ") : "string"
        }
        case "int32": {
            const {length, values} = object(field.constraints)
            if (Array.isArray(values)) {return values.map(value => String(value)).join(" | ")}
            return typeof length === "number" ? Array.from({length}, (_, index) => String(index)).join(" | ") : "int"
        }
        case "pointer": return field.pointerType === "SideChain" ? "Nullable<SideChainSource>"
            : field.pointerType === "AudioFile" ? "Nullable<Sample>"
                : field.pointerType === "SoundfontFile" ? "Nullable<SoundfontFile>"
                : field.pointerType === "Groove" ? "Nullable<AnyGroove>" : undefined
        case "array": {
            const element = typeOf(object(field.element))
            const primitive = ["int32", "float32", "boolean", "string"].includes(String(object(field.element).type))
            return isDefinedType(element) && primitive ? `ReadonlyArray<${element}>` : undefined
        }
        default: return undefined
    }
}

// a plugin with a script module or with nested objects brings its declarations (script/script.d.ts), they replace the
// generated ones
export type PluginFiles = { readonly manifest: unknown, readonly schema: unknown, readonly declarations?: string }

// every stock plugin with a schema: its manifest and its schema
export const readPlugins = (stockDevices: string = STOCK_DEVICES): ReadonlyArray<PluginFiles> => readdirSync(stockDevices)
    .map(crate => path.join(stockDevices, crate))
    .filter(folder => existsSync(path.join(folder, "plugin.json")) && existsSync(path.join(folder, "schema.json")))
    .map(folder => {
        const manifest = object(JSON.parse(readFileSync(path.join(folder, "plugin.json"), "utf8")))
        const list: unknown = JSON.parse(readFileSync(path.join(folder, "schema.json"), "utf8"))
        // schema.json lists the plugin's box types, the device box is the one the manifest names
        const schema = Array.isArray(list) ? list.find(box => object(object(box).class).name === manifest.boxType) : undefined
        const declarationsFile = path.join(folder, "script", "script.d.ts")
        if (!existsSync(declarationsFile)) {
            if (typeof manifest.script === "string") {throw new Error(`${String(manifest.id)}: a script module needs script/script.d.ts`)}
            return {manifest, schema}
        }
        return {manifest, schema, declarations: readFileSync(declarationsFile, "utf8").trim()}
    })

const pluginsOf = (files: ReadonlyArray<PluginFiles>) => files
    .map(({manifest, schema, declarations}) => ({manifest: object(manifest), schema: object(schema), declarations}))
    .filter(({manifest}) => typeof manifest.kind === "string" && manifest.kind in KINDS)
    .sort((a, b) => String(a.manifest.key).localeCompare(String(b.manifest.key)))

// a parameter can name itself for scripts when its field name is taken (a field "key" next to the device's key)
const scriptNameOf = (field: Json): string => {
    const script = field.type === "pointer" || field.type === "array" ? field.script : object(field.parameter).script
    return typeof script === "string" ? script : identifierOf(String(field.name))
}

// the own fields a script reaches by name: identifier and type, in key order
const scriptFieldsOf = (schema: Json, kind: string): ReadonlyArray<{ readonly name: string, readonly type: string, readonly field: Json }> =>
    Object.entries(object(object(schema.class).fields))
        .map(([fieldKey, value]) => ({fieldKey: Number(fieldKey), field: object(value)}))
        .filter(({field}) => !(kind === "instrument" ? INSTRUMENT_COMMON : COMMON).has(String(field.name)) && field.deprecated !== true && field.script !== false && typeOf(field) !== undefined)
        .sort((a, b) => a.fieldKey - b.fieldKey)
        .map(({field}) => ({name: scriptNameOf(field), type: String(typeOf(field)), field}))

const isDefinedType = (type: string | undefined): type is string => type !== undefined
// a list of values is read-only, its elements are set one by one
const memberOf = (name: string, type: string): string =>
    type.startsWith("ReadonlyArray<") || type === "Nullable<AnyGroove>" ? `readonly ${name}: ${type}` : `${name}: ${type}`
const numberTypesIn = (texts: ReadonlyArray<string>): ReadonlyArray<string> => [
    ...["bipolar", "float", "int", "unitValue"].filter(type => texts.some(text => text.includes(`: ${type}\n`) || text.includes(`<${type}>`))),
    ...(texts.some(text => text.includes(": Nullable<")) ? ["Nullable"] : [])
]
const sideChainIn = (texts: ReadonlyArray<string>): ReadonlyArray<string> =>
    ["AnyGroove", "Sample", "SideChainSource", "SoundfontFile"].filter(name => texts.some(text => new RegExp(`\\b${name}\\b`).test(text)))

// the typed facades of the stock plugins of a kind: the generic facade binds the fields at runtime, each class only
// states the types its declaration promises, a plugin with a script module takes every declared member
export const renderPluginImpls = (files: ReadonlyArray<PluginFiles> = readPlugins(), kind: string = "audio-effect"): string => {
    const {impl, impls, union, noun, suffix, box, unit} = KINDS[kind]
    const plugins = pluginsOf(files).filter(({manifest}) => manifest.kind === kind)
    const classes = plugins.map(({manifest, schema, declarations}) => {
        const key = String(manifest.key)
        if (declarations !== undefined) {
            return [
                `export interface ${key}${suffix}Impl extends ${key}${suffix} {}`,
                ``,
                `export class ${key}${suffix}Impl extends ${impl} {`,
                `    declare readonly key: "${key}"`,
                `}`
            ].join("\n")
        }
        return [
            `export class ${key}${suffix}Impl extends ${impl} implements ${key}${suffix} {`,
            `    declare readonly key: "${key}"`,
            ...scriptFieldsOf(schema, kind).map(({name, type}) => `    declare ${memberOf(name, type)}`),
            `}`
        ].join("\n")
    })
    const numbers = numberTypesIn(classes)
    const declared = plugins.map(({manifest}) => `${String(manifest.key)}${suffix}`)
    return [
        "// @generated by scripts/generate-plugin-api.ts from crates/stock-devices/*/plugin.json and schema.json, do not edit.",
        "// Regenerate via: npm run generate-plugin-api -w @opendaw/studio-scripting",
        ...(numbers.length > 0 ? [`import type {${numbers.join(", ")}} from "@opendaw/lib-std"`] : []),
        unit ? `import {Func, Option} from "@opendaw/lib-std"` : `import {Option} from "@opendaw/lib-std"`,
        unit ? `import {Box, ${box}} from "@opendaw/lib-box"` : `import {${box}} from "@opendaw/lib-box"`,
        ...(unit || sideChainIn(classes).length > 0
            ? [`import type {${[...(unit ? ["AnyAudioUnit"] : []), ...sideChainIn(classes)].join(", ")}} from "../../Api"`] : []),
        ...(declared.length > 0 ? [`import type {${declared.join(", ")}} from "../../PluginApi"`] : []),
        `import {Context} from "../Context"`,
        `import {${impl}} from "./${impl}"`,
        "",
        ...classes.flatMap(text => [text, ""]),
        `export type ${union} = ${plugins.length === 0 ? "never" : plugins.map(({manifest}) => `${String(manifest.key)}${suffix}Impl`).join(" | ")}`,
        "",
        `export namespace ${impls} {`,
        `    // the facade of a stock plugin's ${noun} box`,
        ...(unit ? [
            `    export const create = (context: Context, box: ${box},`,
            `                           audioUnitOf: Func<Box, AnyAudioUnit>): Option<${union}> => {`
        ] : [`    export const create = (context: Context, box: ${box}): Option<${union}> => {`]),
        "        switch (box.name) {",
        ...plugins.map(({manifest}) =>
            `            case "${String(manifest.boxType)}": return Option.wrap(new ${String(manifest.key)}${suffix}Impl(context, box, "${String(manifest.key)}"${unit ? ", audioUnitOf" : ""}))`),
        "            default: return Option.None",
        "        }",
        "    }",
        "}",
        ""
    ].join("\n")
}

// the script declarations of the stock plugins, generated from each plugin's manifest and schema
export const renderPluginApi = (files: ReadonlyArray<PluginFiles> = readPlugins()): string => {
    const plugins = pluginsOf(files)
    const interfaces = plugins.map(({manifest, schema, declarations}) => {
        if (declarations !== undefined) {return declarations}
        const {base, suffix} = KINDS[String(manifest.kind)]
        const key = String(manifest.key)
        const fields = scriptFieldsOf(schema, String(manifest.kind)).map(({name, type, field}) => {
            const description = object(field.parameter).description ?? field.description
            const doc = typeof description === "string" ? description : String(field.name)
            return `    /** ${doc} */\n    ${memberOf(name, type)}`
        })
        return [
            `/**`,
            ` * ${String(manifest.description)}`,
            ` * @group ${KINDS[String(manifest.kind)].group}`,
            ` */`,
            `export interface ${key}${suffix} extends ${base} {`,
            `    /** Always "${key}" */`,
            `    readonly key: "${key}"`,
            ...fields,
            `}`
        ].join("\n")
    })
    const maps = Object.entries(KINDS).flatMap(([kind, {map, suffix, group, base}]) => [
        "/**",
        ` * The ${group.toLowerCase().replace("midi", "MIDI")} of the stock plugins by key, part of {@link ${base}s}`,
        ` * @group ${group}`,
        " */",
        `export interface ${map} {`,
        ...plugins.filter(({manifest}) => manifest.kind === kind).map(({manifest}) => {
            const name = `${String(manifest.key)}${suffix}`
            return `    /** {@link ${name}} */\n    "${String(manifest.key)}": ${name}`
        }),
        "}",
        ""
    ])
    const numbers = numberTypesIn(interfaces)
    const apiTypes = ["AnyGroove", "AudioEffect", "DeepPartial", "Instrument", "MIDIEffect", "Sample", "SideChainSource",
        "SoundfontFile", "VoicingMode", "ClassicWaveform"]
        .filter(name => interfaces.some(text => new RegExp(`\\b${name}\\b`).test(text)))
    return [
        "// @generated by scripts/generate-plugin-api.ts from crates/stock-devices/*/plugin.json and schema.json, do not edit.",
        "// Regenerate via: npm run generate-plugin-api -w @opendaw/studio-scripting",
        ...(numbers.length > 0 ? [`import type {${numbers.join(", ")}} from "@opendaw/lib-std"`] : []),
        ...(apiTypes.length > 0 ? [`import type {${apiTypes.join(", ")}} from "./Api"`] : []),
        "",
        ...interfaces.flatMap(text => [text, ""]),
        ...maps
    ].join("\n")
}
