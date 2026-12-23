import {mkdirSync, readFileSync, writeFileSync} from "node:fs"
import * as path from "node:path"
import {fileURLToPath} from "node:url"
import {isRecord} from "../../../lib/std/src/lang"
import {DeviceBaseSchemas, ParameterPointerRules} from "../../boxes/src/constants"
import {Pointers} from "../../enums/src/Pointers"
import {IconSymbol} from "../../enums/src/IconSymbol"
import {Colors} from "../../enums/src/Colors"

export const REPOSITORY = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")
export const FORMATS = path.resolve(REPOSITORY, "packages/studio/plugin-docs/docs/guide/18-formats.md")

export const source = (relative: string): string => readFileSync(path.resolve(REPOSITORY, relative), "utf8").trimEnd()
export const block = (language: string, text: string): string => ["```" + language, text, "```"].join("\n")

// a schema with its pointer type numbers written as the names a schema.json uses
const named = (value: unknown, key: string = ""): unknown => {
    const nameOf = (number: unknown): unknown => typeof number === "number" ? Pointers[number] : number
    if (key === "pointerType") {return nameOf(value)}
    if (key === "accepts" && Array.isArray(value)) {return value.map(nameOf)}
    if (Array.isArray(value)) {return value.map(element => named(element))}
    if (isRecord(value)) {
        return Object.fromEntries(Object.entries(value).map(([entryKey, entry]) => [entryKey, named(entry, entryKey)]))
    }
    return value
}

const withoutImports = (text: string): string => text.split("\n").filter(line => !line.startsWith("import ")).join("\n").trim()

// the number constraints without the helpers that check them
const constraints = (): string => `${withoutImports(source("packages/lib/box/src/constraints.ts"))
    .split("\n    // the integer constraint as a discriminated union")[0].trimEnd()}\n}`

const pointerTypes = (): ReadonlyArray<string> => Object.entries(Pointers)
    .filter(([name, value]) => typeof value === "number" && !Number.isNaN(value) && name !== "Deprecated")
    .map(([name]) => name)

const TEMPLATE = "packages/studio/plugin-kit/template"

// the template as `init my-gain com.example.gain "My Gain"` writes it
const instantiated = (relative: string): string => source(`${TEMPLATE}/${relative}`)
    .replaceAll("__ID__", "com.example.gain").replaceAll("__NAME__", "My Gain").replaceAll("__KEY__", "MyGain")
    .replaceAll("__CRATE__", "com-example-gain").replaceAll("__MODULE__", "com_example_gain")

const iconNames = (): ReadonlyArray<string> => Object.keys(IconSymbol).filter(name => Number.isNaN(Number(name)))

export const renderFormats = (): string => [
    "---",
    "title: Formats",
    "group: Guide",
    "order: 18",
    "---",
    "",
    "# Formats",
    "",
    "Generated from the openDAW source at every build, so it is always the current format.",
    "",
    "## The common device fields per kind",
    "",
    "Copy these into the device box of a schema.json as they are, with the box's `pointerRules` and `tags`. `name` is the",
    "plugin's box type. The plugin's own fields start at key 10.",
    "",
    ...Object.entries(DeviceBaseSchemas).flatMap(([kind, schema]) =>
        [`### ${kind}`, "", block("json", JSON.stringify(named(schema), null, 2)), ""]),
    "## The pointer rules of a parameter",
    "",
    "A field with these rules is automatable and becomes a parameter:",
    "",
    block("json", JSON.stringify(named(ParameterPointerRules))),
    "",
    "## Pointer types",
    "",
    "The names a schema.json uses in `pointerType` and in `pointerRules.accepts`:",
    "",
    pointerTypes().map(name => `\`${name}\``).join(", "),
    "",
    "## The schema format",
    "",
    "The types of a schema.json (`packages/lib/box/src/schema.ts`). In a schema.json `E`, a pointer type, is its name.",
    "",
    block("typescript", withoutImports(source("packages/lib/box/src/schema.ts"))),
    "",
    "The constraints of numbers (`packages/lib/box/src/constraints.ts`):",
    "",
    block("typescript", constraints()),
    "",
    "## Icon names",
    "",
    "The values of plugin.json `icon`, `factory.icon` and the `icon` options of the house controls:",
    "",
    iconNames().map(name => `\`${name}\``).join(", "),
    "",
    "## Colour names",
    "",
    "The values of the `color` options of the house controls:",
    "",
    Object.keys(Colors).map(name => `\`${name}\``).join(", "),
    "",
    "## The reference plugin",
    "",
    "The plugin `init my-gain com.example.gain \"My Gain\"` writes, file by file.",
    "",
    ...[["plugin.json", "json"], ["schema.json", "json"], ["Cargo.toml", "toml"], ["src/lib.rs", "rust"],
        ["editor/index.tsx", "tsx"], ["editor/Editor.sass", "sass"]]
        .flatMap(([file, language]) => [`### ${file}`, "", block(language, instantiated(file)), ""])
].join("\n")

export const writeFormats = (): void => {
    mkdirSync(path.dirname(FORMATS), {recursive: true})
    writeFileSync(FORMATS, renderFormats())
}
