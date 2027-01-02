import * as z from "zod"
import {Option, UUID} from "@opendaw/lib-std"
import {CATEGORIES, PresetMeta} from "@opendaw/studio-core"
import {PresetDevices} from "@/opendaw-api/CommunityIndex"

// The presets members shared on the openDAW Community (its plans/21-presets.md, "The contract between studio and
// community"): GET <apiBase>/api/publish/presets/index.json with the connection's token
export namespace CommunityPresetIndex {
    export const Licences = {community: "openDAW Community Licence", cc0: "CC0-1.0"} as const

    const entrySchema = z.object({
        uuid: z.string(),
        name: z.string(),
        description: z.string(),
        category: z.enum(CATEGORIES),
        device: z.string().optional(),
        instrument: z.string().optional(),
        tags: z.array(z.string()),
        licence: z.enum(["community", "cc0"]),
        author: z.object({handle: z.string(), displayName: z.string()}),
        page: z.string(),
        file: z.string(),
        size: z.number(),
        created: z.number(),
        modified: z.number(),
        hasTimeline: z.boolean(),
        samples: z.array(z.string()),
        soundfonts: z.array(z.string()),
        // the bytes of the samples and soundfonts, missing while the community did not measure them
        downloadSize: z.number().int().nonnegative().optional(),
        odplugs: z.array(z.string()).default([])
    })

    export type Entry = z.infer<typeof entrySchema>

    const schema = z.object({version: z.literal(1), presets: z.array(z.unknown())})

    // the entries this studio can show: one it cannot read (a newer category, an unknown device) is left out
    export const parse = (json: unknown): ReadonlyArray<Entry> =>
        schema.parse(json).presets.flatMap(value => {
            const entry = entrySchema.safeParse(value)
            return entry.success ? [entry.data] : []
        })

    // /@handle on the community the preset's page is on; nothing for a page that is no web address
    const profileOf = (page: string, handle: string): string | undefined => {
        const url = URL.parse(page)
        if (url === null || (url.protocol !== "https:" && url.protocol !== "http:")) {return undefined}
        return `${url.origin}/@${encodeURIComponent(handle)}`
    }

    export const toPresetMeta = (entry: Entry, {isInstrument, isAudioEffect, isMidiEffect}: PresetDevices): Option<PresetMeta> => {
        const {uuid, name, description, created, modified, hasTimeline, tags, author, licence, samples, soundfonts, odplugs, page, downloadSize = 0} = entry
        if (!UUID.validateString(uuid)) {return Option.None}
        if (!samples.every(UUID.validateString) || !soundfonts.every(UUID.validateString)) {return Option.None}
        // unknown with a plugin: it is installed at Load only, never by a mere selection
        const size = odplugs.length > 0 ? 0 : downloadSize
        const common = {
            uuid, name, description, created, modified, hasTimeline, tags,
            // the member's name, linking to their profile on the community (founder, 2026-12-09)
            author: author.displayName, authorUrl: profileOf(page, author.handle), license: Licences[licence],
            download: samples.length + soundfonts.length + odplugs.length > 0
                ? {samples, soundfonts, plugins: odplugs, size} : undefined
        }
        const device = entry.device ?? ""
        switch (entry.category) {
            case "instrument":
                return isInstrument(device) ? Option.wrap({...common, category: "instrument", device}) : Option.None
            case "audio-effect":
                return isAudioEffect(device) ? Option.wrap({...common, category: "audio-effect", device}) : Option.None
            case "midi-effect":
                return isMidiEffect(device) ? Option.wrap({...common, category: "midi-effect", device}) : Option.None
            case "audio-unit": {
                const instrument = entry.instrument ?? ""
                return isInstrument(instrument) ? Option.wrap({...common, category: "audio-unit", instrument}) : Option.None
            }
            case "audio-effect-chain":
                return Option.wrap({...common, category: "audio-effect-chain"})
            case "midi-effect-chain":
                return Option.wrap({...common, category: "midi-effect-chain"})
        }
    }
}
