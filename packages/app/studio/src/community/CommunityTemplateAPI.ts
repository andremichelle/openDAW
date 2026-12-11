import {Lazy, Option, panic, TimeSpan} from "@opendaw/lib-std"
import {network, Promises} from "@opendaw/lib-runtime"
import {CommunityLink} from "@/community/CommunityLink"
import {CommunityPresetAPI} from "@/community/CommunityPresetAPI"
import {CommunityTemplateIndex} from "@/community/CommunityTemplateIndex"

// The templates members shared on the openDAW Community, for a connected studio only (the community's
// plans/23-project-templates.md): the index and each project file asked for with the connection's token, as presets
export class CommunityTemplateAPI {
    static readonly Timeout = TimeSpan.seconds(10)
    static readonly Fresh = TimeSpan.minutes(1)

    @Lazy
    static get(): CommunityTemplateAPI {return new CommunityTemplateAPI()}

    // the last answer per connection (its token), kept a minute
    #cached: { token: string, at: number, templates: Promise<ReadonlyArray<CommunityTemplateIndex.Entry>> } | null = null

    private constructor() {}

    // the community's templates; empty when the community cannot be reached
    list(connection: CommunityLink.Connection): Promise<ReadonlyArray<CommunityTemplateIndex.Entry>> {
        const cached = this.#cached
        if (cached !== null && cached.token === connection.token && performance.now() - cached.at < CommunityTemplateAPI.Fresh.millis()) {
            return cached.templates
        }
        const templates = this.#fetch(connection)
        this.#cached = {token: connection.token, at: performance.now(), templates}
        return templates
    }

    forget(): void {this.#cached = null}

    async #fetch(connection: CommunityLink.Connection): Promise<ReadonlyArray<CommunityTemplateIndex.Entry>> {
        const url = `${connection.apiBase}/api/publish/templates/index.json`
        const result = await Promises.tryCatch(network.limitFetch(url, {
            ...CommunityPresetAPI.headersOf(connection), signal: AbortSignal.timeout(CommunityTemplateAPI.Timeout.millis())
        }).then(response => response.ok ? response.json() : panic(`${response.status} ${response.statusText}`)))
        if (result.status === "rejected") {
            console.warn(`Community templates unavailable: ${result.error}`)
            this.#cached = null
            return []
        }
        const parsed = await Promises.tryCatch(Promise.resolve().then(() => CommunityTemplateIndex.parse(result.value)))
        if (parsed.status === "rejected") {
            console.warn("Community templates: unexpected index", parsed.error)
            return []
        }
        return parsed.value
    }

    // the template's project file; only a file on the community's own address gets the token
    async load(entry: CommunityTemplateIndex.Entry, connection: CommunityLink.Connection): Promise<ArrayBuffer> {
        if (!entry.file.startsWith(`${connection.apiBase}/api/publish/templates/file/`)) {
            return panic(`The openDAW Community named a template file on another address.`)
        }
        const response = await network.limitFetch(entry.file, CommunityPresetAPI.headersOf(connection))
        if (!response.ok) {return panic(`The template could not be loaded (${response.status}).`)}
        return response.arrayBuffer()
    }

    // its cover, when it has one and the community's address serves it (no token: covers are public)
    async cover(entry: CommunityTemplateIndex.Entry, connection: CommunityLink.Connection): Promise<Option<ArrayBuffer>> {
        if (entry.cover === null || !entry.cover.startsWith(`${connection.apiBase}/`)) {return Option.None}
        const result = await Promises.tryCatch(network.limitFetch(entry.cover, {credentials: "omit"})
            .then(response => response.ok ? response.arrayBuffer() : panic(`${response.status}`)))
        return result.status === "resolved" ? Option.wrap(result.value) : Option.None
    }
}
