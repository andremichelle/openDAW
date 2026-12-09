import {Lazy, panic, TimeSpan, UUID} from "@opendaw/lib-std"
import {network, Promises} from "@opendaw/lib-runtime"
import {InstrumentFactories} from "@opendaw/studio-adapters"
import {EffectFactories, PresetMeta} from "@opendaw/studio-core"
import {PresetDevices} from "@/opendaw-api/CommunityIndex"
import {CommunityLink} from "@/community/CommunityLink"
import {CommunityPresetIndex} from "@/community/CommunityPresetIndex"

const Devices: PresetDevices = {
    isInstrument: (key: string): key is InstrumentFactories.Keys => Object.hasOwn(InstrumentFactories.Named, key),
    isAudioEffect: (key: string): key is EffectFactories.AudioEffectKeys => Object.hasOwn(EffectFactories.AudioNamed, key),
    isMidiEffect: (key: string): key is EffectFactories.MidiEffectKeys => Object.hasOwn(EffectFactories.MidiNamed, key)
}

// The presets members shared on the openDAW Community, for a connected studio only: the index and each file are
// asked for with the connection's token (the community's plans/21-presets.md)
export class CommunityPresetAPI {
    static readonly Timeout = TimeSpan.seconds(10)
    static readonly Fresh = TimeSpan.minutes(1)

    @Lazy
    static get(): CommunityPresetAPI {return new CommunityPresetAPI()}

    // the last answer per connection (its token), kept a minute
    #cached: { token: string, at: number, presets: Promise<ReadonlyArray<PresetMeta>> } | null = null
    readonly #files: Map<string, string> = new Map()

    private constructor() {}

    static headersOf({token}: CommunityLink.Connection): RequestInit {
        return {headers: {Authorization: `Bearer ${token}`}, credentials: "omit"}
    }

    // the community's presets this studio can show; empty when the community cannot be reached
    list(connection: CommunityLink.Connection): Promise<ReadonlyArray<PresetMeta>> {
        const cached = this.#cached
        if (cached !== null && cached.token === connection.token && performance.now() - cached.at < CommunityPresetAPI.Fresh.millis()) {
            return cached.presets
        }
        const presets = this.#fetch(connection)
        this.#cached = {token: connection.token, at: performance.now(), presets}
        return presets
    }

    forget(): void {this.#cached = null}

    async #fetch(connection: CommunityLink.Connection): Promise<ReadonlyArray<PresetMeta>> {
        const url = `${connection.apiBase}/api/publish/presets/index.json`
        const result = await Promises.tryCatch(network.limitFetch(url, {
            ...CommunityPresetAPI.headersOf(connection), signal: AbortSignal.timeout(CommunityPresetAPI.Timeout.millis())
        }).then(response => response.ok ? response.json() : panic(`${response.status} ${response.statusText}`)))
        if (result.status === "rejected") {
            console.warn(`Community presets unavailable: ${result.error}`)
            this.#cached = null
            return []
        }
        const parsed = await Promises.tryCatch(Promise.resolve().then(() => CommunityPresetIndex.parse(result.value)))
        if (parsed.status === "rejected") {
            console.warn("Community presets: unexpected index", parsed.error)
            return []
        }
        return parsed.value.flatMap(entry => CommunityPresetIndex.toPresetMeta(entry, Devices).match({
            none: () => [],
            some: meta => {
                this.#files.set(entry.uuid, entry.file)
                return [meta]
            }
        }))
    }

    async load(uuid: UUID.Bytes, connection: CommunityLink.Connection, signal?: AbortSignal): Promise<ArrayBuffer> {
        await this.list(connection)
        const file = this.#files.get(UUID.toString(uuid))
        if (file === undefined) {return panic(`This preset is no longer on the openDAW Community.`)}
        // only a file on the community's own address gets the token
        if (!file.startsWith(`${connection.apiBase}/api/publish/presets/file/`)) {
            return panic(`The openDAW Community named a preset file on another address.`)
        }
        const response = await network.limitFetch(file, {...CommunityPresetAPI.headersOf(connection), signal})
        if (!response.ok) {return panic(`The preset could not be loaded (${response.status}).`)}
        return response.arrayBuffer()
    }
}
