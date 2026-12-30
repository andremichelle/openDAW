import {Lazy, Nullable, panic, TimeSpan, UUID} from "@opendaw/lib-std"
import {network, Promises} from "@opendaw/lib-runtime"
import {InstrumentFactories, PluginDeviceKey} from "@opendaw/studio-adapters"
import {EffectFactories, InstrumentPresetKey, PresetMeta} from "@opendaw/studio-core"
import {PresetDevices} from "@/opendaw-api/CommunityIndex"
import {CommunityLink} from "@/community/CommunityLink"
import {CommunityPresetIndex} from "@/community/CommunityPresetIndex"

// an odPlug's presets stay in the list while it is not installed: they show once it is
const isPlugin = (key: string): key is PluginDeviceKey.Key => PluginDeviceKey.is(key)

const Devices: PresetDevices = {
    isInstrument: (key: string): key is InstrumentPresetKey => Object.hasOwn(InstrumentFactories.Named, key) || isPlugin(key),
    isAudioEffect: (key: string): key is EffectFactories.AudioEffectKeys | PluginDeviceKey.Key =>
        Object.hasOwn(EffectFactories.AudioNamed, key) || isPlugin(key),
    isMidiEffect: (key: string): key is EffectFactories.MidiEffectKeys | PluginDeviceKey.Key =>
        Object.hasOwn(EffectFactories.MidiNamed, key) || isPlugin(key)
}

// The presets members shared on the openDAW Community, for every studio (founder, 2026-12-17): a connected one asks
// with its token, any other anonymously (the community's plans/21-presets.md)
export class CommunityPresetAPI {
    static readonly Timeout = TimeSpan.seconds(10)
    static readonly Fresh = TimeSpan.minutes(1)

    @Lazy
    static get(): CommunityPresetAPI {return new CommunityPresetAPI()}

    // the last answer per connection (its token), kept a minute
    #cached: { key: string, at: number, presets: Promise<ReadonlyArray<PresetMeta>> } | null = null
    readonly #files: Map<string, string> = new Map()

    private constructor() {}

    static headersOf(connection: Nullable<CommunityLink.Connection>): RequestInit {return CommunityLink.requestOf(connection)}

    static keyOf(connection: Nullable<CommunityLink.Connection>): string {
        return `${CommunityLink.apiBaseOf(connection)} ${connection?.token ?? ""}`
    }

    // the community's presets this studio can show; empty when the community cannot be reached
    list(connection: Nullable<CommunityLink.Connection>): Promise<ReadonlyArray<PresetMeta>> {
        const cached = this.#cached
        const key = CommunityPresetAPI.keyOf(connection)
        if (cached !== null && cached.key === key && performance.now() - cached.at < CommunityPresetAPI.Fresh.millis()) {
            return cached.presets
        }
        const presets = this.#fetch(connection)
        this.#cached = {key, at: performance.now(), presets}
        return presets
    }

    forget(): void {this.#cached = null}

    async #fetch(connection: Nullable<CommunityLink.Connection>): Promise<ReadonlyArray<PresetMeta>> {
        const url = `${CommunityLink.apiBaseOf(connection)}/api/publish/presets/index.json`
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

    async load(uuid: UUID.Bytes, connection: Nullable<CommunityLink.Connection>, signal?: AbortSignal): Promise<ArrayBuffer> {
        await this.list(connection)
        const file = this.#files.get(UUID.toString(uuid))
        if (file === undefined) {return panic(`This preset is no longer on the openDAW Community.`)}
        // only a file on the community's own address gets the token
        if (!file.startsWith(`${CommunityLink.apiBaseOf(connection)}/api/publish/presets/file/`)) {
            return panic(`The openDAW Community named a preset file on another address.`)
        }
        const response = await network.limitFetch(file, {...CommunityPresetAPI.headersOf(connection), signal})
        if (!response.ok) {return panic(`The preset could not be loaded (${response.status}).`)}
        return response.arrayBuffer()
    }
}
