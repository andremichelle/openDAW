import {tryCatch, UUID} from "@opendaw/lib-std"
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

    // of one project, the newest first
    export const list = async (project: UUID.Bytes): Promise<ReadonlyArray<Copy>> => {
        if (!await Workers.Opfs.exists(Folder)) {return []}
        const entries = await Workers.Opfs.list(Folder)
        const copies = await Promise.all(entries.filter(({kind}) => kind === "directory").map(({name}) => metaOf(name)))
        const uuid = UUID.toString(project)
        return copies.flat().filter(copy => copy.project === uuid).toSorted((a, b) => b.created - a.created)
    }

    export const read = (id: string): Promise<ArrayBuffer> =>
        Workers.Opfs.read(`${folderOf(id)}/project.od`).then(bytes => bytes.slice().buffer)

    export const remove = (id: string): Promise<void> => Workers.Opfs.delete(folderOf(id))

    export const removeOf = async (project: UUID.Bytes): Promise<void> => {
        for (const {id} of await list(project)) {await remove(id)}
    }
}
