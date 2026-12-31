import * as z from "zod"
import {UpdateNotes} from "@/service/UpdateNotes"

// The odPlugs members share on the openDAW Community (the community's /api/studio/odplugs/index.json): each plugin's
// newest version by its content address (UUID.sha256 of the .odplug), `id` the plugin.json id it installs under
export type OdplugIndexEntry = UpdateNotes & {
    readonly uuid: string
    readonly id: string
    readonly name: string
    readonly version: string
    readonly kind: string
    // the member who shared it
    readonly vendor: string
    readonly size: number
    // its page on the community
    readonly url: string
    readonly description: string
    readonly license: string
    // the ids of the older versions this one replaced
    readonly supersedes: ReadonlyArray<string>
    // what the author says changed
    readonly changes: string
}

export type OdplugIndex = {
    readonly version: 1
    readonly updatedAt?: string
    readonly plugins: ReadonlyArray<OdplugIndexEntry>
}

export namespace OdplugIndex {
    export const Empty: OdplugIndex = {version: 1, plugins: []}

    const Entry = z.object({
        uuid: z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i),
        id: z.string().min(1),
        name: z.string(),
        version: z.string(),
        kind: z.string(),
        vendor: z.string().default(""),
        size: z.number(),
        url: z.string().default(""),
        description: z.string().default(""),
        license: z.string().default(""),
        supersedes: z.array(z.string()).default([]),
        changes: z.string().default(""),
        ...UpdateNotes.Fields
    })

    export const schema: z.ZodType<OdplugIndex> = z.object({
        version: z.literal(1),
        updatedAt: z.string().optional(),
        plugins: z.array(Entry)
    })
}
