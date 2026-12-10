import {afterEach, describe, expect, it, vi} from "vitest"
import {Option, UUID} from "@opendaw/lib-std"
import type {Engine} from "../../Engine"
import {BrowserMonitor} from "./BrowserMonitor"

type FakeNode = {
    readonly kind: string
    readonly gain: {value: number}
    readonly pan: {value: number}
    readonly targets: Array<FakeNode>
    channelCount: number
    channelCountMode: string
    channelInterpretation: string
    connect(target: FakeNode): void
    disconnect(target?: FakeNode): void
}

const createNode = (kind: string): FakeNode => {
    const node: FakeNode = {
        kind, gain: {value: 1.0}, pan: {value: 0.0}, targets: [], channelCount: 2, channelCountMode: "max",
        channelInterpretation: "speakers",
        connect: target => {node.targets.push(target)},
        disconnect: target => {
            // throws like the browser when the given destination is not connected
            if (target !== undefined && !node.targets.includes(target)) {throw new Error(`${node.kind} is not connected to ${target.kind}`)}
            node.targets.splice(0, node.targets.length, ...node.targets.filter(entry => entry !== target && target !== undefined))
        }
    }
    return node
}

const setup = () => {
    const gains: Array<FakeNode> = []
    const panner = createNode("panner")
    const context = {
        destination: createNode("destination"),
        createGain: () => {
            const node = createNode("gain")
            gains.push(node)
            return node
        },
        createStereoPanner: () => panner,
        createChannelSplitter: () => createNode("splitter"),
        createChannelMerger: () => createNode("merger"),
        createMediaStreamDestination: () => Object.assign(createNode("stream"), {stream: {}})
    }
    const registered: Array<AudioNode> = []
    const engine = {
        registerMonitoringSource: (_uuid: UUID.Bytes, node: AudioNode) => registered.push(node),
        unregisterMonitoringSource: () => {}
    }
    const monitor = new BrowserMonitor(context as unknown as AudioContext, engine as unknown as Engine, UUID.generate())
    const [input, left, right] = gains
    return {monitor, input, left, right, registered, context, panner}
}

type SinkCall = {readonly deviceId: string, readonly resolve: () => void, readonly reject: (reason: unknown) => void}

// every Audio element waits in sinkCalls until the test settles its setSinkId
const stubAudio = (): Array<SinkCall> => {
    const sinkCalls: Array<SinkCall> = []
    vi.stubGlobal("Audio", class {
        srcObject: unknown = null
        setSinkId(deviceId: string): Promise<void> {
            return new Promise((resolve, reject) => sinkCalls.push({deviceId, resolve: () => resolve(), reject}))
        }
        play(): Promise<void> {return Promise.resolve()}
        pause(): void {}
    })
    return sinkCalls
}

const bindDirect = (monitor: BrowserMonitor) => {
    monitor.bind({
        sourceNode: createNode("source") as unknown as AudioNode,
        monitorMixdown: createNode("mixdown") as unknown as AudioNode,
        channelCount: 2
    })
    monitor.mode = "direct"
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0))

describe("BrowserMonitor", () => {
    // #577: the monitor pan follows the channel strip's balance, never above the input level
    it("pans with the channel strip's balance law", () => {
        const {monitor, left, right} = setup()
        expect([left.gain.value, right.gain.value]).toEqual([1.0, 1.0])
        monitor.pan = -1.0
        expect([left.gain.value, right.gain.value]).toEqual([1.0, 0.0])
        monitor.pan = 1.0
        expect([left.gain.value, right.gain.value]).toEqual([0.0, 1.0])
        monitor.pan = 0.5
        expect([left.gain.value, right.gain.value]).toEqual([0.5, 1.0])
        expect(monitor.panNode.pan.value).toBe(0.0)
    })
    it("upmixes a mono input to both sides before the balance", () => {
        const {input} = setup()
        expect([input.channelCount, input.channelCountMode, input.channelInterpretation]).toEqual([2, "explicit", "speakers"])
    })
    // #578: direct monitoring hears the same mixdown as the take and effects monitoring
    it("feeds direct monitoring from the monitoring mixdown", () => {
        const {monitor, input, registered} = setup()
        const sourceNode = createNode("source")
        const monitorMixdown = createNode("mixdown")
        monitor.bind({
            sourceNode: sourceNode as unknown as AudioNode,
            monitorMixdown: monitorMixdown as unknown as AudioNode,
            channelCount: 1
        })
        monitor.mode = "direct"
        expect(monitorMixdown.targets).toEqual([input])
        expect(sourceNode.targets).toEqual([])
        monitor.mode = "effects"
        expect(monitorMixdown.targets).toEqual([])
        expect(registered).toEqual([monitorMixdown])
    })
    describe("output device", () => {
        afterEach(() => {vi.unstubAllGlobals()})
        // live errors 1406/1407: a device that fails to play left the panner on the dropped stream
        it("falls back to the default output when a device fails and switches again", async () => {
            const sinkCalls = stubAudio()
            vi.spyOn(console, "warn").mockImplementation(() => {})
            const {monitor, context, panner} = setup()
            bindDirect(monitor)
            const speakers = monitor.setOutputDevice(Option.wrap("speakers"))
            sinkCalls[0].resolve()
            await speakers
            const headphones = monitor.setOutputDevice(Option.wrap("headphones"))
            sinkCalls[1].reject(new Error("NotFoundError: Requested device not found"))
            await headphones
            expect(monitor.outputDeviceId.isEmpty()).toBe(true)
            expect(panner.targets).toEqual([context.destination])
            const other = monitor.setOutputDevice(Option.wrap("other"))
            sinkCalls[2].resolve()
            await expect(other).resolves.toBeUndefined()
            expect(panner.targets.map(node => node.kind)).toEqual(["stream"])
            expect(() => monitor.unbind()).not.toThrow()
            expect(panner.targets).toEqual([])
        })
        it("rebuilds the input chain while a device is pending", async () => {
            const sinkCalls = stubAudio()
            const {monitor, panner} = setup()
            bindDirect(monitor)
            const pending = monitor.setOutputDevice(Option.wrap("headphones"))
            expect(() => monitor.unbind()).not.toThrow()
            bindDirect(monitor)
            sinkCalls[0].resolve()
            await pending
            expect(panner.targets.map(node => node.kind)).toEqual(["stream"])
            expect(() => monitor.unbind()).not.toThrow()
        })
        it("keeps the latest device when an earlier switch settles later", async () => {
            const sinkCalls = stubAudio()
            const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
            const {monitor, panner} = setup()
            bindDirect(monitor)
            const first = monitor.setOutputDevice(Option.wrap("first"))
            const second = monitor.setOutputDevice(Option.wrap("second"))
            sinkCalls[1].resolve()
            await second
            sinkCalls[0].reject(new Error("AbortError"))
            await first
            await settle()
            expect(monitor.outputDeviceId.unwrap("outputDeviceId")).toBe("second")
            expect(panner.targets.map(node => node.kind)).toEqual(["stream"])
            expect(warn).not.toHaveBeenCalled()
        })
    })
})
