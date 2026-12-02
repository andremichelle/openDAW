import {describe, expect, it} from "vitest"
import {Option, Terminable, UUID} from "@opendaw/lib-std"
import {WclapDeviceBox, WclapParameterBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton} from "@opendaw/studio-adapters"
import type {ProjectEnv} from "../project/ProjectEnv"
import {EffectFactories} from "../EffectFactories"
import {WclapParameters} from "./WclapParameters"
import {WclapStates} from "./WclapStates"

// The parameter boxes mirror what the loaded plugin reports. An undo (here of a preset load: the plugin's new
// state) must not delete them: the plugin stays loaded and reports its parameters only when it loads again.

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

describe("WebCLAP parameters and the undo history", () => {
    it("an undo after the plugin reported its parameters keeps them", async () => {
        const {Project} = await import("../project/Project")
        const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
        const project = Project.fromSkeleton(createEnv(), skeleton)
        const device = project.editing.modify(() => EffectFactories.AudioNamed.Wclap
            .create(project, skeleton.mandatoryBoxes.primaryAudioUnitBox.audioEffects, 0) as WclapDeviceBox).unwrap()
        project.editing.modify(() => {
            device.url.setValue("opfs:plugin")
            device.clapId.setValue("com.example.plugin")
        })
        const uuid = UUID.toString(device.address.uuid)
        WclapParameters.reconcile(project, uuid,
            [{id: 1, name: "Cutoff", module: "", min: 0, max: 1, defaultValue: 0, value: 0.5, flags: 1}])
        WclapStates.store(project, uuid, new Uint8Array([1, 2, 3]).buffer)
        project.editing.undo()
        expect(device.parameters.pointerHub.incoming().length).toBe(1)
        expect(device.state.getValue()).toBe("") // the preset load itself is undone
    })
})

describe("WebCLAP state bytes and the undo history", () => {
    const setup = async () => {
        const {Project} = await import("../project/Project")
        const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
        const project = Project.fromSkeleton(createEnv(), skeleton)
        const device = project.editing.modify(() => EffectFactories.AudioNamed.Wclap
            .create(project, skeleton.mandatoryBoxes.primaryAudioUnitBox.audioEffects, 0) as WclapDeviceBox).unwrap()
        project.editing.modify(() => {
            device.url.setValue("opfs:plugin")
            device.clapId.setValue("com.example.plugin")
            device.state.setValue(btoa(String.fromCharCode(9, 9)))
        })
        return {project, device, uuid: UUID.toString(device.address.uuid)}
    }

    it("a save writes the bytes and clears the legacy string, an undo restores both", async () => {
        const {project, device, uuid} = await setup()
        WclapStates.store(project, uuid, new Uint8Array([1, 2, 3]).buffer)
        expect(Array.from(device.pluginState.getValue())).toStrictEqual([1, 2, 3])
        expect(device.state.getValue()).toBe("")
        project.editing.undo()
        expect(device.pluginState.getValue().length).toBe(0)
        expect(device.state.getValue()).toBe(btoa(String.fromCharCode(9, 9)))
        expect(device.url.getValue()).toBe("opfs:plugin")
    })

    it("an undoable save (the plugin's own change) is a step of its own: an undo takes back that save only", async () => {
        const {project, device, uuid} = await setup()
        WclapStates.store(project, uuid, new Uint8Array([1]).buffer, "own")
        WclapStates.store(project, uuid, new Uint8Array([2]).buffer, "own")
        project.editing.undo()
        expect(Array.from(device.pluginState.getValue())).toStrictEqual([1])
        project.editing.undo()
        expect(device.pluginState.getValue().length).toBe(0)
        project.editing.redo()
        project.editing.redo()
        expect(Array.from(device.pluginState.getValue())).toStrictEqual([2])
    })

    it("a redo restores the saved bytes", async () => {
        const {project, device, uuid} = await setup()
        WclapStates.store(project, uuid, new Uint8Array([4, 5]).buffer)
        project.editing.undo()
        project.editing.redo()
        expect(Array.from(device.pluginState.getValue())).toStrictEqual([4, 5])
        expect(device.state.getValue()).toBe("")
    })
})

