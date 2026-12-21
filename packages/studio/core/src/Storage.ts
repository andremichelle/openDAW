import {Errors, UUID} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {Workers} from "./Workers"
import {StructureFile} from "./StructureFile"
import {OpfsQuota} from "./OpfsQuota"
import {TrashList} from "./TrashList"

export abstract class Storage<ITEM extends { uuid: UUID.String } & META, META, NEW, PARTS> {
    readonly structure: StructureFile

    protected constructor(readonly folder: string) {this.structure = new StructureFile(folder)}

    abstract save(item: NEW, cached?: boolean): Promise<void>
    abstract load(uuid: UUID.Bytes): Promise<PARTS>

    async updateMeta(uuid: UUID.Bytes, meta: META): Promise<void> {
        const path = `${this.folder}/${UUID.toString(uuid)}/meta.json`
        const bytes = new TextEncoder().encode(JSON.stringify(meta))
        return OpfsQuota.retry(path, () => Workers.Opfs.write(path, bytes), async () => {})
    }

    protected async saveEntry(uuid: UUID.Bytes, files: ReadonlyArray<Storage.EntryFile>, meta: META,
                              cached: boolean): Promise<void> {
        const path = `${this.folder}/${UUID.toString(uuid)}`
        const metaBytes = new TextEncoder().encode(JSON.stringify(meta))
        const handedOver = files.filter((file): file is Storage.HandedOverFile => file.type === "hand-over")
        await Promise.all(handedOver.map(({name, buffer}) => Workers.Opfs.hold(`${path}/${name}`, buffer)))
        let began = false
        const saved = await Promises.tryCatch(OpfsQuota.retry(path, async () => {
            began = !await Workers.Opfs.exists(path)
            for (const file of files) {
                const filePath = `${path}/${file.name}`
                await (file.type === "copy" ? Workers.Opfs.write(filePath, file.bytes) : Workers.Opfs.writeHeld(filePath))
            }
            await Workers.Opfs.write(`${path}/meta.json`, metaBytes)
        }, async () => {if (began) {await Workers.Opfs.delete(path)}}, {cached, serial: true}))
        await Promise.all(handedOver.map(({name}) => Workers.Opfs.release(`${path}/${name}`)))
        if (saved.status === "rejected") {throw saved.error}
    }

    async deleteItem(uuid: UUID.Bytes): Promise<void> {
        const path = `${this.folder}/${UUID.toString(uuid)}`
        console.debug(`deleteItem '${path}'`)
        return TrashList.deleteRecorded(Workers.Opfs, `${this.folder}/trash.json`, UUID.toString(uuid), path)
    }

    async loadTrashedIds(): Promise<Array<UUID.String>> {return TrashList.read(Workers.Opfs, `${this.folder}/trash.json`)}

    async saveTrashedIds(ids: ReadonlyArray<UUID.String>): Promise<void> {
        return TrashList.write(Workers.Opfs, `${this.folder}/trash.json`, ids)
    }

    async list(): Promise<ReadonlyArray<ITEM>> {
        return Workers.Opfs.list(this.folder)
            .then(async files => {
                const results = await Promise.all(files.filter(file => file.kind === "directory")
                    .map(async ({name}) => {
                        try {
                            const array = await Workers.Opfs.read(`${this.folder}/${name}/meta.json`)
                            return {uuid: name as UUID.String, ...JSON.parse(new TextDecoder().decode(array))}
                        } catch (e) {
                            if (Errors.isTimeout(e)) {throw e}
                            console.warn(`Skipping corrupted entry: ${this.folder}/${name}`, e)
                            return null
                        }
                    }))
                return results.filter((item): item is ITEM => item !== null)
            }, () => [])
    }
}

export namespace Storage {
    // the storage worker writes a copy, the caller keeps its bytes
    export type CopiedFile = { readonly type: "copy", readonly name: string, readonly bytes: Uint8Array }
    // the buffer is handed to the storage worker (transferred, empty afterwards), a retry after a full disk sends nothing again
    export type HandedOverFile = { readonly type: "hand-over", readonly name: string, readonly buffer: ArrayBuffer }
    export type EntryFile = CopiedFile | HandedOverFile
}
