import {afterEach, describe, expect, it} from "vitest"
import {asInstanceOf, isDefined, Nullable, Option, Terminable, UUID} from "@opendaw/lib-std"
import {AnimationFrame} from "@opendaw/lib-dom"
import {AudioBusFactory, AudioUnitBoxAdapter, InstrumentFactories, ProjectSkeleton} from "@opendaw/studio-adapters"
import {AudioUnitBox, AuxSendBox} from "@opendaw/studio-boxes"
import {AudioUnitType, Colors, IconSymbol} from "@opendaw/studio-enums"
import type {ProjectEnv} from "./project/ProjectEnv"

// #625: soloing a track keeps the FX bus it sends to audible, as its output bus already was, the master's solo does not count

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

const createEnv = (): ProjectEnv => ({
    audioContext: undefined, audioWorklets: undefined,
    sampleManager: {
        getOrCreate: (uuid: UUID.Bytes) => ({
            get data() {return Option.None}, get peaks() {return Option.None}, get uuid() {return uuid},
            get state() {return {type: "idle"} as const}, invalidate() {}, subscribe: () => Terminable.Empty
        }),
        record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
    },
    soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
}) as unknown as ProjectEnv

const frames: {callback: Nullable<FrameRequestCallback>, time: number} = {callback: null, time: 0}

const flushFrame = (): void => {
    const callback = frames.callback
    frames.callback = null
    frames.time += 20
    if (isDefined(callback)) {callback(frames.time)}
}

afterEach(() => AnimationFrame.terminate())

describe("Mixer solo with sends", () => {
    it("keeps the bus a soloed unit sends to audible and silences it otherwise", async () => {
        AnimationFrame.start({
            requestAnimationFrame: (callback: FrameRequestCallback) => {
                frames.callback = callback
                return 1
            },
            cancelAnimationFrame: () => {}
        } as unknown as WindowProxy)
        const {Project} = await import("./project/Project")
        const project = Project.fromSkeleton(createEnv(), ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}))
        const [sender, other] = project.editing.modify(() => [0, 1].map(() =>
            project.api.createAnyInstrument(InstrumentFactories.Vaporisateur).audioUnitBox)).unwrap()
        const bus = project.editing.modify(() => AudioBusFactory.create(project.skeleton,
            "FX", IconSymbol.Effects, AudioUnitType.Aux, Colors.green)).unwrap()
        const fx = asInstanceOf(bus.output.targetVertex.unwrap().box, AudioUnitBox)
        project.editing.modify(() => AuxSendBox.create(project.boxGraph, UUID.generate(), box => {
            box.audioUnit.refer(sender.auxSends)
            box.targetBus.refer(bus.input)
            box.index.setValue(0)
        }))
        const silent = new Map<AudioUnitBox, boolean>()
        for (const unit of [sender, other, fx]) {
            const adapter = project.boxAdapters.adapterFor(unit, AudioUnitBoxAdapter)
            project.mixer.registerChannelStrip(adapter, {silent: (value: boolean) => silent.set(unit, value)})
        }
        project.editing.modify(() => sender.solo.setValue(true))
        flushFrame()
        expect([silent.get(sender), silent.get(fx), silent.get(other)]).toEqual([false, false, true])
        project.editing.modify(() => {
            sender.solo.setValue(false)
            other.solo.setValue(true)
        })
        flushFrame()
        expect([silent.get(sender), silent.get(fx), silent.get(other)]).toEqual([true, true, false])
        // the master has no solo of its own: soloed with another unit, it keeps nothing else audible
        project.editing.modify(() => project.primaryAudioUnitBox.solo.setValue(true))
        flushFrame()
        expect([silent.get(sender), silent.get(fx), silent.get(other)]).toEqual([true, true, false])
        project.editing.modify(() => other.solo.setValue(false))
        flushFrame()
        expect([silent.get(sender), silent.get(fx), silent.get(other)]).toEqual([false, false, false])
        project.terminate()
    })
})
