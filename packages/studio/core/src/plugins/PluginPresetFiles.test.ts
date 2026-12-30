// @vitest-environment node
import {describe, expect, it} from "vitest"
import {archive, bufferOf, encodeJson, PackedFile} from "./PluginArchives.test-helper"
import {PluginLoader} from "./PluginLoader"
import {PluginPackages} from "./PluginPackages"
import {PluginPresetFiles} from "./PluginPresetFiles"

const plugin = (id: string, manifest: object, files: ReadonlyArray<PackedFile>): ArrayBuffer => bufferOf(archive([
    {
        path: "plugin.json", bytes: encodeJson({
            id, key: id, version: "1.0.0", kind: "audio-effect", name: id, icon: "Flask", brief: "b", description: "d", manual: "m",
            tags: [], boxType: `${id}:DeviceBox`, module: "dsp.wasm", ...manifest
        })
    },
    {
        path: "schema.json", bytes: encodeJson([{
            type: "box", tags: {type: "device", "device-type": "audio-effect"},
            class: {
                name: `${id}:DeviceBox`, fields: {
                    1: {type: "pointer", name: "host", pointerType: "AudioEffectHost", mandatory: true},
                    2: {type: "int32", name: "index", constraints: "index", unit: ""},
                    3: {type: "string", name: "label"},
                    4: {type: "boolean", name: "enabled", value: true},
                    5: {type: "boolean", name: "minimized", value: false},
                    10: {type: "float32", name: "depth", value: 0.5, constraints: "unipolar", unit: ""}
                }
            }
        }])
    },
    {path: "dsp.wasm", bytes: new Uint8Array([0, 97, 115, 109])}, ...files
]))
const presets = (name: string): PackedFile =>
    ({path: "presets.json", bytes: encodeJson({presets: [{name, values: {depth: 0.25}}]})})

const namesOf = (id: string): ReadonlyArray<string> =>
    PluginPresetFiles.of(PluginPackages.byId(id).unwrap(id).manifest.boxType).mapOr(file => file.presets.map(({name}) => name), [])

describe("PluginPresetFiles", () => {
    it("has the presets once the plugin is loaded, every version its own", async () => {
        await PluginPackages.install(plugin("acme.sounds", {presets: "presets.json"}, [presets("One")]))
        expect(namesOf("acme.sounds")).toEqual([])
        await PluginLoader.load("acme.sounds")
        expect(namesOf("acme.sounds")).toEqual(["One"])
        await PluginPackages.install(plugin("acme.sounds", {presets: "presets.json", version: "1.0.1"}, [presets("Two")]))
        await PluginLoader.load("acme.sounds")
        expect(namesOf("acme.sounds")).toEqual(["Two"])
        await PluginPackages.install(plugin("acme.sounds", {version: "1.0.2"}, []))
        await PluginLoader.load("acme.sounds")
        expect(namesOf("acme.sounds")).toEqual([])
    })
    it("loads a plugin whose presets cannot be read", async () => {
        await PluginPackages.install(plugin("acme.broken", {presets: "presets.json"}, [{path: "presets.json", bytes: encodeJson({})}]))
        await PluginLoader.load("acme.broken")
        expect(PluginLoader.isLoaded("acme.broken")).toBe(true)
        expect(namesOf("acme.broken")).toEqual([])
    })
    it("refuses a plugin whose file is missing, and has none for other devices", async () => {
        await expect(PluginPackages.install(plugin("acme.lost", {presets: "presets.json"}, []))).rejects.toThrow(/presets.json is not in the plugin/)
        expect(PluginPresetFiles.of("DelayDeviceBox").isEmpty()).toBe(true)
    })
})
