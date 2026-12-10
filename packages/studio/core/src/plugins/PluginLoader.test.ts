// @vitest-environment node
// A plugin loads once per session when it first appears, its steps in order (plans/opendaw-plugins.md, decision 14),
// and a plugin box entering a project without its plugin loaded starts the load (decision 17).
import {describe, expect, it} from "vitest"
import {Errors, Option, Terminable, UUID} from "@opendaw/lib-std"
import {BoxGraph} from "@opendaw/lib-box"
import {PluginDevices, ProjectSkeleton} from "@opendaw/studio-adapters"
import type {ProjectEnv} from "../project/ProjectEnv"
import {PluginLoader} from "./PluginLoader"
import {PluginPackage} from "./PluginPackage"
import {PluginPackages} from "./PluginPackages"

await PluginPackages.serve("https://studio.test/plugins")

const withSteps = async (steps: ReadonlyArray<(plugin: PluginPackage) => Promise<void>>, test: () => Promise<void>) => {
    const registered: ReadonlyArray<Terminable> = steps.map(PluginLoader.addStep)
    try {
        await test()
    } finally {
        registered.forEach(step => step.terminate())
    }
}

describe("PluginLoader", () => {
    it("finds the plugins of box names, a device box or a plugin's other box type", () => {
        expect(PluginLoader.idsOf(["FoldDeviceBox", "WaveshaperDeviceBox", "FoldDeviceBox", "TapeDeviceBox"]))
            .toEqual(["opendaw.fold", "opendaw.waveshaper"])
        expect(PluginLoader.idsOf([])).toEqual([])
    })
    it("loads a plugin once, running the steps in order, and tells who waits", async () => {
        const order: Array<string> = []
        const notified: Array<string> = []
        const subscription = PluginLoader.subscribe(id => notified.push(id))
        await withSteps([
            async ({manifest}) => {order.push(`dsp ${manifest.module}`)},
            async ({manifest}) => {order.push(`editor ${manifest.editor}`)}
        ], async () => {
            expect(PluginLoader.isLoaded("opendaw.fold")).toBe(false)
            const [first, second] = await Promise.all([PluginLoader.load("opendaw.fold"), PluginLoader.load("opendaw.fold")])
            expect(first).toBe(second)
            await PluginLoader.ensure(["opendaw.fold", "opendaw.fold"])
            expect(order).toEqual(["dsp device_fold.wasm", "editor editor.js"])
            expect(PluginLoader.isLoaded("opendaw.fold")).toBe(true)
            expect(notified).toEqual(["opendaw.fold"])
        })
        subscription.terminate()
    })
    it("tries a failed load again and refuses an unknown plugin", async () => {
        const attempts = {count: 0}
        await withSteps([async () => {
            attempts.count++
            if (attempts.count === 1) {throw new Error("offline")}
        }], async () => {
            await expect(PluginLoader.load("opendaw.waveshaper")).rejects.toThrow(/offline/)
            expect(PluginLoader.isLoaded("opendaw.waveshaper")).toBe(false)
            await PluginLoader.load("opendaw.waveshaper")
            expect(PluginLoader.isLoaded("opendaw.waveshaper")).toBe(true)
            expect(attempts.count).toBe(2)
        })
        await expect(PluginLoader.load("acme.none")).rejects.toThrow(/No plugin 'acme.none' is known/)
        PluginLoader.forget("opendaw.waveshaper")
        expect(PluginLoader.isLoaded("opendaw.waveshaper")).toBe(false)
    })
    // live error 1402: a lost connection while a plugin loads is a warning for the user, never a reported error
    it("turns a lost connection into a warning and loads on the next try", async () => {
        const attempts = {count: 0}
        await withSteps([async () => {
            attempts.count++
            if (attempts.count === 1) {throw new TypeError("Failed to fetch")}
        }], async () => {
            const error = await PluginLoader.load("opendaw.waveshaper").then(() => null, reason => reason)
            expect(error).toBeInstanceOf(Errors.Warning)
            expect(String(error.message)).toMatch(/Check your connection/)
            await PluginLoader.load("opendaw.waveshaper")
            expect(PluginLoader.isLoaded("opendaw.waveshaper")).toBe(true)
        })
        PluginLoader.forget("opendaw.waveshaper")
    })
    it("loads the plugins of a serialized graph", async () => {
        const graph = new BoxGraph(Option.None)
        graph.beginTransaction()
        PluginDevices.createEffect(graph, "WaveshaperDeviceBox", UUID.generate())
        graph.endTransaction()
        const loaded: Array<string> = []
        await withSteps([async ({manifest}) => {loaded.push(manifest.id)}], async () => {
            await PluginLoader.ensureForGraph(graph.toArrayBuffer())
        })
        expect(loaded).toEqual(["opendaw.waveshaper"])
        expect(PluginLoader.isLoaded("opendaw.waveshaper")).toBe(true)
        PluginLoader.forget("opendaw.waveshaper")
    })
    it("starts the load of a plugin box that enters a project", async () => {
        const {Project} = await import("../project/Project")
        const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
        const project = Project.fromSkeleton({audioContext: {sampleRate: 48_000}} as unknown as ProjectEnv, skeleton)
        const loaded: Array<string> = []
        await withSteps([async ({manifest}) => {loaded.push(manifest.id)}], async () => {
            project.editing.modify(() => PluginDevices.createEffect(project.boxGraph, "WaveshaperDeviceBox", UUID.generate(),
                box => box.host.refer(skeleton.mandatoryBoxes.primaryAudioUnitBox.audioEffects)))
            await new Promise(resolve => PluginLoader.subscribe(resolve))
        })
        expect(loaded).toEqual(["opendaw.waveshaper"])
        project.terminate()
        PluginLoader.forget("opendaw.waveshaper")
    })
})
