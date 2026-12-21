import {afterEach, beforeEach, describe, expect, it, vi} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {AssetSignaling, type SignalingSocket} from "../AssetSignaling"
import {AssetServer, type AssetReader} from "../AssetServer"
import {AssetPeerConnection} from "../AssetPeerConnection"
import {AssetZip} from "../AssetZip"
import * as ChunkProtocol from "../ChunkProtocol"

type MockChannel = {
    binaryType: string
    readyState: "connecting" | "open" | "closing" | "closed"
    bufferedAmount: number
    bufferedAmountLowThreshold: number
    onbufferedamountlow: (() => void) | null
    onopen: unknown
    onclose: unknown
    onerror: unknown
    onmessage: ((event: {data: string}) => void) | null
    sentBuffers: Array<ArrayBuffer>
    send: (data: ArrayBuffer) => void
    close: () => void
    addEventListener: (type: string, listener: () => void, options?: {once?: boolean}) => void
    removeEventListener: (type: string, listener: () => void) => void
    __listeners: Map<string, Array<{listener: () => void, once?: boolean}>>
}

const createMockChannel = (): MockChannel => ({
    binaryType: "arraybuffer",
    readyState: "open",
    bufferedAmount: 0,
    bufferedAmountLowThreshold: 0,
    onbufferedamountlow: null,
    onopen: null,
    onclose: null,
    onerror: null,
    onmessage: null,
    sentBuffers: [],
    __listeners: new Map(),
    send(data: ArrayBuffer) {
        if (this.readyState !== "open") {
            const error = new Error("Failed to execute 'send' on 'RTCDataChannel': RTCDataChannel.readyState is not 'open'")
            error.name = "InvalidStateError"
            throw error
        }
        this.sentBuffers.push(data)
    },
    close() {this.readyState = "closed"},
    addEventListener(type, listener, options) {
        const list = this.__listeners.get(type) ?? []
        list.push({listener, once: options?.once})
        this.__listeners.set(type, list)
    },
    removeEventListener(type, listener) {
        const list = this.__listeners.get(type) ?? []
        this.__listeners.set(type, list.filter(entry => entry.listener !== listener))
    }
})

let lastIncomingChannel: MockChannel | null = null

class MockRTCPeerConnection {
    localDescription: unknown = null
    remoteDescription: unknown = null
    onicecandidate: unknown = null
    oniceconnectionstatechange: unknown = null
    onconnectionstatechange: unknown = null
    ondatachannel: ((event: {channel: unknown}) => void) | null = null
    iceConnectionState = "new"
    connectionState = "new"
    createDataChannel() {return createMockChannel()}
    async createOffer() {return {type: "offer", sdp: "mock-sdp"}}
    async createAnswer() {return {type: "answer", sdp: "mock-sdp"}}
    async setLocalDescription() {}
    async setRemoteDescription(description: {type: string}) {
        if (description.type === "offer" && this.ondatachannel !== null) {
            const channel = createMockChannel()
            lastIncomingChannel = channel
            const ondatachannel = this.ondatachannel
            queueMicrotask(() => ondatachannel({channel}))
        }
    }
    async addIceCandidate() {}
    close() {}
}

vi.stubGlobal("RTCPeerConnection", MockRTCPeerConnection)

type MockSocket = SignalingSocket & {
    sent: Array<string>
    simulateMessage: (data: string) => void
}

const createMockSocket = (): MockSocket => ({
    sent: [],
    readyState: 1,
    send(data: string) {this.sent.push(data)},
    close() {},
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
    simulateMessage(data: string) {
        if (this.onmessage !== null) {this.onmessage({data})}
    }
})

const publishEnvelope = (topic: string, message: Record<string, unknown>): string =>
    JSON.stringify({type: "publish", topic, data: message})

const createMockAssetReader = (sf2Size: number): AssetReader => ({
    hasSample: async () => false,
    hasSoundfont: async () => true,
    hasCover: async () => false,
    hasWclap: async () => false,
    readSample: async () => {throw new Error("not used")},
    readSoundfont: async (uuid: UUID.Bytes) => [new ArrayBuffer(sf2Size), {
        uuid: UUID.toString(uuid),
        name: "test-font",
        type: "soundfont" as const
    } as never],
    readCover: async () => {throw new Error("not used")},
    readWclap: async () => {throw new Error("not used")}
})

