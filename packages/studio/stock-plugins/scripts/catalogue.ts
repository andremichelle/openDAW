import {existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync} from "node:fs"
import * as path from "node:path"
import {fileURLToPath} from "node:url"
import {isAbsent, isDefined, isNull, isRecord, Optional, panic} from "../../../lib/std/src/lang"
import {Pointers} from "../../enums/src/Pointers"

const root = path.dirname(fileURLToPath(import.meta.url))

// reads and checks the manifests of crates/stock-devices, writes dist/plugins/catalogue.json
export namespace Catalogue {
    export const STOCK_DEVICES = path.resolve(root, "../../../../crates/stock-devices")
    export const CRATES = path.resolve(STOCK_DEVICES, "..")
    export const PLUGINS = path.resolve(root, "../dist/plugins")
    export const PACKAGES = path.resolve(root, "../dist/odplug")
    export const CATALOGUE_FILE = path.join(PLUGINS, "catalogue.json")

    const KINDS = ["instrument", "audio-effect", "midi-effect"]

    export type Manifest = Record<string, unknown>
    export type Entry = {
        readonly folder: string
        readonly file: string
        readonly manifest: Manifest
        readonly schemas: Optional<ReadonlyArray<unknown>>
    }

    export const manifestOf = (folder: string): Manifest => {
        const file = path.join(folder, "plugin.json")
        const manifest: unknown = JSON.parse(readFileSync(file, "utf8"))
        return isRecord(manifest) && !Array.isArray(manifest) ? manifest : panic(`${file}: must be an object`)
    }

    const readSchemas = (schemaFile: string): Optional<ReadonlyArray<unknown>> => {
        if (!existsSync(schemaFile)) {return undefined}
        const list: unknown = JSON.parse(readFileSync(schemaFile, "utf8"))
        if (!Array.isArray(list) || list.length === 0) {return panic(`${schemaFile}: must be a list of box schemas`)}
        return list
    }

    // every folder of stockDevices with a plugin.json: its manifest and its schema.json if it has one
    export const entries = (stockDevices: string = STOCK_DEVICES): ReadonlyArray<Entry> => readdirSync(stockDevices)
        .map(name => path.join(stockDevices, name))
        .filter(folder => existsSync(path.join(folder, "plugin.json")))
        .map(folder => ({
            folder, file: path.join(folder, "plugin.json"), manifest: manifestOf(folder),
            schemas: readSchemas(path.join(folder, "schema.json"))
        }))

    export const textOf = ({file, manifest}: Entry, key: string): string => {
        const value = manifest[key]
        return typeof value === "string" ? value : panic(`${file}: ${key} must be a string`)
    }

    // the engine's workers and the editor's workers, both standalone modules
    export const workersOf = (manifest: Manifest): ReadonlyArray<string> => [manifest.workers, manifest.editorWorkers]
        .flatMap((list: unknown) => Array.isArray(list) ? list.map(String) : [])

    // no stale file of an earlier build ships
    export const clean = (): void => [PLUGINS, PACKAGES].forEach(folder => rmSync(folder, {recursive: true, force: true}))

    // every pointer type a schema.json names is one of the studio's (Pointers)
    export const checkPointers = (file: string, value: unknown, key: string = ""): void => {
        const known = (name: unknown): boolean => typeof name === "string" && typeof Reflect.get(Pointers, name) === "number"
        if (key === "pointerType" && !known(value)) {return panic(`${file}: unknown pointer type '${String(value)}'`)}
        if (key === "accepts" && Array.isArray(value)) {
            value.forEach(name => {if (!known(name)) {return panic(`${file}: unknown pointer type '${String(name)}'`)}})
            return
        }
        if (Array.isArray(value)) {return value.forEach(element => checkPointers(file, element))}
        if (typeof value === "object" && !isNull(value)) {Object.entries(value).forEach(([entryKey, entry]) => checkPointers(file, entry, entryKey))}
    }

    // the plugin's schema.json next to its plugin.json: the device box the manifest names and the plugin's other boxes
    export const schemasOf = (file: string, boxType: unknown): Optional<{ schema: unknown, boxes: ReadonlyArray<unknown> }> => {
        const schemaFile = path.join(path.dirname(file), "schema.json")
        const list = readSchemas(schemaFile)
        return isAbsent(list) ? undefined : splitSchemas(schemaFile, list, boxType)
    }

    const splitSchemas = (schemaFile: string, list: ReadonlyArray<unknown>,
                          boxType: unknown): { schema: unknown, boxes: ReadonlyArray<unknown> } => {
        checkPointers(schemaFile, list)
        const names = list.map(schema => Reflect.get(Reflect.get(Object(schema), "class") ?? {}, "name"))
        names.forEach((name, index) => {
            if (typeof name !== "string") {return panic(`${schemaFile}: box ${index} has no class name`)}
            if (names.indexOf(name) !== index) {return panic(`${schemaFile}: declares '${name}' twice`)}
        })
        const device = names.indexOf(boxType)
        if (device === -1) {return panic(`${schemaFile}: declares no '${String(boxType)}', the manifest's box type`)}
        return {schema: list[device], boxes: list.filter((_, index) => index !== device)}
    }

