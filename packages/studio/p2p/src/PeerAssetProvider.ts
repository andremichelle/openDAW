import {Progress, UUID} from "@opendaw/lib-std"
import {AudioData} from "@opendaw/lib-dsp"
import {SampleMetaData, SoundfontMetaData} from "@opendaw/studio-adapters"
import {type SignalingMessage, AssetSignaling} from "./AssetSignaling"
import {AssetPeerConnection} from "./AssetPeerConnection"
import {AssetZip} from "./AssetZip"
import * as ChunkProtocol from "./ChunkProtocol"
import {TrafficMeter} from "./TrafficMeter"

export const STALL_TIMEOUT_MS = 10_000
export const MAX_RETRIES = 3
export const WCLAP_DISCOVERY_TIMEOUT_MS = 5_000 // bundles and plugins have no cloud fallback, a request nobody answers must fail

type AssetType = "sample" | "soundfont" | "cover" | "wclap" | "plugin"

type PendingRequest = {
    readonly uuid: UUID.Bytes
    readonly uuidString: string
    readonly assetType: AssetType
    readonly progress: Progress.Handler
    readonly resolve: (zipBytes: ArrayBuffer) => void
    readonly reject: (error: Error) => void
    retryCount: number
    stallTimer: ReturnType<typeof setTimeout> | null
    discoveryTimer: ReturnType<typeof setTimeout> | null
}

export class PeerAssetProvider {
    readonly #signaling: AssetSignaling
    readonly #localPeerId: string
    readonly #trafficMeter: TrafficMeter
    readonly #connections: Map<string, AssetPeerConnection> = new Map()
    readonly #pendingRequests: Map<string, PendingRequest> = new Map()
    readonly #incomingChunks: Map<string, Map<number, Uint8Array>> = new Map()
    readonly #transferMeta: Map<string, {totalChunks: number}> = new Map()
    readonly #knownPeers: Set<string> = new Set()
    readonly #transferringAssets: Map<string, string> = new Map()
    readonly #activePeerTransfers: Map<string, string> = new Map()
    readonly #peerQueues: Map<string, Array<string>> = new Map()
    #terminated: boolean = false

    constructor(signaling: AssetSignaling, localPeerId: string, trafficMeter?: TrafficMeter) {
        this.#signaling = signaling
        this.#localPeerId = localPeerId
        this.#trafficMeter = trafficMeter ?? new TrafficMeter()
        this.#signaling.subscribe(message => this.#onSignalingMessage(message))
        console.debug("[P2P:Provider] initialized, peerId:", localPeerId)
    }

    async fetchSample(uuid: UUID.Bytes, progress: Progress.Handler): Promise<[AudioData, SampleMetaData]> {
        console.debug("[P2P:Provider] fetchSample", UUID.toString(uuid))
        const zipBytes = await this.#requestAsset(uuid, "sample", progress)
        console.debug("[P2P:Provider] fetchSample complete, zip size:", zipBytes.byteLength)
        return AssetZip.unpackSample(zipBytes)
    }

    async fetchSoundfont(uuid: UUID.Bytes, progress: Progress.Handler): Promise<[ArrayBuffer, SoundfontMetaData]> {
        console.debug("[P2P:Provider] fetchSoundfont", UUID.toString(uuid))
        const zipBytes = await this.#requestAsset(uuid, "soundfont", progress)
        return AssetZip.unpackSoundfont(zipBytes)
    }

    async fetchCover(uuid: UUID.Bytes, progress: Progress.Handler): Promise<ArrayBuffer> {
        console.debug("[P2P:Provider] fetchCover", UUID.toString(uuid))
        // The cover is transferred as raw bytes (no zip), so the received payload is the image itself.
        return this.#requestAsset(uuid, "cover", progress)
    }

    fetchWclap(uuid: UUID.Bytes, progress: Progress.Handler): Promise<ArrayBuffer> {
        console.debug("[P2P:Provider] fetchWclap", UUID.toString(uuid))
        return this.#requestAsset(uuid, "wclap", progress)
    }

    fetchPlugin(uuid: UUID.Bytes, progress: Progress.Handler): Promise<ArrayBuffer> {
        console.debug("[P2P:Provider] fetchPlugin", UUID.toString(uuid))
        return this.#requestAsset(uuid, "plugin", progress)
    }

