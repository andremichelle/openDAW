import {Lazy, Nullable, panic, TimeSpan} from "@opendaw/lib-std"
import {network, Promises} from "@opendaw/lib-runtime"
import {ScriptPreamble} from "@opendaw/studio-scripting"
import {CommunityLink} from "@/community/CommunityLink"
import {CommunityPresetAPI} from "@/community/CommunityPresetAPI"
import {CommunityScriptIndex} from "@/community/CommunityScriptIndex"

// The scripts members published on the openDAW Community, for every studio (founder, 2026-12-17): a connected one
// asks with its token, any other anonymously, as the presets
export class CommunityScriptAPI {
    static readonly Timeout = TimeSpan.seconds(10)
    static readonly Fresh = TimeSpan.minutes(1)

    @Lazy
    static get(): CommunityScriptAPI {return new CommunityScriptAPI()}

    // the last answer per connection (its token), kept a minute
    #cached: { key: string, at: number, scripts: Promise<ReadonlyArray<CommunityScriptIndex.Entry>> } | null = null

    private constructor() {}

    // the community's scripts; empty when the community cannot be reached
    list(connection: Nullable<CommunityLink.Connection>): Promise<ReadonlyArray<CommunityScriptIndex.Entry>> {
        const cached = this.#cached
        const key = CommunityPresetAPI.keyOf(connection)
        if (cached !== null && cached.key === key && performance.now() - cached.at < CommunityScriptAPI.Fresh.millis()) {
            return cached.scripts
        }
        const scripts = this.#fetch(connection)
        this.#cached = {key, at: performance.now(), scripts}
        return scripts
    }

    async listFor(connection: Nullable<CommunityLink.Connection>, kind: CommunityScriptIndex.Kind): Promise<ReadonlyArray<CommunityScriptIndex.Entry>> {
        return (await this.list(connection)).filter(entry => entry.kind === kind)
    }

    forget(): void {this.#cached = null}

    async #fetch(connection: Nullable<CommunityLink.Connection>): Promise<ReadonlyArray<CommunityScriptIndex.Entry>> {
        const url = `${CommunityLink.apiBaseOf(connection)}/api/publish/scripts/index.json`
        const result = await Promises.tryCatch(network.limitFetch(url, {
            ...CommunityPresetAPI.headersOf(connection), signal: AbortSignal.timeout(CommunityScriptAPI.Timeout.millis())
        }).then(response => response.ok ? response.json() : panic(`${response.status} ${response.statusText}`)))
        if (result.status === "rejected") {
            console.warn(`Community scripts unavailable: ${result.error}`)
            this.#cached = null
            return []
        }
        const parsed = await Promises.tryCatch(Promise.resolve().then(() => CommunityScriptIndex.parse(result.value)))
        if (parsed.status === "rejected") {
            console.warn("Community scripts: unexpected index", parsed.error)
            return []
        }
        return parsed.value
    }

    async loadSource(entry: CommunityScriptIndex.Entry, connection: Nullable<CommunityLink.Connection>): Promise<string> {
        // only an address of the community's own gets the token
        if (!entry.code.startsWith(`${CommunityLink.apiBaseOf(connection)}/api/publish/scripts/`)) {
            return panic("The openDAW Community named a script on another address.")
        }
        const response = await network.limitFetch(entry.code, CommunityPresetAPI.headersOf(connection))
        if (!response.ok) {
            return panic(response.status === 410
                ? `'${entry.name}' left the openDAW Community.` : `'${entry.name}' could not be loaded (${response.status}).`)
        }
        const source = await response.text()
        return entry.kind === "project" ? ScriptPreamble.strip(source) : source
    }
}
