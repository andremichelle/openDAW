import * as z from "zod"
import {Func, isDefined} from "@opendaw/lib-std"
import {UpdateNotes} from "@/service/UpdateNotes"

// The folder tree published to assets.opendaw.studio/wclaps/index.json, same contract as SoundfontIndex
export type WclapIndexPlugin = {
    readonly clapId: string
    readonly name: string
    readonly vendor: string
    // the plugin's own descriptor text (empty in an index written before it was listed)
    readonly description: string
    readonly features: ReadonlyArray<string>
}

export type WclapIndexEntry = UpdateNotes & {
    readonly uuid: string
    readonly name: string
    readonly size: number
    readonly url: string
    readonly credits: string
    // what the bundle is and does, a few sentences (empty when the catalogue has none yet)
    readonly description: string
    readonly license: string
    readonly plugins: ReadonlyArray<WclapIndexPlugin>
    // the ids of the older builds this one replaced
    readonly supersedes: ReadonlyArray<string>
    // what the author says changed
    readonly changes: string
    // not offered any more (an odPlug took its place), projects using it still load it
    readonly hidden: boolean
}

export type WclapIndexFolder = {
    readonly name: string
    readonly folders?: ReadonlyArray<WclapIndexFolder>
    readonly wclaps?: ReadonlyArray<WclapIndexEntry>
}

export type WclapIndex = {
    readonly version: 1
    readonly updatedAt?: string
    readonly folders: ReadonlyArray<WclapIndexFolder>
}

export namespace WclapIndex {
    export const Empty: WclapIndex = {version: 1, folders: []}

    const Plugin = z.object({
        clapId: z.string(), name: z.string(), vendor: z.string(), description: z.string().default(""),
        features: z.array(z.string())
    })

    const Entry = z.object({
        uuid: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
        name: z.string(),
        size: z.number(),
        url: z.string(),
        credits: z.string().default(""),
        description: z.string().default(""),
        license: z.string(),
        plugins: z.array(Plugin),
        supersedes: z.array(z.string()).default([]),
        changes: z.string().default(""),
        ...UpdateNotes.Fields,
        hidden: z.boolean().default(false)
    })

    export const folderSchema: z.ZodType<WclapIndexFolder> = z.lazy(() => z.object({
        name: z.string().min(1),
        folders: z.array(folderSchema).optional(),
        wclaps: z.array(Entry).optional()
    }))

    export const schema: z.ZodType<WclapIndex> = z.object({
        version: z.literal(1),
        updatedAt: z.string().optional(),
        folders: z.array(folderSchema)
    })

    export const flatten = (index: WclapIndex): ReadonlyArray<WclapIndexEntry> => {
        const entries: Array<WclapIndexEntry> = []
        const collect = (folder: WclapIndexFolder): void => {
            folder.wclaps?.forEach(entry => entries.push(entry))
            folder.folders?.forEach(collect)
        }
        index.folders.forEach(collect)
        return entries
    }

    export const map = (index: WclapIndex, change: Func<WclapIndexEntry, WclapIndexEntry>): WclapIndex => {
        const inFolder = (folder: WclapIndexFolder): WclapIndexFolder => ({
            ...folder,
            ...(isDefined(folder.folders) ? {folders: folder.folders.map(inFolder)} : {}),
            ...(isDefined(folder.wclaps) ? {wclaps: folder.wclaps.map(change)} : {})
        })
        return {...index, folders: index.folders.map(inFolder)}
    }

    // the same index with some bundles not offered any more
    export const hide = (index: WclapIndex, uuids: ReadonlySet<string>): WclapIndex =>
        map(index, entry => uuids.has(entry.uuid) ? {...entry, hidden: true} : entry)

    // what a browser offers: without the hidden bundles and the folders they leave empty
    export const listed = (index: WclapIndex): WclapIndex => {
        const strip = (folders: ReadonlyArray<WclapIndexFolder>): ReadonlyArray<WclapIndexFolder> => folders
            .map(folder => ({
                ...folder,
                folders: strip(folder.folders ?? []),
                wclaps: (folder.wclaps ?? []).filter(({hidden}) => !hidden)
            }))
            .filter(({folders, wclaps}) => folders.length > 0 || wclaps.length > 0)
        return {...index, folders: strip(index.folders)}
    }
}
