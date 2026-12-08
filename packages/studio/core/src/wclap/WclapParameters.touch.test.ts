import {describe, expect, it} from "vitest"
import {Option, Terminable, UUID} from "@opendaw/lib-std"
import {WclapDeviceBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton, WclapDeviceBoxAdapter, WclapParamInfo} from "@opendaw/studio-adapters"
import type {ProjectEnv} from "../project/ProjectEnv"
import {EffectFactories} from "../EffectFactories"
import {WclapParameters} from "./WclapParameters"

// Which parameter the plugin's own UI touched most recently is session UI state (not a box): the device header
// chip and the Parameters menu read it, and reconcile drops ids the plugin no longer reports.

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

const info = (id: number): WclapParamInfo =>
    ({id, name: `P${id}`, module: "", min: 0, max: 1, defaultValue: 0, value: 0, flags: 0})

const setup = async (count = 10) => {
    const {Project} = await import("../project/Project")
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const project = Project.fromSkeleton(createEnv(), skeleton)
    const device = project.editing.modify(() => EffectFactories.AudioNamed.Wclap
        .create(project, skeleton.mandatoryBoxes.primaryAudioUnitBox.audioEffects, 0) as WclapDeviceBox).unwrap()
    project.boxAdapters.adapterFor(device, WclapDeviceBoxAdapter)
    const uuid = UUID.toString(device.address.uuid)
    WclapParameters.reconcile(project, uuid, Array.from({length: count}, (_, index) => info(index + 1)))
    return {project, uuid}
}

describe("WebCLAP last touched parameters", () => {
    it("records a value change and a grab", async () => {
        const {project, uuid} = await setup()
        WclapParameters.apply(project, uuid, 2, 0.5, 0)
        expect(WclapParameters.recentOf(uuid)).toStrictEqual([2])
        WclapParameters.apply(project, uuid, 3, 0, 1)
        expect(WclapParameters.recentOf(uuid)).toStrictEqual([3, 2])
    })

    it("does not record a gesture end or a write that changes nothing", async () => {
        const {project, uuid} = await setup()
        WclapParameters.apply(project, uuid, 1, 0, 1)
        WclapParameters.apply(project, uuid, 1, 0, 2)
        WclapParameters.apply(project, uuid, 1, 0, 0) // equals its default, no change
        WclapParameters.apply(project, uuid, 2, 0, 0) // untouched parameter, unchanged value
        expect(WclapParameters.recentOf(uuid)).toStrictEqual([1])
    })

    it("moves a revisited parameter to the front without duplicating it", async () => {
        const {project, uuid} = await setup()
        WclapParameters.apply(project, uuid, 1, 0.1, 0)
        WclapParameters.apply(project, uuid, 2, 0.2, 0)
        WclapParameters.apply(project, uuid, 1, 0.3, 0)
        expect(WclapParameters.recentOf(uuid)).toStrictEqual([1, 2])
    })

    it("keeps the eight newest", async () => {
        const {project, uuid} = await setup(10)
        for (let id = 1; id <= 10; id++) {WclapParameters.apply(project, uuid, id, 0.1 + id * 0.01, 0)}
        expect(WclapParameters.recentOf(uuid)).toStrictEqual([10, 9, 8, 7, 6, 5, 4, 3])
    })

    it("forgets what the plugin no longer reports", async () => {
        const {project, uuid} = await setup(4)
        for (let id = 1; id <= 4; id++) {WclapParameters.apply(project, uuid, id, 0.1 + id * 0.01, 0)}
        expect(WclapParameters.recentOf(uuid)).toStrictEqual([4, 3, 2, 1])
        WclapParameters.reconcile(project, uuid, [1, 3].map(info))
        expect(WclapParameters.recentOf(uuid)).toStrictEqual([3, 1])
    })

    it("notifies only when the newest parameter changes", async () => {
        const {project, uuid} = await setup()
        const seen: Array<number> = []
        const subscription = WclapParameters.subscribeTouched(uuid, paramId => seen.push(paramId))
        WclapParameters.apply(project, uuid, 1, 0.1, 0)
        WclapParameters.apply(project, uuid, 1, 0.2, 0)
        WclapParameters.apply(project, uuid, 2, 0.2, 0)
        subscription.terminate()
        WclapParameters.apply(project, uuid, 3, 0.3, 0)
        expect(seen).toStrictEqual([1, 2])
    })

    it("tells the editor when reconcile removes the last touched parameter", async () => {
        const {project, uuid} = await setup(2)
        WclapParameters.apply(project, uuid, 1, 0.1, 0)
        const seen: Array<number> = []
        const subscription = WclapParameters.subscribeTouched(uuid, paramId => seen.push(paramId))
        WclapParameters.reconcile(project, uuid, [info(2)])
        subscription.terminate()
        expect(seen).toStrictEqual([-1])
    })
})