// A pattern drawn, a knob turned in the plugin's window, another pattern drawn: three undo steps. The save after the
// knob joins the knob's step, else an undo of the second pattern would hand the plugin the knob's old value.
describe("WebCLAP edits in the plugin's window and the undo history", () => {
    const setup = async () => {
        const {Project} = await import("../project/Project")
        const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
        const project = Project.fromSkeleton(createEnv(), skeleton)
        const device = project.editing.modify(() => EffectFactories.AudioNamed.Wclap
            .create(project, skeleton.mandatoryBoxes.primaryAudioUnitBox.audioEffects, 0) as WclapDeviceBox).unwrap()
        project.editing.modify(() => {
            device.url.setValue("opfs:plugin")
            device.clapId.setValue("com.example.plugin")
        })
        const uuid = UUID.toString(device.address.uuid)
        WclapParameters.reconcile(project, uuid,
            [{id: 1, name: "Grain", module: "", min: 0, max: 1, defaultValue: 0, value: 0.5, flags: 1}])
        const param = () => (device.parameters.pointerHub.incoming()[0].box as WclapParameterBox).value.getValue()
        const blob = () => Array.from(device.pluginState.getValue())
        return {project, uuid, param, blob, device}
    }

    it("a drag is one step, the save after it joins that step", async () => {
        const {project, uuid, param, blob} = await setup()
        WclapStates.store(project, uuid, new Uint8Array([1]).buffer, "own")
        WclapParameters.apply(project, uuid, 1, 0, 1)
        WclapParameters.apply(project, uuid, 1, 0.625, 0)
        WclapParameters.apply(project, uuid, 1, 0.75, 0)
        WclapParameters.apply(project, uuid, 1, 0, 2)
        WclapStates.store(project, uuid, new Uint8Array([2]).buffer, "params")
        WclapStates.store(project, uuid, new Uint8Array([3]).buffer, "own")
        project.editing.undo()
        expect(blob()).toStrictEqual([2])
        expect(param()).toBe(0.75)
        project.editing.undo()
        expect(blob()).toStrictEqual([1])
        expect(param()).toBe(0.5)
        project.editing.undo()
        expect(blob()).toStrictEqual([])
        project.editing.redo()
        project.editing.redo()
        expect(blob()).toStrictEqual([2])
        expect(param()).toBe(0.75)
    })

    it("a preset loaded in the plugin's window (#588) is one step with the save after it, an undo restores every value", async () => {
        const {project, uuid, blob, device} = await setup()
        WclapParameters.reconcile(project, uuid, [
            {id: 1, name: "Grain", module: "", min: 0, max: 1, defaultValue: 0, value: 0.5, flags: 1},
            {id: 2, name: "Pitch", module: "", min: 0, max: 1, defaultValue: 0, value: 0.25, flags: 1}])
        const value = (id: number) => device.parameters.pointerHub.incoming()
            .map(({box}) => box).filter((box): box is WclapParameterBox => box instanceof WclapParameterBox)
            .find(box => box.clapId.getValue() === id)?.value.getValue()
        WclapStates.store(project, uuid, new Uint8Array([1]).buffer, "own")
        WclapParameters.apply(project, uuid, 1, 0, 1)
        WclapParameters.apply(project, uuid, 2, 0, 1)
        WclapParameters.apply(project, uuid, 1, 0.75, 0)
        WclapParameters.apply(project, uuid, 2, 0.5, 0)
        WclapParameters.apply(project, uuid, 1, 0, 2)
        WclapParameters.apply(project, uuid, 2, 0, 2)
        WclapStates.store(project, uuid, new Uint8Array([2]).buffer, "params")
        expect([value(1), value(2)]).toStrictEqual([0.75, 0.5])
        project.editing.undo()
        expect(blob()).toStrictEqual([1])
        expect([value(1), value(2)]).toStrictEqual([0.5, 0.25])
        project.editing.redo()
        expect(blob()).toStrictEqual([2])
        expect([value(1), value(2)]).toStrictEqual([0.75, 0.5])
    })

    it("a save in the middle of a drag (the studio saves 250 ms after a page message) keeps the drag one step", async () => {
        const {project, uuid, param, blob} = await setup()
        WclapStates.store(project, uuid, new Uint8Array([1]).buffer, "own")
        WclapParameters.apply(project, uuid, 1, 0, 1)
        WclapParameters.apply(project, uuid, 1, 0.625, 0)
        WclapStates.store(project, uuid, new Uint8Array([2]).buffer, "params")
        WclapParameters.apply(project, uuid, 1, 0.75, 0)
        WclapParameters.apply(project, uuid, 1, 0, 2)
        WclapStates.store(project, uuid, new Uint8Array([3]).buffer, "params")
        WclapStates.store(project, uuid, new Uint8Array([4]).buffer, "own")
        project.editing.undo()
        expect(blob()).toStrictEqual([3])
        expect(param()).toBe(0.75)
        project.editing.undo()
        expect(blob()).toStrictEqual([1])
        expect(param()).toBe(0.5)
        project.editing.undo()
        expect(blob()).toStrictEqual([])
    })

    it("an edit the studio's save already caught (no change at its end) is still a step of its own", async () => {
        const {project, uuid, param, blob} = await setup()
        WclapStates.store(project, uuid, new Uint8Array([1]).buffer, "own")
        WclapStates.store(project, uuid, new Uint8Array([2]).buffer, "other") // 250 ms into a drawing drag
        WclapStates.store(project, uuid, new Uint8Array([2]).buffer, "own") // the drawing's end, same bytes
        WclapParameters.apply(project, uuid, 1, 0, 1)
        WclapParameters.apply(project, uuid, 1, 0.75, 0)
        WclapParameters.apply(project, uuid, 1, 0, 2)
        WclapStates.store(project, uuid, new Uint8Array([3]).buffer, "params")
        WclapStates.store(project, uuid, new Uint8Array([4]).buffer, "own")
        project.editing.undo()
        expect(blob()).toStrictEqual([3])
        project.editing.undo()
        expect(param()).toBe(0.5)
        expect(blob()).toStrictEqual([2])
        project.editing.undo()
        expect(blob()).toStrictEqual([1])
    })

    it("a change without a gesture is a step of its own", async () => {
        const {project, uuid, param, blob} = await setup()
        WclapStates.store(project, uuid, new Uint8Array([1]).buffer, "own")
        WclapParameters.apply(project, uuid, 1, 0.25, 0)
        WclapStates.store(project, uuid, new Uint8Array([2]).buffer, "params")
        WclapStates.store(project, uuid, new Uint8Array([3]).buffer, "own")
        project.editing.undo()
        expect(param()).toBe(0.25)
        expect(blob()).toStrictEqual([2])
        project.editing.undo()
        expect(param()).toBe(0.5)
        expect(blob()).toStrictEqual([1])
    })
})

