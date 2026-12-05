import {existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from "node:fs"
import * as path from "node:path"
import {fileURLToPath} from "node:url"
import {isAbsent, isDefined, isNull, Optional, panic} from "../../../lib/std/src/lang"
import {Pointers} from "../../enums/src/Pointers"

const root = path.dirname(fileURLToPath(import.meta.url))

// reads and checks the manifests of crates/stock-devices, writes dist/plugins/catalogue.json
export namespace Catalogue {
    export const STOCK_DEVICES = path.resolve(root, "../../../../crates/stock-devices")
    export const CATALOGUE_FILE = path.resolve(root, "../dist/plugins/catalogue.json")

    const KINDS = ["instrument", "audio-effect", "midi-effect"]

    type Manifest = Record<string, unknown>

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
        if (!existsSync(schemaFile)) {return undefined}
        const list: unknown = JSON.parse(readFileSync(schemaFile, "utf8"))
        if (!Array.isArray(list) || list.length === 0) {return panic(`${schemaFile}: must be a list of box schemas`)}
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
        const entries = readdirSync(STOCK_DEVICES)
            .map(crate => path.join(STOCK_DEVICES, crate, "plugin.json"))
            .filter(file => existsSync(file))
            .map(file => {
                const manifest: Manifest = JSON.parse(readFileSync(file, "utf8"))
                const schemas = schemasOf(file, manifest.boxType)
                if (isAbsent(schemas)) {return {file, manifest}}
                checkVersion(file, manifest.version)
                const {schema, boxes} = schemas
                return {file, manifest: {...manifest, schema, ...(boxes.length > 0 ? {boxes} : {})}}
            })
            .sort((left, right) => String(left.manifest.id).localeCompare(String(right.manifest.id)))
        checkUnique(entries)
        entries.forEach(({file, manifest}) => checkManifest(file, manifest))
        return entries.map(({manifest}) => manifest)
    }

    // dist/plugins/catalogue.json, served with the plugin files it describes
    export const writeCatalogue = (): ReadonlyArray<string> => {
        mkdirSync(path.dirname(CATALOGUE_FILE), {recursive: true})
        writeFileSync(CATALOGUE_FILE, JSON.stringify(readCatalogue()))
        return [CATALOGUE_FILE]
    }
}
