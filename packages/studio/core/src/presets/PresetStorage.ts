import {ByteArrayInput, Class, DefaultObservableValue, ObservableValue, Option, tryCatch, UUID} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {Box, BoxGraph} from "@opendaw/lib-box"
import {AudioFileBox, BoxIO, SoundfontFileBox} from "@opendaw/studio-boxes"
import {PluginResolver, PresetHeader} from "@opendaw/studio-adapters"
import {Workers} from "../Workers"
import {OpfsQuota} from "../OpfsQuota"
import {TrashList} from "../TrashList"
import {PresetMeta} from "./PresetMeta"
import {PresetInspector} from "./PresetInspector"

const FOLDER = "presets/user"
const INDEX_PATH = `${FOLDER}/index.json`
const TRASH_PATH = `${FOLDER}/trash.json`
const ENC = new TextEncoder()
const DEC = new TextDecoder()

const fileFor = (uuid: UUID.Bytes): string => `${FOLDER}/${UUID.toString(uuid)}.odp`

const parseIndex = (bytes: Uint8Array): Option<ReadonlyArray<PresetMeta>> => {
    const result = tryCatch(() => JSON.parse(DEC.decode(bytes)))
    if (result.status === "failure") {return Option.None}
    const value = result.value
    return Array.isArray(value) ? Option.wrap(value as ReadonlyArray<PresetMeta>) : Option.None
}

const HEADER_SIZE = 8

export namespace PresetStorage {
    const cache = new DefaultObservableValue<ReadonlyArray<PresetMeta>>([])

    let loaded = false

    const writeAndCache = async (entries: ReadonlyArray<PresetMeta>): Promise<void> => {
        await Workers.Opfs.write(INDEX_PATH, ENC.encode(JSON.stringify(entries)))
        cache.setValue(entries)
    }

    export const observable = (): ObservableValue<ReadonlyArray<PresetMeta>> => cache

    export const readIndex = async (): Promise<ReadonlyArray<PresetMeta>> => {
        if (loaded) {return cache.getValue()}
        const read = await Promises.tryCatch(Workers.Opfs.read(INDEX_PATH))
        if (read.status === "rejected") {
            const rebuilt = await rebuildIndex()
            loaded = true
            return rebuilt
        }
        const parsed = parseIndex(read.value)
        if (parsed.isEmpty()) {
            const rebuilt = await rebuildIndex()
            loaded = true
            return rebuilt
        }
        const entries = parsed.unwrap()
        cache.setValue(entries)
        loaded = true
        return entries
    }

    export const save = async (meta: PresetMeta, data: ArrayBufferLike): Promise<void> => {
        const path = fileFor(UUID.parse(meta.uuid))
        const bytes = new Uint8Array(data)
        let began = false
        await OpfsQuota.retry(path, async () => {
            began = !await Workers.Opfs.exists(path)
            await Workers.Opfs.write(path, bytes)
            const current = await readIndex()
            const next = current.filter(entry => entry.uuid !== meta.uuid)
            next.push({...meta, modified: Date.now()})
            await writeAndCache(next)
        }, async () => {if (began) {await Workers.Opfs.delete(path)}})
        const trashed = await loadTrashedIds()
        if (trashed.includes(meta.uuid)) {
            await saveTrashedIds(trashed.filter(id => id !== meta.uuid))
        }
    }

    export const load = async (uuid: UUID.Bytes): Promise<ArrayBuffer> => {
        const bytes = await Workers.Opfs.read(fileFor(uuid))
        return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer
    }

    export const updateMeta = async (uuid: UUID.Bytes,
                                     update: {name: string, description: string, tags?: ReadonlyArray<string>}): Promise<void> => {
        const uuidStr = UUID.toString(uuid)
        const current = await readIndex()
        const next = current.map(entry =>
            entry.uuid === uuidStr ? {...entry, ...update, modified: Date.now()} as PresetMeta : entry)
        await writeAndCache(next)
    }

