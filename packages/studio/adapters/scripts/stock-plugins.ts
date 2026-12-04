import {existsSync, readdirSync, readFileSync} from "node:fs"
import * as path from "node:path"
import {tryCatch} from "@opendaw/lib-std"
import {PluginSchemas} from "../src/plugins/PluginSchemas"

export const STOCK_DEVICES = path.resolve(__dirname, "../../../../crates/stock-devices")
export const STOCK_PLUGINS_FILE = path.resolve(__dirname, "../src/plugins/StockPlugins.ts")

const KINDS = ["instrument", "audio-effect", "midi-effect"]

// a schema.json names pointer types, the catalogue holds their numbers (Pointers)
export const pointerNumbers = (file: string, value: unknown): unknown => {
    const result = tryCatch(() => PluginSchemas.pointerNumbers(value))
    if (result.status === "failure") {throw new Error(`${file}: ${result.error instanceof Error ? result.error.message : String(result.error)}`)}
    return result.value
}

export type Schemas = { readonly schema: unknown, readonly boxes: ReadonlyArray<unknown> }

// the plugin's schema.json next to its plugin.json, a list of its box types: the device box the manifest names and the
// plugin's other boxes. The catalogue carries a copy (plans/opendaw-plugins.md, section 4)
export const schemasOf = (file: string, boxType: string): Schemas | undefined => {
    const schemaFile = path.join(path.dirname(file), "schema.json")
    if (!existsSync(schemaFile)) {return undefined}
    const list = pointerNumbers(schemaFile, JSON.parse(readFileSync(schemaFile, "utf8")))
    if (!Array.isArray(list) || list.length === 0) {throw new Error(`${schemaFile}: must be a list of box schemas`)}
    const names = list.map(schema => Reflect.get(Reflect.get(Object(schema), "class") ?? {}, "name"))
    names.forEach((name, index) => {
        if (typeof name !== "string") {throw new Error(`${schemaFile}: box ${index} has no class name`)}
        if (names.indexOf(name) !== index) {throw new Error(`${schemaFile}: declares '${name}' twice`)}
    })
    const device = names.indexOf(boxType)
    if (device === -1) {throw new Error(`${schemaFile}: declares no '${boxType}', the manifest's box type`)}
    return {schema: list[device], boxes: list.filter((_, index) => index !== device)}
}

// no two plugins share an id, a key, a box type or a module
export const checkUnique = (manifests: ReadonlyArray<{ file: string, manifest: Record<string, unknown> }>): void => {
    for (const field of ["id", "key", "boxType", "module"]) {
        const seen = new Set<unknown>()
        for (const {file, manifest} of manifests) {
            if (seen.has(manifest[field])) {throw new Error(`${file}: duplicate ${field} '${String(manifest[field])}'`)}
            seen.add(manifest[field])
        }
    }
}

// a plugin with a schema names its build: major.minor.patch
export const checkVersion = (file: string, version: unknown): void => {
    if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) {
        throw new Error(`${file}: a plugin with a schema needs a version major.minor.patch, not '${String(version)}'`)
    }
}

// a manifest's kind and its worker modules
export const checkManifest = (file: string, manifest: {
    kind?: unknown, workers?: unknown, editorWorkers?: unknown, editor?: unknown, script?: unknown, migrate?: unknown,
    shortcuts?: unknown, import?: unknown, accepts?: unknown, createBoxes?: unknown
}): void => {
    const shortcuts: unknown = manifest.shortcuts ?? {}
    const isShortcut = (value: unknown): boolean => {
        const record = Object(value)
        return typeof record.code === "string" && typeof record.description === "string"
            && ["ctrl", "shift", "alt"].every(key => record[key] === undefined || typeof record[key] === "boolean")
    }
    if (typeof shortcuts !== "object" || shortcuts === null || Array.isArray(shortcuts) || !Object.values(shortcuts).every(isShortcut)) {
        throw new Error(`${file}: shortcuts must map ids to {code, description, ctrl?, shift?, alt?}`)
    }
    if (typeof manifest.kind !== "string" || !KINDS.includes(manifest.kind)) {throw new Error(`${file}: unknown kind '${String(manifest.kind)}'`)}
    if (manifest.editor !== undefined && (typeof manifest.editor !== "string" || !manifest.editor.endsWith(".js"))) {
        throw new Error(`${file}: editor must be a .js file`)
    }
    const accepts: unknown = manifest.accepts ?? []
    if (!Array.isArray(accepts) || !accepts.every(entry => entry === "soundfont")) {throw new Error(`${file}: accepts lists soundfont only`)}
    if (accepts.length > 0 && manifest.import === undefined) {throw new Error(`${file}: what it accepts needs an import module`)}
    const createBoxes: unknown = manifest.createBoxes ?? []
    if (!Array.isArray(createBoxes) || !createBoxes.every(entry => typeof Object(entry).box === "string" && typeof Object(entry).into === "string")) {
        throw new Error(`${file}: createBoxes lists {box, into, values?}`)
    }
    for (const entry of ["script", "migrate", "import"] as const) {
        const value = manifest[entry]
        if (value !== undefined && (typeof value !== "string" || !value.endsWith(".js"))) {
            throw new Error(`${file}: ${entry} must be a .js file`)
        }
    }
    for (const entry of ["workers", "editorWorkers"] as const) {
        const value: unknown = manifest[entry] ?? []
        if (!Array.isArray(value) || !value.every(worker => typeof worker === "string" && worker.endsWith(".wasm"))) {
            throw new Error(`${file}: ${entry} must be a list of .wasm files`)
        }
    }
}

// the generated catalogue source of every stock plugin manifest, sorted by id
export const renderStockPlugins = (): string => {
    const manifests = readdirSync(STOCK_DEVICES)
        .map(crate => path.join(STOCK_DEVICES, crate, "plugin.json"))
        .filter(file => existsSync(file))
        .map(file => {
            const manifest = JSON.parse(readFileSync(file, "utf8"))
            const schemas = schemasOf(file, manifest.boxType)
            if (schemas === undefined) {return {file, manifest}}
            checkVersion(file, manifest.version)
            const {schema, boxes} = schemas
            return {file, manifest: {...manifest, schema, ...(boxes.length > 0 ? {boxes} : {})}}
        })
        .sort((a, b) => a.manifest.id.localeCompare(b.manifest.id))
    checkUnique(manifests)
    manifests.forEach(({file, manifest}) => checkManifest(file, manifest))
    return [
        "// @generated by scripts/generate-stock-plugins.ts from crates/stock-devices/*/plugin.json, do not edit.",
        "// Regenerate via: npm run generate-stock-plugins -w @opendaw/studio-adapters",
        "import {PluginManifest} from \"./PluginManifest\"",
        "",
        "export const StockPlugins: ReadonlyArray<PluginManifest> = [",
        manifests.map(({manifest}) => `    ${JSON.stringify(manifest)}`).join(",\n"),
        "]",
        ""
    ].join("\n")
}
