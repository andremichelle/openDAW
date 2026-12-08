import {mkdirSync, readFileSync, writeFileSync} from "node:fs"
import * as path from "node:path"
import {fileURLToPath} from "node:url"
import {isRecord} from "../../../lib/std/src/lang"
import {DeviceBaseSchemas, ParameterPointerRules} from "../../boxes/src/constants"
import {Pointers} from "../../enums/src/Pointers"
import {SharedModules} from "../../plugin-ui/src/SharedModules"
import {renderTypes} from "./types"

const root = path.dirname(fileURLToPath(import.meta.url))
const REPOSITORY = path.resolve(root, "../../../..")
export const PLUGIN_DOCS = path.resolve(REPOSITORY, "packages/studio/docs/plugins/index.md")

const source = (relative: string): string => readFileSync(path.resolve(REPOSITORY, relative), "utf8").trimEnd()
const block = (language: string, text: string): string => ["```" + language, text, "```"].join("\n")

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

// the guide, then the reference generated from the source: the format can never drift from the code
export const renderPluginDocs = (): string => [
    source("packages/studio/stock-plugins/docs/guide.md"),
    "",
    "# Reference (generated from the openDAW source)",
    "",
    "## The common device fields per kind",
    "",
    "Copy these into a schema.json as they are, the plugin's own fields start at key 10. `name` is the plugin's box",
    "type.",
    "",
    ...Object.entries(DeviceBaseSchemas).flatMap(([kind, schema]) =>
        [`### ${kind}`, "", block("json", JSON.stringify(named(schema), null, 2)), ""]),
    "## The pointer rules of a parameter",
    "",
    "A field with these rules is automatable and becomes a parameter:",
    "",
    block("json", JSON.stringify(named(ParameterPointerRules))),
    "",
    "## The schema format",
    "",
    "The types of a schema.json (`packages/lib/box/src/schema.ts`). In a schema.json `E` (a pointer type) is a name.",
    "",
    block("typescript", source("packages/lib/box/src/schema.ts")),
    "",
    "The constraints of numbers (`packages/lib/box/src/constraints.ts`):",
    "",
    block("typescript", source("packages/lib/box/src/constraints.ts")),
    "",
    "## The editor context",
    "",
    `The libraries the host hands an editor: ${SharedModules.map(name => `\`${name}\``).join(", ")}.`,
    "",
    block("typescript", source("packages/studio/adapters/src/plugins/PluginEditorContext.ts")),
    "",
    "The house controls (knobs, labels, menus) come from `@opendaw/plugin-ui`: `DefaultFactory.of(context)`.",
    "",
    block("tsx", source("packages/studio/plugin-ui/src/DefaultFactory.tsx")),
    "",
    "## The reference plugin: Fold",
    "",
    "### plugin.json",
    "",
    block("json", source("crates/stock-devices/device-fold/plugin.json")),
    "",
    "### schema.json",
    "",
    block("json", source("crates/stock-devices/device-fold/schema.json")),
    "",
    "### editor/FoldEditor.tsx",
    "",
    block("tsx", source("crates/stock-devices/device-fold/editor/FoldEditor.tsx")),
    "",
    "### editor/FoldEditor.sass",
    "",
    block("sass", source("crates/stock-devices/device-fold/editor/FoldEditor.sass")),
    "",
    "### types.d.ts (generated)",
    "",
    block("typescript", renderTypes(JSON.parse(source("crates/stock-devices/device-fold/plugin.json")),
        JSON.parse(source("crates/stock-devices/device-fold/schema.json"))).trimEnd()),
    ""
].join("\n")

export const writePluginDocs = (): string => {
    mkdirSync(path.dirname(PLUGIN_DOCS), {recursive: true})
    writeFileSync(PLUGIN_DOCS, renderPluginDocs())
    return PLUGIN_DOCS
}