    #requestAsset(uuid: UUID.Bytes, assetType: AssetType, progress: Progress.Handler): Promise<ArrayBuffer> {
        const uuidString = UUID.toString(uuid)
        const {promise, resolve, reject} = Promise.withResolvers<ArrayBuffer>()
        const pending: PendingRequest = {
            uuid, uuidString, assetType, progress, resolve, reject,
            retryCount: 0, stallTimer: null, discoveryTimer: null
        }
        this.#pendingRequests.set(uuidString, pending)
        this.#armDiscovery(pending)
        this.#broadcastRequest(uuidString, assetType)
        return promise
    }

    #armDiscovery(pending: PendingRequest): void {
        if (pending.assetType !== "wclap" && pending.assetType !== "plugin") {return}
        this.#clearDiscovery(pending)
        pending.discoveryTimer = setTimeout(() => {
            pending.discoveryTimer = null
            if (this.#pendingRequests.get(pending.uuidString) !== pending || this.#transferringAssets.has(pending.uuidString)) {return}
            console.warn("[P2P:Provider] no peer holds", pending.uuidString)
            this.#pendingRequests.delete(pending.uuidString)
            pending.reject(new Error(`No peer in the room holds ${pending.assetType} ${pending.uuidString}`))
        }, WCLAP_DISCOVERY_TIMEOUT_MS)
    }

    #clearDiscovery(pending: PendingRequest): void {
        if (pending.discoveryTimer === null) {return}
        clearTimeout(pending.discoveryTimer)
        pending.discoveryTimer = null
    }

    #broadcastRequest(uuidString: string, assetType: string): void {
        console.debug("[P2P:Provider] broadcasting asset-request for", uuidString, assetType)
        this.#signaling.publish({
            type: "asset-request",
            peerId: this.#localPeerId,
            assets: [{uuid: uuidString, assetType}]
        })
    }

    #rebroadcastPending(): void {
        for (const pending of this.#pendingRequests.values()) {
            if (this.#transferringAssets.has(pending.uuidString)) {continue}
            this.#broadcastRequest(pending.uuidString, pending.assetType)
        }
    }

    #retryTransfer(uuidString: string, reason: string): void {
        const pending = this.#pendingRequests.get(uuidString)
        if (pending === undefined) {return}
        this.#clearTransferState(uuidString)
        pending.retryCount++
        if (pending.retryCount >= MAX_RETRIES) {
            console.warn("[P2P:Provider] max retries reached for", uuidString)
            this.#pendingRequests.delete(uuidString)
            pending.reject(new Error(`Transfer failed after ${MAX_RETRIES} retries: ${reason}`))
            return
        }
        console.debug("[P2P:Provider] retrying transfer for", uuidString, `(attempt ${pending.retryCount + 1}/${MAX_RETRIES}, reason: ${reason})`)
        this.#armDiscovery(pending)
        this.#broadcastRequest(uuidString, pending.assetType)
    }

    #clearTransferState(uuidString: string): void {
        const remotePeerId = this.#transferringAssets.get(uuidString)
        this.#transferringAssets.delete(uuidString)
        this.#incomingChunks.delete(uuidString)
        this.#transferMeta.delete(uuidString)
        const pending = this.#pendingRequests.get(uuidString)
        if (pending !== undefined && pending.stallTimer !== null) {
            clearTimeout(pending.stallTimer)
            pending.stallTimer = null
        }
        if (remotePeerId !== undefined) {
            this.#activePeerTransfers.delete(remotePeerId)
            const connection = this.#connections.get(remotePeerId)
            if (connection !== undefined) {
                connection.terminate()
                this.#connections.delete(remotePeerId)
            }
            this.#drainPeerQueue(remotePeerId)
        }
    }

    #drainPeerQueue(peerId: string): void {
        const queue = this.#peerQueues.get(peerId)
        if (queue === undefined || queue.length === 0) {return}
        while (queue.length > 0) {
            const uuidString = queue.shift()!
            const pending = this.#pendingRequests.get(uuidString)
            if (pending === undefined || this.#transferringAssets.has(uuidString)) {continue}
            console.debug("[P2P:Provider] dequeuing transfer for", uuidString, "from peer", peerId)
            this.#initiateTransfer(pending, peerId)
            return
        }
        this.#peerQueues.delete(peerId)
    }

    #resetStallTimer(pending: PendingRequest): void {
        if (pending.stallTimer !== null) {
            clearTimeout(pending.stallTimer)
        }
        pending.stallTimer = setTimeout(() => {
            console.warn("[P2P:Provider] stall timeout for", pending.uuidString)
            this.#retryTransfer(pending.uuidString, "stall timeout")
        }, STALL_TIMEOUT_MS)
    }

    #onSignalingMessage(message: SignalingMessage): void {
        const peerId = message.peerId as string | undefined
        if (peerId !== undefined && peerId !== this.#localPeerId && !this.#knownPeers.has(peerId)) {
            this.#knownPeers.add(peerId)
            console.debug("[P2P:Provider] new peer discovered:", peerId, "- rebroadcasting pending requests")
            this.#rebroadcastPending()
        }
        switch (message.type) {
            case "asset-inventory":
                this.#onInventory(message)
                break
            case "rtc-answer":
                this.#onRtcAnswer(message).catch(error => console.warn("[P2P:Provider] error handling rtc-answer:", error))
                break
            case "rtc-ice-candidate":
                this.#onIceCandidate(message).catch(error => console.warn("[P2P:Provider] error handling rtc-ice-candidate:", error))
                break
        }
    }

    #onInventory(message: SignalingMessage): void {
        if (message.targetPeerId !== this.#localPeerId) {return}
        const peerId = message.peerId as string
        const have = message.have as ReadonlyArray<string>
        console.debug("[P2P:Provider] got inventory from", peerId, "have:", have)
        for (const uuidString of have) {
            const pending = this.#pendingRequests.get(uuidString)
            if (pending === undefined) {continue}
            if (this.#transferringAssets.has(uuidString)) {continue}
            if (this.#activePeerTransfers.has(peerId)) {
                console.debug("[P2P:Provider] peer", peerId, "busy, queuing", uuidString)
                const queue = this.#peerQueues.get(peerId) ?? []
                if (!queue.includes(uuidString)) {queue.push(uuidString)}
                this.#peerQueues.set(peerId, queue)
                continue
            }
            console.debug("[P2P:Provider] initiating transfer for", uuidString, "from peer", peerId)
            this.#initiateTransfer(pending, peerId)
            break
        }
    }

    async #initiateTransfer(pending: PendingRequest, remotePeerId: string): Promise<void> {
        this.#clearDiscovery(pending)
        this.#transferringAssets.set(pending.uuidString, remotePeerId)
        this.#activePeerTransfers.set(remotePeerId, pending.uuidString)
        const connection = new AssetPeerConnection(this.#signaling, this.#localPeerId, remotePeerId)
        this.#connections.set(remotePeerId, connection)
        console.debug("[P2P:Provider] creating WebRTC offer to", remotePeerId)
        const channel = await connection.createOffer()
        console.debug("[P2P:Provider] offer created, waiting for data channel open")
        this.#resetStallTimer(pending)
        channel.onmessage = (event: MessageEvent) => {
            this.#onDataChannelMessage(pending, event.data as ArrayBuffer)
        }
        channel.onerror = () => {
            console.warn("[P2P:Provider] data channel error for", pending.uuidString)
            this.#retryTransfer(pending.uuidString, "data channel error")
        }
        channel.onclose = () => {
            console.debug("[P2P:Provider] data channel closed for", pending.uuidString)
            if (this.#transferringAssets.has(pending.uuidString)) {
                this.#retryTransfer(pending.uuidString, "data channel closed")
            }
        }
        channel.onopen = () => {
            console.debug("[P2P:Provider] data channel open, sending transfer-request for", pending.uuidString)
            channel.send(JSON.stringify({
                type: "transfer-request",
                uuid: pending.uuidString,
                assetType: pending.assetType
            }))
        }
    }

    #onDataChannelMessage(pending: PendingRequest, buffer: ArrayBuffer): void {
        this.#resetStallTimer(pending)
        this.#trafficMeter.recordDownload(buffer.byteLength)
        const message = ChunkProtocol.decode(buffer)
        switch (message.msgType) {
            case ChunkProtocol.MsgType.TransferStart: {
                const meta = JSON.parse(new TextDecoder().decode(message.payload))
                console.debug("[P2P:Provider] transfer-start for", pending.uuidString, "totalChunks:", meta.totalChunks, "zipSize:", meta.zipSize)
                this.#transferMeta.set(pending.uuidString, {totalChunks: meta.totalChunks})
                this.#incomingChunks.set(pending.uuidString, new Map())
                break
            }
            case ChunkProtocol.MsgType.ChunkData: {
                const chunks = this.#incomingChunks.get(pending.uuidString)
                if (chunks === undefined) {break}
                chunks.set(message.chunkNum, message.payload)
                const meta = this.#transferMeta.get(pending.uuidString)
                if (meta !== undefined) {
                    const progress = chunks.size / meta.totalChunks
                    if (chunks.size % 10 === 0 || chunks.size === meta.totalChunks) {
                        console.debug("[P2P:Provider] chunk", chunks.size, "/", meta.totalChunks, `(${(progress * 100).toFixed(0)}%)`)
                    }
                    pending.progress(progress)
                }
                break
            }
            case ChunkProtocol.MsgType.TransferComplete: {
                console.debug("[P2P:Provider] transfer-complete for", pending.uuidString)
                const chunks = this.#incomingChunks.get(pending.uuidString)
                const meta = this.#transferMeta.get(pending.uuidString)
                if (chunks === undefined || meta === undefined) {break}
                const ordered: Array<Uint8Array> = []
                for (let index = 0; index < meta.totalChunks; index++) {
                    const chunk = chunks.get(index)
                    if (chunk === undefined) {
                        pending.reject(new Error(`Missing chunk ${index} for asset ${pending.uuidString}`))
                        return
                    }
                    ordered.push(chunk)
                }
                const zipBytes = ChunkProtocol.reassemble(ordered)
                console.debug("[P2P:Provider] reassembled zip:", zipBytes.byteLength, "bytes")
                if (pending.stallTimer !== null) {
                    clearTimeout(pending.stallTimer)
                    pending.stallTimer = null
                }
                const remotePeerId = this.#transferringAssets.get(pending.uuidString)
                this.#incomingChunks.delete(pending.uuidString)
                this.#transferMeta.delete(pending.uuidString)
                this.#transferringAssets.delete(pending.uuidString)
                this.#pendingRequests.delete(pending.uuidString)
                if (remotePeerId !== undefined) {
                    this.#activePeerTransfers.delete(remotePeerId)
                    const connection = this.#connections.get(remotePeerId)
                    if (connection !== undefined) {
                        connection.terminate()
                        this.#connections.delete(remotePeerId)
                    }
                    this.#drainPeerQueue(remotePeerId)
                }
                pending.progress(1.0)
                pending.resolve(zipBytes)
                break
            }
            case ChunkProtocol.MsgType.Cancel: {
                console.warn("[P2P:Provider] peer cannot serve", pending.uuidString)
                this.#retryTransfer(pending.uuidString, "peer cancelled")
                break
            }
        }
    }

    async #onRtcAnswer(message: SignalingMessage): Promise<void> {
        if (message.targetPeerId !== this.#localPeerId) {return}
        const peerId = message.peerId as string
        const sdp = message.sdp as string
        const connection = this.#connections.get(peerId)
        if (connection === undefined) {
            console.debug("[P2P:Provider] no connection for rtc-answer from", peerId)
            return
        }
        console.debug("[P2P:Provider] handling rtc-answer from", peerId)
        await connection.handleAnswer(sdp)
    }

    async #onIceCandidate(message: SignalingMessage): Promise<void> {
        const peerId = message.peerId as string
        if (message.targetPeerId !== this.#localPeerId) {return}
        const connection = this.#connections.get(peerId)
        if (connection === undefined) {return}
        await connection.handleIceCandidate(message.candidate as RTCIceCandidateInit)
    }

    terminate(): void {
        if (this.#terminated) {return}
        this.#terminated = true
        console.debug("[P2P:Provider] terminating")
        for (const pending of this.#pendingRequests.values()) {
            if (pending.stallTimer !== null) {
                clearTimeout(pending.stallTimer)
            }
            this.#clearDiscovery(pending)
            pending.reject(new Error("P2P session terminated"))
        }
        for (const connection of this.#connections.values()) {
            connection.terminate()
        }
        this.#connections.clear()
        this.#pendingRequests.clear()
        this.#incomingChunks.clear()
        this.#transferMeta.clear()
        this.#transferringAssets.clear()
        this.#activePeerTransfers.clear()
        this.#peerQueues.clear()
    }
}
