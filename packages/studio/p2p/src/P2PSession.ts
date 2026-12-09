import {Progress, Terminable, UUID} from "@opendaw/lib-std"
import {AssetSignaling, type SignalingSocket} from "./AssetSignaling"
import {AssetServer, type AssetReader} from "./AssetServer"
import {PeerAssetProvider} from "./PeerAssetProvider"
import {ChainedSampleProvider} from "./ChainedSampleProvider"
import {ChainedSoundfontProvider} from "./ChainedSoundfontProvider"
import {ChainedWclapProvider} from "./ChainedWclapProvider"
import {ChainedPluginProvider} from "./ChainedPluginProvider"
import {TrafficMeter} from "./TrafficMeter"

export type P2PSessionContext = {
    readonly chainedSampleProvider: ChainedSampleProvider
    readonly chainedSoundfontProvider: ChainedSoundfontProvider
    readonly chainedWclapProvider: ChainedWclapProvider
    // absent for a session that fetches no plugins
    readonly chainedPluginProvider?: ChainedPluginProvider
    readonly createSocket: (url: string) => SignalingSocket
    readonly assetReader: AssetReader
    readonly localPeerId: string
}

export class P2PSession implements Terminable {
    readonly #context: P2PSessionContext
    readonly #signaling: AssetSignaling
    readonly #provider: PeerAssetProvider
    readonly #server: AssetServer
    readonly #trafficMeter: TrafficMeter
    #terminated: boolean = false

    constructor(context: P2PSessionContext, roomName: string, serverUrl: string) {
        this.#context = context
        this.#trafficMeter = new TrafficMeter()
        const socket = context.createSocket(`${serverUrl}/signaling`)
        this.#signaling = new AssetSignaling(socket, `assets:${roomName}`)
        this.#provider = new PeerAssetProvider(this.#signaling, context.localPeerId, this.#trafficMeter)
        this.#server = new AssetServer(this.#signaling, context.localPeerId, context.assetReader, this.#trafficMeter)
        context.chainedSampleProvider.attachPeer({
            fetch: (uuid, progress) => this.#provider.fetchSample(uuid, progress)
        })
        context.chainedSoundfontProvider.attachPeer({
            fetch: (uuid, progress) => this.#provider.fetchSoundfont(uuid, progress)
        })
        context.chainedWclapProvider.attachPeer({
            fetch: (uuid, progress) => this.#provider.fetchWclap(uuid, progress)
        })
        context.chainedPluginProvider?.attachPeer({
            fetch: (uuid, progress) => this.#provider.fetchPlugin(uuid, progress)
        })
    }

    get signaling(): AssetSignaling {return this.#signaling}
    get trafficMeter(): TrafficMeter {return this.#trafficMeter}

    fetchCover(uuid: UUID.Bytes, progress: Progress.Handler): Promise<ArrayBuffer> {
        return this.#provider.fetchCover(uuid, progress)
    }

    terminate(): void {
        if (this.#terminated) {return}
        this.#terminated = true
        this.#context.chainedSampleProvider.detachPeer()
        this.#context.chainedSoundfontProvider.detachPeer()
        this.#context.chainedWclapProvider.detachPeer()
        this.#context.chainedPluginProvider?.detachPeer()
        this.#provider.terminate()
        this.#server.terminate()
        this.#signaling.terminate()
        this.#trafficMeter.terminate()
    }
}