// Update (WclapDeviceEditor.useCloud -> select) swaps url and clapId in one marked step and keeps the blob, the new
// build then saves its own format unmarked. An older build must never be handed a blob only the newer one wrote.
describe("WebCLAP Update and the undo history", () => {
    const Old = "opfs:old-build"
    const New = "opfs:new-build"
    const OldBlob = [1, 1]
    const NewBlob = [2, 2, 2]
    const setup = async () => {
        const {Project} = await import("../project/Project")
        const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
        const project = Project.fromSkeleton(createEnv(), skeleton)
        const device = project.editing.modify(() => EffectFactories.AudioNamed.Wclap
            .create(project, skeleton.mandatoryBoxes.primaryAudioUnitBox.audioEffects, 0) as WclapDeviceBox).unwrap()
        project.editing.modify(() => {
            device.url.setValue(Old)
            device.clapId.setValue("com.example.plugin")
        })
        const uuid = UUID.toString(device.address.uuid)
        WclapStates.store(project, uuid, new Int8Array(OldBlob).buffer)
        project.editing.modify(() => device.label.setValue("saved by the old build"))
        const update = (): void => {
            project.editing.modify(() => {
                device.url.setValue(New)
                device.clapId.setValue("com.example.plugin")
            })
            WclapStates.store(project, uuid, new Int8Array(NewBlob).buffer)
        }
        const blob = (): ReadonlyArray<number> => Array.from(device.pluginState.getValue())
        // the invariant: whenever the device names the old build, it holds the old build's blob
        const expectNoNewBlobOnOldBuild = (): void => {
            if (device.url.getValue() === Old) {expect(blob()).toStrictEqual(OldBlob)}
        }
        return {project, device, update, blob, expectNoNewBlobOnOldBuild}
    }

    it("the first undo reverts the new build's save, the second the Update", async () => {
        const {project, device, update, blob, expectNoNewBlobOnOldBuild} = await setup()
        update()
        expect(device.url.getValue()).toBe(New)
        expect(blob()).toStrictEqual(NewBlob)
        project.editing.undo()
        expect(device.url.getValue()).toBe(New)
        expect(blob()).toStrictEqual(OldBlob)
        project.editing.undo()
        expect(device.url.getValue()).toBe(Old)
        expectNoNewBlobOnOldBuild()
    })

    it("an edit after the Update takes the new build's save into its own step", async () => {
        const {project, device, update, blob, expectNoNewBlobOnOldBuild} = await setup()
        update()
        project.editing.modify(() => device.label.setValue("edited after the update"))
        project.editing.undo()
        expect(device.label.getValue()).toBe("saved by the old build")
        expect(device.url.getValue()).toBe(New)
        expect(blob()).toStrictEqual(OldBlob)
        project.editing.undo()
        expect(device.url.getValue()).toBe(Old)
        expectNoNewBlobOnOldBuild()
    })

    it("a redo of both steps brings back the new build with its blob", async () => {
        const {project, device, update, blob, expectNoNewBlobOnOldBuild} = await setup()
        update()
        project.editing.undo()
        project.editing.undo()
        expectNoNewBlobOnOldBuild()
        project.editing.redo()
        expect(device.url.getValue()).toBe(New)
        expect(blob()).toStrictEqual(OldBlob)
        project.editing.redo()
        expect(device.url.getValue()).toBe(New)
        expect(blob()).toStrictEqual(NewBlob)
    })
})

