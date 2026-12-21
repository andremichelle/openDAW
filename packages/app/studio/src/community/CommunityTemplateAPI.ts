import {Lazy, Nullable, panic, TimeSpan} from "@opendaw/lib-std"
import {network, Promises} from "@opendaw/lib-runtime"
import {CommunityLink} from "@/community/CommunityLink"
import {CommunityPresetAPI} from "@/community/CommunityPresetAPI"
import {CommunityTemplateIndex} from "@/community/CommunityTemplateIndex"

// The templates members shared on the openDAW Community, for every studio (founder, 2026-12-17; the community's
// plans/23-project-templates.md): a connected one asks with its token, any other anonymously, as presets
export class CommunityTemplateAPI {
    static readonly Timeout = TimeSpan.seconds(10)
    static readonly Fresh = TimeSpan.minutes(1)

    @Lazy
    static get(): CommunityTemplateAPI {return new CommunityTemplateAPI()}

    // the last answer per connection (its token), kept a minute
    #cached: { key: string, at: number, templates: Promise<ReadonlyArray<CommunityTemplateIndex.Entry>> } | null = null

    private constructor() {}

    // the community's templates; empty when the community cannot be reached
    list(connection: Nullable<CommunityLink.Connection>): Promise<ReadonlyArray<CommunityTemplateIndex.Entry>> {
        const cached = this.#cached
        const key = CommunityPresetAPI.keyOf(connection)
        if (cached !== null && cached.key === key && performance.now() - cached.at < CommunityTemplateAPI.Fresh.millis()) {
            return cached.templates
        }
        const templates = this.#fetch(connection)
        this.#cached = {key, at: performance.now(), templates}
        return templates
    }

    forget(): void {this.#cached = null}

    async #fetch(connection: Nullable<CommunityLink.Connection>): Promise<ReadonlyArray<CommunityTemplateIndex.Entry>> {
        const url = `${CommunityLink.apiBaseOf(connection)}/api/publish/templates/index.json`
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
    async load(entry: CommunityTemplateIndex.Entry, connection: Nullable<CommunityLink.Connection>): Promise<ArrayBuffer> {
        if (!entry.file.startsWith(`${CommunityLink.apiBaseOf(connection)}/api/publish/templates/file/`)) {
            return panic(`The openDAW Community named a template file on another address.`)
        }
        const response = await network.limitFetch(entry.file, CommunityPresetAPI.headersOf(connection))
        if (!response.ok) {return panic(`The template could not be loaded (${response.status}).`)}
        return response.arrayBuffer()
    }

}
