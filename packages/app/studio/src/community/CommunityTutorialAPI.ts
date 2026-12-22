import {isDefined, Lazy, Nullable, Option, panic, TimeSpan} from "@opendaw/lib-std"
import {network, Promises} from "@opendaw/lib-runtime"
import {CommunityLink} from "@/community/CommunityLink"
import {CommunityPresetAPI} from "@/community/CommunityPresetAPI"
import {CommunityTutorialIndex} from "@/community/CommunityTutorialIndex"

type Cached = {
    readonly key: string
    readonly at: number
    readonly tutorials: Promise<ReadonlyArray<CommunityTutorialIndex.Entry>>
}

export class CommunityTutorialAPI {
    static readonly Timeout = TimeSpan.seconds(10)
    static readonly Fresh = TimeSpan.minutes(1)

    @Lazy
    static get(): CommunityTutorialAPI {return new CommunityTutorialAPI()}

    #cached: Option<Cached> = Option.None

    private constructor() {}

    async list(connection: Nullable<CommunityLink.Connection>): Promise<ReadonlyArray<CommunityTutorialIndex.Entry>> {
        const key = CommunityPresetAPI.keyOf(connection)
        const cached = this.#cached.unwrapOrUndefined()
        if (cached?.key === key && performance.now() - cached.at < CommunityTutorialAPI.Fresh.millis()) {return cached.tutorials}
        const tutorials = this.#fetch(connection, "index.json", CommunityTutorialAPI.Timeout)
            .then(response => response.json()).then(CommunityTutorialIndex.parse)
        const next: Cached = {key, at: performance.now(), tutorials}
        this.#cached = Option.wrap(next)
        const {status} = await Promises.tryCatch(tutorials)
        if (status === "rejected" && this.#cached.contains(next)) {this.#cached = Option.None}
        return tutorials
    }

    file(entry: CommunityTutorialIndex.Entry, connection: Nullable<CommunityLink.Connection>): Promise<unknown> {
        return this.#fetch(connection, this.#pathOf(entry.file, connection), CommunityTutorialAPI.Timeout)
            .then(response => response.json())
    }

    preview(entry: CommunityTutorialIndex.Entry, connection: Nullable<CommunityLink.Connection>): Promise<ArrayBuffer> {
        return this.#fetch(connection, this.#pathOf(entry.preview, connection)).then(response => response.arrayBuffer())
    }

    async done(uuid: string, connection: CommunityLink.Connection): Promise<void> {
        await this.#fetch(connection, `${uuid}/done`, CommunityTutorialAPI.Timeout, "POST")
    }

    forget(): void {this.#cached = Option.None}

    // the token goes only to the community's own address
    #pathOf(url: string, connection: Nullable<CommunityLink.Connection>): string {
        const root = this.#rootOf(connection)
        return url.startsWith(root) ? url.slice(root.length) : panic("The openDAW Community named a file on another address.")
    }

    #rootOf(connection: Nullable<CommunityLink.Connection>): string {
        return `${CommunityLink.apiBaseOf(connection)}/api/publish/tutorials/`
    }

    async #fetch(connection: Nullable<CommunityLink.Connection>, path: string, timeout?: TimeSpan,
                 method: "GET" | "POST" = "GET"): Promise<Response> {
        const response = await network.limitFetch(`${this.#rootOf(connection)}${path}`, {
            ...CommunityLink.requestOf(connection), method,
            signal: isDefined(timeout) ? AbortSignal.timeout(timeout.millis()) : undefined
        })
        return response.ok ? response : panic(`The openDAW Community answered ${response.status}.`)
    }
}