// a save posted by the engine before it saw the device's new url or clapId arrives after the change
describe("WebCLAP late saves", () => {
    const setup = async () => {
        const {Project} = await import("../project/Project")
        const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
        const project = Project.fromSkeleton(createEnv(), skeleton)
        const device = project.editing.modify(() => EffectFactories.AudioNamed.Wclap
            .create(project, skeleton.mandatoryBoxes.primaryAudioUnitBox.audioEffects, 0) as WclapDeviceBox).unwrap()
        project.editing.modify(() => {
            device.url.setValue("opfs:new-build")
            device.clapId.setValue("com.example.plugin")
        })
        WclapStates.storeFrom(project, UUID.toString(device.address.uuid), new Int8Array([1, 1]).buffer,
            "opfs:new-build", "com.example.plugin")
        return {project, device, uuid: UUID.toString(device.address.uuid)}
    }

    it("a save from the new build after the undo of the Update is dropped", async () => {
        const {project, device, uuid} = await setup()
        project.editing.modify(() => device.url.setValue("opfs:old-build"))
        WclapStates.storeFrom(project, uuid, new Int8Array([2, 2, 2]).buffer, "opfs:new-build", "com.example.plugin")
        expect(Array.from(device.pluginState.getValue())).toStrictEqual([1, 1])
    })

    it("a save from another plugin of the same bundle is dropped", async () => {
        const {project, device, uuid} = await setup()
        project.editing.modify(() => device.clapId.setValue("com.example.other"))
        WclapStates.storeFrom(project, uuid, new Int8Array([3]).buffer, "opfs:new-build", "com.example.plugin")
        expect(Array.from(device.pluginState.getValue())).toStrictEqual([1, 1])
    })

    it("a save from the plugin the device names is stored", async () => {
        const {device, project, uuid} = await setup()
        WclapStates.storeFrom(project, uuid, new Int8Array([4]).buffer, "opfs:new-build", "com.example.plugin")
        expect(Array.from(device.pluginState.getValue())).toStrictEqual([4])
    })
})

// every pick in the device editor (cloud, community, local, import, Update) goes through WclapStates.select
describe("WebCLAP plugin switch", () => {
    const setup = async () => {
        const {Project} = await import("../project/Project")
        const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
        const project = Project.fromSkeleton(createEnv(), skeleton)
        const device = project.editing.modify(() => EffectFactories.AudioNamed.Wclap
            .create(project, skeleton.mandatoryBoxes.primaryAudioUnitBox.audioEffects, 0) as WclapDeviceBox).unwrap()
        project.editing.modify(() => {
            device.url.setValue("opfs:surge")
            device.clapId.setValue("org.surge-synth-team.surge-xt")
        })
        WclapStates.store(project, UUID.toString(device.address.uuid), new Int8Array([7, 7]).buffer)
        project.editing.modify(() => device.label.setValue("Surge XT"))
        return {project, device}
    }

    it("another plugin starts without the previous plugin's state, an undo brings it back", async () => {
        const {project, device} = await setup()
        project.editing.modify(() => WclapStates.select(device, "opfs:obxf", "org.surge-synth-team.ob-xf"))
        expect(device.pluginState.getValue().length).toBe(0)
        project.editing.undo()
        expect(device.clapId.getValue()).toBe("org.surge-synth-team.surge-xt")
        expect(Array.from(device.pluginState.getValue())).toStrictEqual([7, 7])
    })

    it("another plugin of the same bundle starts without the state", async () => {
        const {project, device} = await setup()
        project.editing.modify(() => WclapStates.select(device, "opfs:surge", "org.surge-synth-team.surge-xt-fx"))
        expect(device.pluginState.getValue().length).toBe(0)
    })

    it("another build of the same plugin keeps the state", async () => {
        const {project, device} = await setup()
        project.editing.modify(() => WclapStates.select(device, "opfs:surge-newer", "org.surge-synth-team.surge-xt"))
        expect(device.url.getValue()).toBe("opfs:surge-newer")
        expect(Array.from(device.pluginState.getValue())).toStrictEqual([7, 7])
    })

    it("another plugin also drops a legacy base64 state", async () => {
        const {project, device} = await setup()
        project.editing.modify(() => device.state.setValue(btoa(String.fromCharCode(9, 9))))
        project.editing.modify(() => WclapStates.select(device, "opfs:obxf", "org.surge-synth-team.ob-xf"))
        expect(device.state.getValue()).toBe("")
    })
})
