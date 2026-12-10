import {isDefined, Nullable, Option, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {dbToGain} from "@opendaw/lib-dsp"
import type {Engine} from "../../Engine"
import {MonitoringMode, MonitorPort} from "../MonitorPort"

// what a monitor taps from an open input
export type MonitorChain = {
    readonly sourceNode: AudioNode
    readonly monitorMixdown: AudioNode
    readonly channelCount: 1 | 2
}

export class BrowserMonitor implements MonitorPort {
    readonly #context: AudioContext
    readonly #engine: Engine
    readonly #uuid: UUID.Bytes
    readonly #gainNode: GainNode
    readonly #splitter: ChannelSplitterNode
    readonly #leftGain: GainNode
    readonly #rightGain: GainNode
    readonly #merger: ChannelMergerNode
    readonly #panNode: StereoPannerNode

    #mode: MonitoringMode = "off"
    #volumeDb: number = 0.0
    #pan: number = 0.0
    #muted: boolean = false
    #chain: Nullable<MonitorChain> = null
    #outputDeviceId: Option<string> = Option.None
    #audioElement: Nullable<HTMLAudioElement> = null
    #streamDestination: Nullable<MediaStreamAudioDestinationNode> = null
    #outputNode: Nullable<AudioNode> = null

    constructor(context: AudioContext, engine: Engine, uuid: UUID.Bytes) {
        this.#context = context
        this.#engine = engine
        this.#uuid = uuid
        this.#gainNode = context.createGain()
        this.#gainNode.gain.value = dbToGain(this.#volumeDb)
        this.#gainNode.channelCount = 2
        this.#gainNode.channelCountMode = "explicit"
        this.#gainNode.channelInterpretation = "speakers"
        this.#splitter = context.createChannelSplitter(2)
        this.#leftGain = context.createGain()
        this.#rightGain = context.createGain()
        this.#merger = context.createChannelMerger(2)
        // stays at pan 0 (passes two channels through), so it remains the chain's public output
        this.#panNode = context.createStereoPanner()
        this.#panNode.pan.value = 0.0
        this.#panNode.channelCount = 2
        this.#panNode.channelCountMode = "explicit"
        this.#gainNode.connect(this.#splitter)
        this.#splitter.connect(this.#leftGain, 0)
        this.#splitter.connect(this.#rightGain, 1)
        this.#leftGain.connect(this.#merger, 0, 0)
        this.#rightGain.connect(this.#merger, 0, 1)
        this.#merger.connect(this.#panNode)
        this.#applyBalance()
    }

    get gainNode(): GainNode {return this.#gainNode}
    get panNode(): StereoPannerNode {return this.#panNode}

    get mode(): MonitoringMode {return this.#mode}
    set mode(value: MonitoringMode) {
        if (this.#mode === value) {return}
        this.#disconnect()
        this.#mode = value
        this.#connect()
    }
    get volumeDb(): number {return this.#volumeDb}
    set volumeDb(value: number) {
        this.#volumeDb = value
        this.#gainNode.gain.value = this.#muted ? 0 : dbToGain(this.#volumeDb)
    }
    get pan(): number {return this.#pan}
    set pan(value: number) {
        this.#pan = value
        this.#applyBalance()
    }
    get muted(): boolean {return this.#muted}
    set muted(value: boolean) {
        this.#muted = value
        this.#gainNode.gain.value = value ? 0 : dbToGain(this.#volumeDb)
    }
    get outputDeviceId(): Option<string> {return this.#outputDeviceId}

    async setOutputDevice(deviceId: Option<string>): Promise<void> {
        this.#outputDeviceId = deviceId
        this.#closeOutputDevice()
        if (deviceId.nonEmpty()) {
            const streamDestination = this.#context.createMediaStreamDestination()
            const audio = new Audio()
            audio.srcObject = streamDestination.stream
            this.#streamDestination = streamDestination
            this.#audioElement = audio
            const played = await audio.setSinkId(deviceId.unwrap()).then(() => audio.play()).then(() => true, reason => {
                if (this.#audioElement === audio) {console.warn(reason)}
                return false
            })
            if (this.#audioElement !== audio) {return}
            if (!played) {
                this.#closeOutputDevice()
                this.#outputDeviceId = Option.None
                RuntimeNotifier.notify({message: "Output device error.", icon: "Warning"})
            }
        }
        if (isDefined(this.#outputNode)) {
            this.#disconnectOutput()
            this.#connectOutput()
        }
    }

    // the input opened or was rebuilt
    bind(chain: MonitorChain): void {
        this.#chain = chain
        this.#connect()
    }

    // the input is about to close or be rebuilt
    unbind(): void {
        this.#disconnect()
        this.#chain = null
    }

    terminate(): void {
        this.#closeOutputDevice()
        this.#gainNode.disconnect()
        this.#splitter.disconnect()
        this.#leftGain.disconnect()
        this.#rightGain.disconnect()
        this.#merger.disconnect()
        this.#panNode.disconnect()
    }

    // the channel strip's balance law (channel_strip.rs)
    #applyBalance(): void {
        this.#leftGain.gain.value = 1.0 - Math.max(this.#pan, 0.0)
        this.#rightGain.gain.value = 1.0 + Math.min(this.#pan, 0.0)
    }

    #destination(): AudioNode {return this.#streamDestination ?? this.#context.destination}

    #connectOutput(): void {
        this.#outputNode = this.#destination()
        this.#panNode.connect(this.#outputNode)
    }

    #disconnectOutput(): void {
        if (!isDefined(this.#outputNode)) {return}
        this.#panNode.disconnect(this.#outputNode)
        this.#outputNode = null
    }

    #closeOutputDevice(): void {
        if (isDefined(this.#audioElement)) {
            this.#audioElement.pause()
            this.#audioElement.srcObject = null
            this.#audioElement = null
        }
        if (isDefined(this.#streamDestination)) {
            this.#streamDestination.disconnect()
            this.#streamDestination = null
        }
    }

    #connect(): void {
        if (!isDefined(this.#chain)) {return}
        const {monitorMixdown, channelCount} = this.#chain
        switch (this.#mode) {
            case "off":
                break
            case "direct":
                monitorMixdown.connect(this.#gainNode)
                this.#connectOutput()
                break
            case "effects":
                this.#engine.registerMonitoringSource(this.#uuid, monitorMixdown, channelCount, this.#gainNode)
                this.#connectOutput()
                break
        }
    }

    #disconnect(): void {
        if (!isDefined(this.#chain)) {return}
        switch (this.#mode) {
            case "off":
                break
            case "direct":
                this.#chain.monitorMixdown.disconnect(this.#gainNode)
                this.#disconnectOutput()
                break
            case "effects":
                this.#engine.unregisterMonitoringSource(this.#uuid)
                this.#disconnectOutput()
                break
        }
    }
}