const openConnection = async (
    socket: MockSocket,
    remotePeer: string,
    localPeer: string
): Promise<MockChannel> => {
    socket.simulateMessage(publishEnvelope("assets:room", {
        type: "rtc-offer",
        peerId: remotePeer,
        targetPeerId: localPeer,
        sdp: "mock-offer-sdp"
    }))
    for (let tick = 0; tick < 100; tick++) {
        if (lastIncomingChannel !== null && typeof lastIncomingChannel.onmessage === "function") {break}
        await Promise.resolve()
    }
    const channel = lastIncomingChannel
    if (channel === null) {throw new Error("channel not established in mock")}
    if (typeof channel.onmessage !== "function") {throw new Error("channel.onmessage not assigned by server")}
    return channel
}

describe("AssetServer channel-close safety", () => {
    beforeEach(() => {lastIncomingChannel = null})
    afterEach(() => {vi.restoreAllMocks()})

    it("stops after TransferStart when sendWithBackpressure returns false", async () => {
        // Mock packing so we don't depend on real JSZip timing.
        vi.spyOn(AssetZip, "packSoundfont").mockResolvedValue(new ArrayBuffer(4 * 65_536))
        const sendSpy = vi.spyOn(AssetPeerConnection.prototype, "sendWithBackpressure")
            .mockResolvedValue(false as unknown as void)
        const {promise: transferSettled, resolve: settle} = Promise.withResolvers<void>()
        sendSpy.mockImplementation(async () => {settle(); return false})
        const socket = createMockSocket()
        const signaling = new AssetSignaling(socket, "assets:room")
        const reader = createMockAssetReader(4 * 65_536)
        const server = new AssetServer(signaling, "peer-local", reader)
        const uuid = UUID.generate()
        const channel = await openConnection(socket, "peer-remote", "peer-local")
        channel.onmessage!({data: JSON.stringify({
            type: "transfer-request",
            uuid: UUID.toString(uuid),
            assetType: "soundfont"
        })})
        await transferSettled
        // Flush any follow-up microtasks so if the loop kept going, it'd still show up.
        for (let tick = 0; tick < 20; tick++) {await Promise.resolve()}
        // Only the TransferStart call happened; the chunk loop and TransferComplete were skipped.
        expect(sendSpy).toHaveBeenCalledTimes(1)
        server.terminate()
    })

    it("stops mid-chunk-loop when sendWithBackpressure returns false", async () => {
        vi.spyOn(AssetZip, "packSoundfont").mockResolvedValue(new ArrayBuffer(4 * 65_536))
        let callCount = 0
        const {promise: loopAborted, resolve: signalAborted} = Promise.withResolvers<void>()
        vi.spyOn(AssetPeerConnection.prototype, "sendWithBackpressure")
            .mockImplementation(async () => {
                callCount++
                // 1st call: TransferStart (true). 2nd call: first chunk (false → should abort).
                if (callCount === 2) {signalAborted()}
                return callCount === 1
            })
        const socket = createMockSocket()
        const signaling = new AssetSignaling(socket, "assets:room")
        const reader = createMockAssetReader(4 * 65_536)
        const server = new AssetServer(signaling, "peer-local", reader)
        const uuid = UUID.generate()
        const channel = await openConnection(socket, "peer-remote", "peer-local")
        channel.onmessage!({data: JSON.stringify({
            type: "transfer-request",
            uuid: UUID.toString(uuid),
            assetType: "soundfont"
        })})
        await loopAborted
        for (let tick = 0; tick < 20; tick++) {await Promise.resolve()}
        // Expected: TransferStart + first chunk (= 2). No further chunks, no TransferComplete.
        expect(callCount).toBe(2)
        server.terminate()
    })

    // Live error 1110: the host advertised a sample whose OPFS files were missing, readSample threw
    // NotFoundError and the rejection escaped channel.onmessage as an uncaught crash of the host.
    it("answers with Cancel and does not crash when the asset cannot be read", async () => {
        const sent: Array<ArrayBuffer> = []
        const {promise: cancelSent, resolve: signalCancel} = Promise.withResolvers<void>()
        vi.spyOn(AssetPeerConnection.prototype, "sendWithBackpressure")
            .mockImplementation(async (_channel, buffer: ArrayBuffer) => {
                sent.push(buffer)
                signalCancel()
                return true
            })
        const unhandled = vi.fn()
        process.on("unhandledRejection", unhandled)
        const socket = createMockSocket()
        const signaling = new AssetSignaling(socket, "assets:room")
        const reader: AssetReader = {
            ...createMockAssetReader(0),
            readSoundfont: async () => {
                const error = new Error("A requested file or directory could not be found")
                error.name = "NotFoundError"
                throw error
            }
        }
        const server = new AssetServer(signaling, "peer-local", reader)
        const uuid = UUID.generate()
        const channel = await openConnection(socket, "peer-remote", "peer-local")
        channel.onmessage!({data: JSON.stringify({
            type: "transfer-request",
            uuid: UUID.toString(uuid),
            assetType: "soundfont"
        })})
        await cancelSent
        for (let tick = 0; tick < 20; tick++) {await Promise.resolve()}
        await new Promise(resolve => setTimeout(resolve, 0))
        process.off("unhandledRejection", unhandled)
        expect(unhandled).not.toHaveBeenCalled()
        expect(sent).toHaveLength(1)
        const frame = ChunkProtocol.decode(sent[0])
        expect(frame.msgType).toBe(ChunkProtocol.MsgType.Cancel)
        expect(UUID.toString(frame.assetId)).toBe(UUID.toString(uuid))
        server.terminate()
    })

    it("does not attempt channel.send when the channel has closed before packing completes", async () => {
        // Force the pack step to await a signal the test controls, so we can close the channel first.
        const {promise: releasePack, resolve: finishPack} = Promise.withResolvers<ArrayBuffer>()
        vi.spyOn(AssetZip, "packSoundfont").mockImplementation(() => releasePack)
        const socket = createMockSocket()
        const signaling = new AssetSignaling(socket, "assets:room")
        const reader = createMockAssetReader(4 * 65_536)
        const server = new AssetServer(signaling, "peer-local", reader)
        const uuid = UUID.generate()
        const channel = await openConnection(socket, "peer-remote", "peer-local")
        let sendAttempts = 0
        channel.send = (_data: ArrayBuffer) => {
            sendAttempts++
            if (channel.readyState !== "open") {
                const error = new Error("Failed to execute 'send' on 'RTCDataChannel': RTCDataChannel.readyState is not 'open'")
                error.name = "InvalidStateError"
                throw error
            }
        }
        channel.onmessage!({data: JSON.stringify({
            type: "transfer-request",
            uuid: UUID.toString(uuid),
            assetType: "soundfont"
        })})
        // Close the channel before the pack resolves, then let the pack finish.
        channel.readyState = "closed"
        finishPack(new ArrayBuffer(4 * 65_536))
        for (let tick = 0; tick < 50; tick++) {await Promise.resolve()}
        // Fixed behavior: zero attempts. Current buggy behavior: attempts once and throws.
        expect(sendAttempts).toBe(0)
        server.terminate()
    })
})