    export const checkUnique = (entries: ReadonlyArray<{ file: string, manifest: Manifest }>): void => {
        for (const field of ["id", "key", "boxType", "module"]) {
            const seen = new Set<unknown>()
            for (const {file, manifest} of entries) {
                if (seen.has(manifest[field])) {return panic(`${file}: duplicate ${field} '${String(manifest[field])}'`)}
                seen.add(manifest[field])
            }
        }
    }

    export const checkVersion = (file: string, version: unknown): void => {
        if (typeof version !== "string" || !/^\d+\.\d+\.\d+$/.test(version)) {
            panic(`${file}: a plugin with a schema needs a version major.minor.patch, not '${String(version)}'`)
        }
    }

    export const checkManifest = (file: string, manifest: Manifest): void => {
        const shortcuts: unknown = manifest.shortcuts ?? {}
        const isShortcut = (value: unknown): boolean => {
            const record = Object(value)
            return typeof record.code === "string" && typeof record.description === "string"
                && ["ctrl", "shift", "alt"].every(key => isAbsent(record[key]) || typeof record[key] === "boolean")
        }
        if (typeof shortcuts !== "object" || isNull(shortcuts) || Array.isArray(shortcuts) || !Object.values(shortcuts).every(isShortcut)) {
            panic(`${file}: shortcuts must map ids to {code, description, ctrl?, shift?, alt?}`)
        }
        if (typeof manifest.kind !== "string" || !KINDS.includes(manifest.kind)) {return panic(`${file}: unknown kind '${String(manifest.kind)}'`)}
        const tags: unknown = isRecord(manifest.schema) ? manifest.schema.tags : undefined
        const deviceType: unknown = isRecord(tags) ? tags["device-type"] : undefined
        if (isDefined(manifest.schema) && deviceType !== manifest.kind) {
            panic(`${file}: the schema's device-type '${String(deviceType)}' is not the kind '${manifest.kind}'`)
        }
        if (isDefined(manifest.editor) && (typeof manifest.editor !== "string" || !manifest.editor.endsWith(".js"))) {
            panic(`${file}: editor must be a .js file`)
        }
        const accepts: unknown = manifest.accepts ?? []
        if (!Array.isArray(accepts) || !accepts.every(entry => entry === "soundfont")) {return panic(`${file}: accepts lists soundfont only`)}
        if (accepts.length > 0 && isAbsent(manifest.import)) {return panic(`${file}: what it accepts needs an import module`)}
        const createBoxes: unknown = manifest.createBoxes ?? []
        if (!Array.isArray(createBoxes) || !createBoxes.every(entry => typeof Object(entry).box === "string" && typeof Object(entry).into === "string")) {
            panic(`${file}: createBoxes lists {box, into, values?}`)
        }
        for (const entry of ["script", "migrate", "import"]) {
            const value = manifest[entry]
            if (isDefined(value) && (typeof value !== "string" || !value.endsWith(".js"))) {
                panic(`${file}: ${entry} must be a .js file`)
            }
        }
        for (const entry of ["workers", "editorWorkers"]) {
            const value: unknown = manifest[entry] ?? []
            if (!Array.isArray(value) || !value.every(worker => typeof worker === "string" && worker.endsWith(".wasm"))) {
                panic(`${file}: ${entry} must be a list of .wasm files`)
            }
        }
    }

    // every manifest of crates/stock-devices with the copies of its schemas, pointer types by name, sorted by id
    export const readCatalogue = (): ReadonlyArray<Manifest> => {
        const checked = entries()
            .map(({file, manifest, schemas}) => {
                if (isAbsent(schemas)) {return {file, manifest}}
                const {schema, boxes} = splitSchemas(path.join(path.dirname(file), "schema.json"), schemas, manifest.boxType)
                checkVersion(file, manifest.version)
                return {file, manifest: {...manifest, schema, ...(boxes.length > 0 ? {boxes} : {})}}
            })
            .sort((left, right) => String(left.manifest.id).localeCompare(String(right.manifest.id)))
        checkUnique(checked)
        checked.forEach(({file, manifest}) => checkManifest(file, manifest))
        return checked.map(({manifest}) => manifest)
    }

    // dist/plugins/catalogue.json, served with the plugin files it describes
    export const writeCatalogue = (): ReadonlyArray<string> => {
        mkdirSync(path.dirname(CATALOGUE_FILE), {recursive: true})
        writeFileSync(CATALOGUE_FILE, JSON.stringify(readCatalogue()))
        return [CATALOGUE_FILE]
    }
}
