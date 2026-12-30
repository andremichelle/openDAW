// plans/plugin-versions.md section 3.4: a WebCLAP device takes another build only when it can take over the project's settings
import {beforeEach, describe, expect, it} from "vitest"
import {isDefined, Option, panic, Terminable, UUID} from "@opendaw/lib-std"
import {TrackBox, WclapDeviceBox, WclapParameterBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton, TrackType, WclapParamInfo} from "@opendaw/studio-adapters"

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {Reflect.set(globalThis, "AudioWorkletNode", class {})}

import {Project} from "../project/Project"
import {EffectFactories} from "../EffectFactories"
import {WclapParameters} from "./WclapParameters"
import {WclapBuilds} from "./WclapBuilds"

const env = {
    audioContext: undefined, audioWorklets: undefined, soundfontManager: undefined, sampleService: undefined, soundfontService: undefined,
    sampleManager: {
        getOrCreate: (uuid: UUID.Bytes) => ({
            data: Option.None, peaks: Option.None, uuid, state: {type: "idle"}, invalidate: () => {}, subscribe: () => Terminable.Empty
        }), record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
    }
} as unknown as Parameters<typeof Project.fromSkeleton>[0]

const [Old, New] = ["opfs:old", "opfs:new"]
const param = (id: number, name: string, flags: number = 1): WclapParamInfo =>
    ({id, name, module: "", min: 0, max: 1, defaultValue: 0, value: 0.5, flags})

const setup = () => {
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const project = Project.fromSkeleton(env, skeleton)
    const {audioEffects, tracks} = skeleton.mandatoryBoxes.primaryAudioUnitBox
    const devices = project.editing.modify(() => [0, 1].map(index => {
        const box = EffectFactories.AudioNamed.Wclap.create(project, audioEffects, index)
        if (!(box instanceof WclapDeviceBox)) {return panic("no WebCLAP device")}
        box.url.setValue(Old)
        box.clapId.setValue("com.example.plugin")
        box.pluginState.setValue(new Int8Array([1, -2, index]))
        return box
    })).unwrap("devices")
    devices.forEach(({address: {uuid}}) => WclapParameters.reconcile(project, UUID.toString(uuid), [param(1, "Cutoff"), param(2, "Drive")]))
    const parameterOf = (box: WclapDeviceBox, name: string): WclapParameterBox => box.parameters.pointerHub.incoming()
        .map(({box}) => box).find((box): box is WclapParameterBox => box instanceof WclapParameterBox && box.label.getValue() === name) ?? panic(name)
    const track = project.editing.modify(() => TrackBox.create(project.boxGraph, UUID.generate(), box => {
        box.tracks.refer(tracks)
        box.target.refer(parameterOf(devices[0], "Cutoff").value)
        box.type.setValue(TrackType.Value)
    })).unwrap("track")
    return {project, devices, track, parameterOf}
}

