import {existsSync, readdirSync, readFileSync} from "node:fs"
import * as path from "node:path"
import {fileURLToPath} from "node:url"

const scripts = path.dirname(fileURLToPath(import.meta.url))
export const STOCK_DEVICES = path.resolve(scripts, "../../../../crates/stock-devices")
export const PLUGIN_API_FILE = path.resolve(scripts, "../src/PluginApi.ts")
export const PLUGIN_IMPLS_FILE = path.resolve(scripts, "../src/impl/devices/PluginAudioEffectImpls.ts")

type Json = Record<string, unknown>

// the fields every device has, the script API reaches them through its common interface
const COMMON = new Set(["host", "index", "label", "enabled", "minimized"])
const KINDS: Record<string, { readonly base: string, readonly map: string, readonly suffix: string }> = {
    "audio-effect": {base: "AudioEffect", map: "PluginAudioEffects", suffix: "Effect"}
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
            const length = object(field.constraints).length
            return typeof length === "number" ? Array.from({length}, (_, index) => String(index)).join(" | ") : "int"
        }
        default: return undefined
    }
}

// a plugin with a script module brings its declarations (script/script.d.ts), they replace the generated ones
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
        if (typeof manifest.script !== "string") {return {manifest, schema}}
        if (!existsSync(declarationsFile)) {throw new Error(`${String(manifest.id)}: a script module needs script/script.d.ts`)}
        return {manifest, schema, declarations: readFileSync(declarationsFile, "utf8").trim()}
    })

const pluginsOf = (files: ReadonlyArray<PluginFiles>) => files
    .map(({manifest, schema, declarations}) => ({manifest: object(manifest), schema: object(schema), declarations}))
    .filter(({manifest}) => typeof manifest.kind === "string" && manifest.kind in KINDS)
    .sort((a, b) => String(a.manifest.key).localeCompare(String(b.manifest.key)))

// the own fields a script reaches by name: identifier and type, in key order
const scriptFieldsOf = (schema: Json): ReadonlyArray<{ readonly name: string, readonly type: string, readonly field: Json }> =>
    Object.entries(object(object(schema.class).fields))
        .map(([fieldKey, value]) => ({fieldKey: Number(fieldKey), field: object(value)}))
        .filter(({field}) => !COMMON.has(String(field.name)) && field.deprecated !== true && typeOf(field) !== undefined)
        .sort((a, b) => a.fieldKey - b.fieldKey)
        .map(({field}) => ({name: identifierOf(String(field.name)), type: String(typeOf(field)), field}))

const numberTypesIn = (texts: ReadonlyArray<string>): ReadonlyArray<string> =>
    ["bipolar", "float", "int", "unitValue"].filter(type => texts.some(text => text.includes(`: ${type}\n`)))

// the typed facades of the stock plugins without a script module: the generic facade binds the fields at runtime,
// each class only states the types its declaration promises
export const renderPluginImpls = (files: ReadonlyArray<PluginFiles> = readPlugins()): string => {
    const plugins = pluginsOf(files)
    const classes = plugins.map(({manifest, schema, declarations}) => {
        const key = String(manifest.key)
        // a script module adds members the declarations name, the class takes them all from its declaration
        if (declarations !== undefined) {
            return [
                `export interface ${key}EffectImpl extends ${key}Effect {}`,
                ``,
                `export class ${key}EffectImpl extends PluginAudioEffectImpl {`,
                `    declare readonly key: "${key}"`,
                `}`
            ].join("\n")
        }
        return [
            `export class ${key}EffectImpl extends PluginAudioEffectImpl implements ${key}Effect {`,
            `    declare readonly key: "${key}"`,
            ...scriptFieldsOf(schema).map(({name, type}) => `    declare ${name}: ${type}`),
            `}`
        ].join("\n")
    })
    const numbers = numberTypesIn(classes)
    return [
        "// @generated by scripts/generate-plugin-api.ts from crates/stock-devices/*/plugin.json and schema.json, do not edit.",
        "// Regenerate via: npm run generate-plugin-api -w @opendaw/studio-scripting",
        ...(numbers.length > 0 ? [`import type {${numbers.join(", ")}} from "@opendaw/lib-std"`] : []),
        `import {Func, Option} from "@opendaw/lib-std"`,
        `import {Box, EffectDeviceSchemaBox} from "@opendaw/lib-box"`,
        `import type {AnyAudioUnit} from "../../Api"`,
        `import type {${plugins.map(({manifest}) => `${String(manifest.key)}Effect`).join(", ")}} from "../../PluginApi"`,
        `import {Context} from "../Context"`,
        `import {PluginAudioEffectImpl} from "./PluginAudioEffectImpl"`,
        "",
        ...classes.flatMap(text => [text, ""]),
        `export type AnyPluginAudioEffectImpl = ${plugins.length === 0 ? "never" : plugins.map(({manifest}) => `${String(manifest.key)}EffectImpl`).join(" | ")}`,
        "",
        "export namespace PluginAudioEffectImpls {",
        "    // the facade of a stock plugin's audio effect box",
        "    export const create = (context: Context, box: EffectDeviceSchemaBox,",
        "                           audioUnitOf: Func<Box, AnyAudioUnit>): Option<AnyPluginAudioEffectImpl> => {",
        "        switch (box.name) {",
        ...plugins.map(({manifest}) =>
            `            case "${String(manifest.boxType)}": return Option.wrap(new ${String(manifest.key)}EffectImpl(context, box, "${String(manifest.key)}", audioUnitOf))`),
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
        const fields = scriptFieldsOf(schema).map(({name, type, field}) => {
            const description = object(field.parameter).description ?? field.description
            const doc = typeof description === "string" ? description : String(field.name)
            return `    /** ${doc} */\n    ${name}: ${type}`
        })
        return [
            `/**`,
            ` * ${String(manifest.description)}`,
            ` * @group Audio Effects`,
            ` */`,
            `export interface ${key}${suffix} extends ${base} {`,
            `    /** Always "${key}" */`,
            `    readonly key: "${key}"`,
            ...fields,
            `}`
        ].join("\n")
    })
    const entries = plugins.map(({manifest}) => {
        const name = `${String(manifest.key)}${KINDS[String(manifest.kind)].suffix}`
        return `    /** {@link ${name}} */\n    "${String(manifest.key)}": ${name}`
    })
    const numbers = numberTypesIn(interfaces)
    return [
        "// @generated by scripts/generate-plugin-api.ts from crates/stock-devices/*/plugin.json and schema.json, do not edit.",
        "// Regenerate via: npm run generate-plugin-api -w @opendaw/studio-scripting",
        ...(numbers.length > 0 ? [`import type {${numbers.join(", ")}} from "@opendaw/lib-std"`] : []),
        "import type {AudioEffect} from \"./Api\"",
        "",
        ...interfaces.flatMap(text => [text, ""]),
        "/**",
        " * The audio effects of the stock plugins by key, part of {@link AudioEffects}",
        " * @group Audio Effects",
        " */",
        "export interface PluginAudioEffects {",
        entries.join("\n"),
        "}",
        ""
    ].join("\n")
}