describe("AssetServer WebCLAP bundles", () => {
    beforeEach(() => {lastIncomingChannel = null})
    afterEach(() => {vi.restoreAllMocks()})

    const bundle = new Uint8Array(3 * 65_536 + 17).map((_, index) => index * 7)

    const createWclapReader = (owned: string): AssetReader => ({
        ...createMockAssetReader(0),
        hasSoundfont: async () => false,
        hasWclap: async (uuid: UUID.Bytes) => UUID.toString(uuid) === owned,
        readWclap: async () => bundle.slice().buffer
    })

    it("answers an asset-request for a bundle it holds with its inventory", async () => {
        const uuid = UUID.toString(UUID.generate())
        const socket = createMockSocket()
        const signaling = new AssetSignaling(socket, "assets:room")
        const server = new AssetServer(signaling, "peer-local", createWclapReader(uuid))
        socket.simulateMessage(publishEnvelope("assets:room", {
            type: "asset-request",
            peerId: "peer-remote",
            assets: [{uuid, assetType: "wclap"}, {uuid: UUID.toString(UUID.generate()), assetType: "wclap"}]
        }))
        for (let tick = 0; tick < 20; tick++) {await Promise.resolve()}
        const inventory = socket.sent.map(text => JSON.parse(text).data).find(message => message?.type === "asset-inventory")
        expect(inventory).toEqual({type: "asset-inventory", peerId: "peer-local", targetPeerId: "peer-remote", have: [uuid]})
        server.terminate()
    })

    it("transfers the bundle archive as raw bytes", async () => {
        const uuid = UUID.generate()
        const sent: Array<ArrayBuffer> = []
        const {promise: completed, resolve: complete} = Promise.withResolvers<void>()
        vi.spyOn(AssetPeerConnection.prototype, "sendWithBackpressure")
            .mockImplementation(async (_channel, buffer: ArrayBuffer) => {
                sent.push(buffer)
                if (ChunkProtocol.decode(buffer).msgType === ChunkProtocol.MsgType.TransferComplete) {complete()}
                return true
            })
        const socket = createMockSocket()
        const signaling = new AssetSignaling(socket, "assets:room")
        const server = new AssetServer(signaling, "peer-local", createWclapReader(UUID.toString(uuid)))
        const channel = await openConnection(socket, "peer-remote", "peer-local")
        channel.onmessage!({data: JSON.stringify({type: "transfer-request", uuid: UUID.toString(uuid), assetType: "wclap"})})
        await completed
        const chunks = sent.map(buffer => ChunkProtocol.decode(buffer))
            .filter(frame => frame.msgType === ChunkProtocol.MsgType.ChunkData)
            .map(frame => frame.payload)
        expect(new Uint8Array(ChunkProtocol.reassemble(chunks))).toStrictEqual(bundle)
        server.terminate()
    })
})