describe("another build of a WebCLAP plugin", () => {
    const asked: Array<Uint8Array> = []
    beforeEach(() => {asked.length = 0})
    const answering = (params: ReadonlyArray<WclapParamInfo>, stateRefused: boolean = false): WclapBuilds.Rehearse =>
        async ({state}) => {
            asked.push(state)
            return {params, stateRefused, saved: new Uint8Array(0)}
        }

    it("moves every device in one undo step, tried with its own state", async () => {
        const {project, devices} = setup()
        await WclapBuilds.run(project, devices, New, answering([param(1, "Cutoff"), param(3, "Mix")]))
        expect(asked.map(state => Array.from(state))).toEqual([[1, 254, 0], [1, 254, 1]])
        expect(devices.map(box => box.url.getValue())).toEqual([New, New])
        expect(Array.from(devices[1].pluginState.getValue())).toEqual([1, -2, 1])
        project.editing.undo()
        expect(devices.map(box => box.url.getValue())).toEqual([Old, Old])
    })

    it.each([
        ["a controlled parameter is gone", answering([param(2, "Drive")]), /no parameter 'Cutoff' any more/],
        ["a controlled parameter is hidden", answering([param(1, "Cutoff", 1 << 2)]), /'Cutoff'/],
        ["a controlled parameter is read-only", answering([param(1, "Cutoff", 1 << 3)]), /'Cutoff'/],
        ["it refuses the saved state", answering([param(1, "Cutoff")], true), /cannot read the settings/],
        ["it does not start", () => Promise.reject(new Error("unreachable")), /does not load: .*unreachable/]
    ])("leaves all devices when %s", async (_name, rehearse, reason) => {
        const {project, devices, track} = setup()
        await expect(WclapBuilds.run(project, devices, New, rehearse)).rejects.toThrow(reason)
        expect(devices.map(box => box.url.getValue())).toEqual([Old, Old])
        expect(track.target.targetVertex.nonEmpty()).toBe(true)
    })

    it("leaves a device that got another plugin meanwhile", async () => {
        const {project, devices} = setup()
        await WclapBuilds.run(project, devices, New, async () => {
            if (devices[1].url.getValue() === Old) {project.editing.modify(() => devices[1].url.setValue("opfs:other"))}
            return {params: [param(1, "Cutoff")], stateRefused: false, saved: new Uint8Array(0)}
        })
        expect(devices.map(box => box.url.getValue())).toEqual([New, "opfs:other"])
    })

    it("tries a device again whose automation or settings changed meanwhile", async () => {
        const {project, devices, track, parameterOf} = setup()
        const edits = [() => project.editing.modify(() => track.target.refer(parameterOf(devices[0], "Drive").value))]
        const only = (name: string, id: number): WclapBuilds.Rehearse => async ({state}) => {
            asked.push(state)
            if (asked.length === 2) {edits.splice(0).forEach(edit => edit())}
            return {params: [param(id, name)], stateRefused: false, saved: new Uint8Array(0)}
        }
        await expect(WclapBuilds.run(project, devices, New, only("Cutoff", 1))).rejects.toThrow(/'Drive'/)
        expect(devices.map(box => box.url.getValue())).toEqual([Old, Old])
        asked.length = 0
        edits.push(() => project.editing.modify(() => devices[1].pluginState.setValue(new Int8Array([7]))))
        await WclapBuilds.run(project, [devices[1], devices[0]], New, only("Drive", 2))
        expect(asked.map(state => Array.from(state))).toEqual([[1, 254, 1], [1, 254, 0], [7]])
        expect(devices.map(box => box.url.getValue())).toEqual([New, New])
    })

    it("gives up on a device whose settings never come to rest", async () => {
        const {project, devices: [device]} = setup()
        const saving: WclapBuilds.Rehearse = async ({state}) => {
            asked.push(state)
            project.editing.modify(() => device.pluginState.setValue(new Int8Array([asked.length])))
            return {params: [param(1, "Cutoff")], stateRefused: false, saved: new Uint8Array(0)}
        }
        await expect(WclapBuilds.run(project, [device], New, saving)).rejects.toThrow(/keeps changing its settings/)
        expect(device.url.getValue()).toBe(Old)
    })

    it("does not count automation the loaded build has no parameter for as lost", async () => {
        const {project, devices: [device]} = setup()
        WclapParameters.reconcile(project, UUID.toString(device.address.uuid), [param(2, "Drive")])
        await WclapBuilds.run(project, [device], New, answering([param(2, "Drive")]))
        expect(device.url.getValue()).toBe(New)
    })

    it("keeps the automation of a parameter the loaded build does not report, a later one has it again", () => {
        const {project, devices: [device], track, parameterOf} = setup()
        const uuid = UUID.toString(device.address.uuid)
        const cutoff = parameterOf(device, "Cutoff")
        WclapParameters.reconcile(project, uuid, [])
        expect(track.isAttached()).toBe(true)
        expect(device.parameters.pointerHub.incoming().map(({box}) => box)).toEqual([cutoff])
        expect(cutoff.flags.getValue() & (1 << 2)).not.toBe(0)
        WclapParameters.reconcile(project, uuid, [param(1, "Cutoff")])
        expect(cutoff.flags.getValue()).toBe(1)
        expect(track.target.targetVertex.unwrap("target")).toBe(cutoff.value)
    })
})