    export const remove = async (uuid: UUID.Bytes): Promise<void> => {
        const uuidStr = UUID.toString(uuid)
        const deleted = await Promises.tryCatch(TrashList.deleteRecorded(Workers.Opfs, TRASH_PATH, uuidStr, fileFor(uuid)))
        if (deleted.status === "rejected") {await Promises.tryCatch(Workers.Opfs.delete(fileFor(uuid)))}
        if (!await Workers.Opfs.exists(fileFor(uuid))) {
            const current = await readIndex()
            await writeAndCache(current.filter(entry => entry.uuid !== uuidStr))
        }
        if (deleted.status === "rejected") {throw deleted.error}
    }

    export const loadTrashedIds = async (): Promise<Array<UUID.String>> => {
        return TrashList.read(Workers.Opfs, TRASH_PATH)
    }

    export const saveTrashedIds = async (ids: ReadonlyArray<UUID.String>): Promise<void> => {
        await Workers.Opfs.write(TRASH_PATH, ENC.encode(JSON.stringify(ids)))
    }

    export const listUsedAssets = async (
        type: Class<AudioFileBox | SoundfontFileBox>
    ): Promise<Map<UUID.String, Array<string>>> => {
        const result = new Map<UUID.String, Array<string>>()
        const entries = await readIndex()
        for (const entry of entries) {
            const read = await Promises.tryCatch(Workers.Opfs.read(fileFor(UUID.parse(entry.uuid))))
            if (read.status === "rejected") {continue}
            const bytes = read.value
            if (bytes.byteLength < HEADER_SIZE) {continue}
            const headerBuffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + HEADER_SIZE)
            const header = new ByteArrayInput(headerBuffer)
            if (header.readInt() !== PresetHeader.MAGIC_HEADER_OPEN) {continue}
            if (header.readInt() !== PresetHeader.FORMAT_VERSION) {continue}
            const graphBytes = bytes.buffer.slice(bytes.byteOffset + HEADER_SIZE, bytes.byteOffset + bytes.byteLength)
            const graph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
            const decoded = tryCatch(() => {
                PluginResolver.resolveOffline(graphBytes)
                graph.fromArrayBuffer(graphBytes, false)
            })
            if (decoded.status === "failure") {continue}
            for (const box of graph.boxes() as Iterable<Box>) {
                if (!(box instanceof type)) {continue}
                const key = UUID.toString(box.address.uuid)
                const list = result.get(key) ?? []
                if (!list.includes(entry.name)) {list.push(entry.name)}
                result.set(key, list)
            }
        }
        return result
    }

    export const rebuildIndex = async (): Promise<ReadonlyArray<PresetMeta>> => {
        console.warn("PresetStorage.rebuildIndex: index missing or unreadable — rebuilding. This should never happen.")
        const entries = await Workers.Opfs.list(FOLDER)
        const recovered: Array<PresetMeta> = []
        for (const entry of entries) {
            if (entry.kind !== "file" || !entry.name.endsWith(".odp")) {continue}
            const uuidStr = entry.name.slice(0, -".odp".length) as UUID.String
            const path = `${FOLDER}/${entry.name}`
            const read = await Promises.tryCatch(Workers.Opfs.read(path))
            if (read.status === "rejected") {
                console.warn(`PresetStorage.rebuildIndex: cannot read ${path}`, read.error)
                continue
            }
            const inspected = PresetInspector.inspect(read.value)
            if (inspected.isEmpty()) {
                console.warn(`PresetStorage.rebuildIndex: ${path} is not a recognised preset; skipping`)
                continue
            }
            const inspection = inspected.unwrap()
            recovered.push(PresetInspector.toMeta(inspection, {
                uuid: uuidStr,
                name: inspection.name,
                description: "",
                created: 0,
                modified: 0
            }))
        }
        await writeAndCache(recovered)
        return recovered
    }
}
