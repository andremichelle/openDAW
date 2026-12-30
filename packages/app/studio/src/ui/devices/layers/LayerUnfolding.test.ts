import {describe, expect, it, vi} from "vitest"
import {Option, Terminable, UUID} from "@opendaw/lib-std"
import {AudioCompositeAdapter, DeviceBoxAdapter, DeviceHost, Devices, InstrumentFactories, ProjectSkeleton} from "@opendaw/studio-adapters"
import type {Project} from "@opendaw/studio-core"
import {LayerUnfolding} from "./LayerUnfolding"

vi.hoisted(() => {
    if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
})

const sampleManager = () => ({
    getOrCreate: (uuid: UUID.Bytes) => ({
        get data() {return Option.None}, get peaks() {return Option.None}, get uuid() {return uuid},
        get state() {return {type: "idle"} as const}, invalidate() {}, subscribe: () => Terminable.Empty
    }), record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
})

const setup = async () => {
    const {Project, EffectFactories: {AudioNamed}} = await import("@opendaw/studio-core")
    const project: Project = Project.fromSkeleton({
        audioContext: undefined, audioWorklets: undefined, sampleManager: sampleManager(),
        soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
    } as never, ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}))
    const {audioUnitBox} = project.editing.modify(() => project.api.createInstrument(InstrumentFactories.Vaporisateur)).unwrap()
    const host = project.boxAdapters.adapterFor(audioUnitBox, Devices.isHost)
    const field = DeviceHost.chainFieldOf(host, "audio").unwrap()
    const [bands, _delay, stereo] = project.editing.modify(() =>
        [AudioNamed.FrequencySplit, AudioNamed.Delay, AudioNamed.StereoComposite]
            .map((factory, index) => project.api.insertEffect(field, factory, index))).unwrap()
        .map(box => project.boxAdapters.adapterFor(box, Devices.isAny))
    const shown = (unfolding: LayerUnfolding): ReadonlyArray<DeviceBoxAdapter> => unfolding.unfoldedOf(host)
    return {project, AudioNamed, host, bands, stereo, shown}
}

describe("LayerUnfolding", () => {
    it("keeps several splits of a chain unfolded", async () => {
        const {bands, stereo, shown} = await setup()
        const unfolding = new LayerUnfolding()
        expect(shown(unfolding)).toEqual([])
        unfolding.toggle(stereo)
        unfolding.toggle(bands)
        expect(shown(unfolding)).toEqual([bands, stereo])
        unfolding.toggle(bands)
        expect(shown(unfolding)).toEqual([stereo])
        expect(unfolding.isUnfolded(bands)).toBe(false)
        unfolding.toggle(stereo)
        expect(shown(unfolding)).toEqual([])
    })

    it("keeps a nested split unfolded on its own", async () => {
        const {project, AudioNamed, bands, shown} = await setup()
        const cell = project.boxAdapters.adapterFor(bands.box, AudioCompositeAdapter).entries.adapters()[0]
        const nested = project.boxAdapters.adapterFor(project.editing.modify(() =>
            project.api.insertEffect(cell.box.audioEffects, AudioNamed.MidSideComposite, 0)).unwrap(), Devices.isAny)
        const unfolding = new LayerUnfolding()
        unfolding.toggle(nested)
        expect(shown(unfolding)).toEqual([])
        expect(unfolding.unfoldedOf(cell)).toEqual([nested])
        unfolding.toggle(bands)
        unfolding.toggle(bands)
        expect(unfolding.unfoldedOf(cell)).toEqual([nested])
    })

    it("shows nothing for a deleted split until it is back", async () => {
        const {project, bands, stereo, shown} = await setup()
        const unfolding = new LayerUnfolding()
        unfolding.toggle(bands)
        unfolding.toggle(stereo)
        project.editing.modify(() => bands.box.delete())
        expect(shown(unfolding)).toEqual([stereo])
        project.editing.undo()
        expect(shown(unfolding).map(({uuid}) => uuid)).toEqual([bands.uuid, stereo.uuid])
    })
})
