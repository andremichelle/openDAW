import * as z from "zod"

// The templates members shared on the openDAW Community (its plans/23-project-templates.md): GET
// <apiBase>/api/publish/templates/index.json with the connection's token. Every template is CC0.
export namespace CommunityTemplateIndex {
    const entrySchema = z.object({
        uuid: z.string(),
        name: z.string(),
        description: z.string(),
        tags: z.array(z.string()),
        // the template's licence, its own sounds included (founder, 2026-12-11: the member chooses)
        licence: z.enum(["cc0", "community"]),
        author: z.object({handle: z.string(), displayName: z.string()}),
        page: z.string(),
        file: z.string(),
        size: z.number(),
        created: z.number(),
        modified: z.number(),
        samples: z.array(z.string()),
        soundfonts: z.array(z.string())
    })

    export type Entry = z.infer<typeof entrySchema>

    const schema = z.object({version: z.literal(1), templates: z.array(z.unknown())})

    // the entries this studio can read; one it cannot is left out
    export const parse = (json: unknown): ReadonlyArray<Entry> =>
        schema.parse(json).templates.flatMap(value => {
            const entry = entrySchema.safeParse(value)
            return entry.success ? [entry.data] : []
        })
}
