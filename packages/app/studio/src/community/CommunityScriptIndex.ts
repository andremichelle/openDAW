import * as z from "zod"

// The scripts members published on the openDAW Community, for a connected studio (founder, 2026-12-10):
// GET <apiBase>/api/publish/scripts/index.json with the connection's token, newest first
export namespace CommunityScriptIndex {
    export const Kinds = ["project", "apparat", "werkstatt", "spielwerk"] as const

    export type Kind = typeof Kinds[number]

    const entrySchema = z.object({
        id: z.number(),
        kind: z.enum(Kinds),
        name: z.string(),
        description: z.string(),
        author: z.object({handle: z.string(), displayName: z.string()}),
        // its page and its author's profile on the community
        page: z.string(),
        profile: z.string(),
        // the device's panel (WebP), or null
        snapshot: z.string().nullable(),
        code: z.string(),
        likeCount: z.number(),
        published: z.number(),
        modified: z.number()
    })

    export type Entry = z.infer<typeof entrySchema>

    const schema = z.object({version: z.literal(1), scripts: z.array(z.unknown())})

    // the entries this studio can show: one it cannot read (a newer kind) is left out
    export const parse = (json: unknown): ReadonlyArray<Entry> =>
        schema.parse(json).scripts.flatMap(value => {
            const entry = entrySchema.safeParse(value)
            return entry.success ? [entry.data] : []
        })
}
