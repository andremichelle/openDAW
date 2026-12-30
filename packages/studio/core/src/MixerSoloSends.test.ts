import {afterEach, describe, expect, it} from "vitest"
import {asInstanceOf, isDefined, Nullable, Option, Terminable, UUID} from "@opendaw/lib-std"
import {AnimationFrame} from "@opendaw/lib-dom"
import {AudioBusFactory, AudioUnitBoxAdapter, InstrumentFactories, ProjectSkeleton} from "@opendaw/studio-adapters"
import {AudioBusBox, AudioUnitBox, AuxSendBox} from "@opendaw/studio-boxes"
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
        const isSilent = (unit: AudioUnitBox) => project.mixer.isSilent(project.boxAdapters.adapterFor(unit, AudioUnitBoxAdapter))
        expect([sender, fx, other].map(isSilent)).toEqual([false, false, true])
        project.editing.modify(() => sender.mute.setValue(true))
        expect(isSilent(sender)).toBe(true)
        project.editing.modify(() => sender.mute.setValue(false))
        expect(isSilent(sender)).toBe(false)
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

    // #643: the members of a soloed group (routed into it, at any depth) keep their FX returns, a unit that only
    // sends into the group stays audible but its other FX returns do not
    it("keeps the FX returns of the members of a soloed bus", async () => {
        AnimationFrame.start({
            requestAnimationFrame: (callback: FrameRequestCallback) => {
                frames.callback = callback
                return 1
            },
            cancelAnimationFrame: () => {}
        } as unknown as WindowProxy)
        const {Project} = await import("./project/Project")
        const project = Project.fromSkeleton(createEnv(), ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}))
        const [member, deep, sender, other] = project.editing.modify(() => [0, 1, 2, 3].map(() =>
            project.api.createAnyInstrument(InstrumentFactories.Vaporisateur).audioUnitBox)).unwrap()
        const [group, sub, fx, fxDeep, fxOther] = project.editing.modify(() => ["Group", "Sub", "FX", "FX Deep", "FX Other"]
            .map(name => AudioBusFactory.create(project.skeleton, name, IconSymbol.Effects, AudioUnitType.Bus, Colors.green))).unwrap()
        const unitOf = (bus: AudioBusBox) => asInstanceOf(bus.output.targetVertex.unwrap("bus output").box, AudioUnitBox)
        project.editing.modify(() => {
            member.output.refer(group.input)
            unitOf(sub).output.refer(group.input)
            deep.output.refer(sub.input)
            const sends: ReadonlyArray<[AudioUnitBox, AudioBusBox, number]> =
                [[member, fx, 0], [deep, fxDeep, 0], [sender, group, 0], [sender, fxOther, 1]]
            sends.forEach(([unit, bus, index]) => AuxSendBox.create(project.boxGraph, UUID.generate(), box => {
                box.audioUnit.refer(unit.auxSends)
                box.targetBus.refer(bus.input)
                box.index.setValue(index)
            }))
        })
        const units = [unitOf(group), unitOf(sub), unitOf(fx), unitOf(fxDeep), unitOf(fxOther), member, deep, sender, other]
        const silent = new Map<AudioUnitBox, boolean>()
        for (const unit of units) {
            const adapter = project.boxAdapters.adapterFor(unit, AudioUnitBoxAdapter)
            project.mixer.registerChannelStrip(adapter, {silent: (value: boolean) => silent.set(unit, value)})
        }
        const solo = (unit: AudioUnitBox, value: boolean) => {
            project.editing.modify(() => unit.solo.setValue(value))
            flushFrame()
            return units.map(unit => silent.get(unit) ?? false)
        }
        //                                      group  sub    fx     fxDeep fxOther member deep   sender other
        expect(solo(unitOf(group), true)).toEqual([false, false, false, false, true, false, false, false, true])
        solo(unitOf(group), false)
        expect(solo(unitOf(sub), true)).toEqual([false, false, true, false, true, true, false, true, true])
        solo(unitOf(sub), false)
        expect(solo(member, true)).toEqual([false, true, false, true, true, false, true, true, true])
        solo(member, false)
        expect(solo(unitOf(fx), true)).toEqual([true, true, false, true, true, false, true, true, true])
        expect(solo(unitOf(fx), false)).toEqual([false, false, false, false, false, false, false, false, false])
        project.terminate()
    })
})
