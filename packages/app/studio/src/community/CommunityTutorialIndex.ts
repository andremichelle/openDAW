import * as z from "zod"
import {Arrays, isDefined} from "@opendaw/lib-std"

export namespace CommunityTutorialIndex {
    const entrySchema = z.object({
        uuid: z.uuid(),
        name: z.string(),
        description: z.string(),
        author: z.object({handle: z.string(), displayName: z.string()}),
        parts: z.int().positive(),
        minutes: z.int().positive(),
        page: z.url({protocol: /^https?$/}),
        file: z.string(),
        preview: z.string(),
        modified: z.number()
    })

    export type Entry = Readonly<z.infer<typeof entrySchema>>

    const schema = z.object({version: z.literal(1), tutorials: z.array(z.unknown())})

    // an entry this studio cannot read is left out
    export const parse = (json: unknown): ReadonlyArray<Entry> => schema.parse(json).tutorials.flatMap(value => {
        const {data} = entrySchema.safeParse(value)
        return isDefined(data) ? [data] : Arrays.empty()
    })
}