describe("AssetServer plugins (plans/done/project-plugins-travel.md)", () => {
    beforeEach(() => {lastIncomingChannel = null})
    afterEach(() => {vi.restoreAllMocks()})

    const plugin = new Uint8Array(65_536 + 5).map((_, index) => index * 3)

    const inventoryAfter = async (reader: AssetReader, uuid: string): Promise<unknown> => {
        const socket = createMockSocket()
        const server = new AssetServer(new AssetSignaling(socket, "assets:room"), "peer-local", reader)
        socket.simulateMessage(publishEnvelope("assets:room", {
            type: "asset-request", peerId: "peer-remote", assets: [{uuid, assetType: "plugin"}]
        }))
        for (let tick = 0; tick < 20; tick++) {await Promise.resolve()}
        server.terminate()
        return socket.sent.map(text => JSON.parse(text).data).find(message => message?.type === "asset-inventory")
    }

    it("answers an asset-request for a plugin it holds", async () => {
        const uuid = UUID.toString(UUID.generate())
        const reader: AssetReader = {
            ...createMockAssetReader(0), hasSoundfont: async () => false,
            hasPlugin: async (asked: UUID.Bytes) => UUID.toString(asked) === uuid, readPlugin: async () => plugin.slice().buffer
        }
        expect(await inventoryAfter(reader, uuid)).toEqual({type: "asset-inventory", peerId: "peer-local", targetPeerId: "peer-remote", have: [uuid]})
    })

    it("holds no plugin when its reader serves none", async () => {
        const reader: AssetReader = {...createMockAssetReader(0), hasSoundfont: async () => false}
        expect(await inventoryAfter(reader, UUID.toString(UUID.generate()))).toBeUndefined()
    })

    it("transfers the plugin file as raw bytes", async () => {
        const uuid = UUID.generate()
        const sent: Array<ArrayBuffer> = []
        const {promise: completed, resolve: complete} = Promise.withResolvers<void>()
        vi.spyOn(AssetPeerConnection.prototype, "sendWithBackpressure")
            .mockImplementation(async (_channel, buffer: ArrayBuffer) => {
                sent.push(buffer)
                if (ChunkProtocol.decode(buffer).msgType === ChunkProtocol.MsgType.TransferComplete) {complete()}
                return true
            })
        const socket = createMockSocket()
        const reader: AssetReader = {
            ...createMockAssetReader(0), hasSoundfont: async () => false,
            hasPlugin: async () => true, readPlugin: async () => plugin.slice().buffer
        }
        const server = new AssetServer(new AssetSignaling(socket, "assets:room"), "peer-local", reader)
        const channel = await openConnection(socket, "peer-remote", "peer-local")
        channel.onmessage!({data: JSON.stringify({type: "transfer-request", uuid: UUID.toString(uuid), assetType: "plugin"})})
        await completed
        const chunks = sent.map(buffer => ChunkProtocol.decode(buffer))
            .filter(frame => frame.msgType === ChunkProtocol.MsgType.ChunkData)
            .map(frame => frame.payload)
        expect(new Uint8Array(ChunkProtocol.reassemble(chunks))).toStrictEqual(plugin)
        server.terminate()
    })
})
