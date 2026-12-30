import {Class, tryCatch, UUID} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {AudioFileBox, SoundfontFileBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton} from "@opendaw/studio-adapters"
import * as z from "zod"
import {Workers} from "../Workers"
import {OpfsQuota} from "../OpfsQuota"

// A project as it was before an update of a plugin in it, kept on this device until the user deletes it or the project
export namespace ProjectCopies {
    export const Folder = "projects/before-update"

    // project: the uuid it had, label: what was updated, created: milliseconds
    export type Meta = { readonly name: string, readonly project: string, readonly label: string, readonly created: number }
    export type Copy = Meta & { readonly id: string }

    const Schema: z.ZodType<Meta> = z.object({name: z.string(), project: z.string(), label: z.string(), created: z.number()})

    const folderOf = (id: string): string => `${Folder}/${id}`

    export const write = async (meta: Meta, project: ArrayBufferLike): Promise<Copy> => {
        const id = UUID.toString(UUID.generate())
        await OpfsQuota.retry(folderOf(id), async () => {
            await Workers.Opfs.write(`${folderOf(id)}/project.od`, new Uint8Array(project.slice(0)))
            await Workers.Opfs.write(`${folderOf(id)}/meta.json`, new TextEncoder().encode(JSON.stringify(meta)))
        }, () => remove(id))
        return {...meta, id}
    }

    const metaOf = async (id: string): Promise<ReadonlyArray<Copy>> => {
        const path = `${folderOf(id)}/meta.json`
        if (!await Workers.Opfs.exists(path)) {return []}
        const bytes = await Workers.Opfs.read(path)
        const parsed = tryCatch(() => Schema.parse(JSON.parse(new TextDecoder().decode(bytes))))
        return parsed.status === "success" ? [{...parsed.value, id}] : []
    }

    const all = async (): Promise<ReadonlyArray<Copy>> => {
        if (!await Workers.Opfs.exists(Folder)) {return []}
        const entries = await Workers.Opfs.list(Folder)
        const copies = await Promise.all(entries.filter(({kind}) => kind === "directory").map(({name}) => metaOf(name)))
        return copies.flat()
    }

    // of one project, the newest first
    export const list = async (project: UUID.Bytes): Promise<ReadonlyArray<Copy>> => {
        const uuid = UUID.toString(project)
        return (await all()).filter(copy => copy.project === uuid).toSorted((a, b) => b.created - a.created)
    }

    // the assets Go Back needs, with the names of the copies that use them
    export const listUsedAssets = async (type: Class<AudioFileBox | SoundfontFileBox>): Promise<Map<UUID.String, Array<string>>> => {
        const result = new Map<UUID.String, Array<string>>()
        for (const {id, name} of await all()) {
            const project = await Promises.tryCatch(read(id).then(bytes => ProjectSkeleton.decode(bytes).boxGraph))
            if (project.status === "rejected") {
                console.warn(`listUsedAssets: failed to decode '${name}' (before update)`, project.error)
                continue
            }
            project.value.boxes().filter(box => box instanceof type).forEach(({address}) => {
                const key = UUID.toString(address.uuid)
                const label = `${name} (before update)`
                const users = result.get(key) ?? []
                if (!users.includes(label)) {result.set(key, [...users, label])}
            })
        }
        return result
    }

    export const read = (id: string): Promise<ArrayBuffer> =>
        Workers.Opfs.read(`${folderOf(id)}/project.od`).then(bytes => bytes.slice().buffer)

    export const remove = (id: string): Promise<void> => Workers.Opfs.delete(folderOf(id))

    export const removeOf = async (project: UUID.Bytes): Promise<void> => {
        for (const {id} of await list(project)) {await remove(id)}
    }
}
