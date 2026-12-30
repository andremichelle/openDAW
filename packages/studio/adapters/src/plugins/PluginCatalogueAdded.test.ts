import {describe, expect, it} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {BoxGraph, SchemaRegistry} from "@opendaw/lib-box"
import {readFileSync} from "node:fs"
import * as path from "node:path"
import {PluginCatalogue} from "./PluginCatalogue"
import {PluginManifests} from "./PluginManifests"
import {PluginDevices} from "./PluginDevices"
import {PluginDeviceKey} from "./PluginDeviceKey"

// a plugin from outside as the studio holds it after PluginPackages.install: its manifest with the schema copies
const schema = JSON.parse(readFileSync(path.resolve(__dirname,
    "../../../plugin-kit/template/schema.json"), "utf8").replaceAll("__ID__", "acme.gain").replaceAll("__KEY__", "Gain"))[0]
const source = {
    id: "acme.gain", key: "Gain", version: "1.0.0", kind: "audio-effect", name: "Gain", icon: "Waveform", brief: "Gain",
    description: "Changes the level", manual: "", tags: ["utility"], boxType: "acme.gain:GainDeviceBox",
    module: "acme_gain.wasm", schema, create: {gain: 6}
}
const manifest = PluginManifests.parse(source)

describe("PluginCatalogue added plugins", () => {
    it("keeps the license its plugin.json names, and none without one", () => {
        expect(PluginManifests.parse({...source, license: "MIT"}).license).toBe("MIT")
        expect("license" in manifest).toBe(false)
        expect(() => PluginManifests.parse({...source, license: 1})).toThrow(/'license' must be a string/)
    })
    it("lists an added plugin once and finds it by box type", () => {
        SchemaRegistry.register(manifest.schema ?? schema)
        PluginCatalogue.add(manifest, source)
        PluginCatalogue.add(manifest, source)
        expect(PluginCatalogue.added.filter(({id}) => id === "acme.gain").length).toBe(1)
        expect(PluginCatalogue.byBoxType("acme.gain:GainDeviceBox").map(({id}) => id).unwrapOrNull()).toBe("acme.gain")
        expect(PluginCatalogue.byKey("Gain").isEmpty()).toBe(true)
    })
    it("installs the added plugins in another scope from their JSON, the same JSON again changes nothing", () => {
        const json = PluginCatalogue.addedJson()
        PluginCatalogue.installAdded(json)
        PluginCatalogue.installAdded(json)
        expect(PluginCatalogue.added.filter(({id}) => id === "acme.gain").length).toBe(1)
        expect(SchemaRegistry.find("acme.gain:GainDeviceBox").nonEmpty()).toBe(true)
        expect(() => PluginCatalogue.installAdded("{}")).toThrow(/list of manifests/)
    })
    it("knows the device of a version only a project uses, new devices do not get it", () => {
        const build = UUID.toString(UUID.generate())
        const removed = PluginManifests.withBuild(JSON.parse(JSON.stringify(source).replaceAll("acme.gain", "acme.removed")), build)
        const parsed = PluginManifests.parse(removed)
        SchemaRegistry.register(parsed.schema ?? schema)
        PluginCatalogue.add(parsed, removed, false)
        const graph = new BoxGraph()
        graph.beginTransaction()
        const device = PluginDevices.createEffect(graph, parsed.boxType, UUID.generate(), () => {})
        graph.endTransaction()
        expect(PluginCatalogue.added.some(({id}) => id === "acme.removed")).toBe(false)
        const key = PluginDeviceKey.ofBox(device).unwrap("key")
        expect(key).toBe("plugin:acme.removed")
        expect(PluginDeviceKey.nameOf(key)).toBe("Gain")
    })
    it("creates its device with the values of its manifest", () => {
        const graph = new BoxGraph()
        graph.beginTransaction()
        const device = PluginDevices.createEffect(graph, "acme.gain:GainDeviceBox", UUID.generate(), box => {
            PluginDevices.applyCreate(box, PluginCatalogue.byBoxType(box.name).unwrap("manifest").create ?? {}, {})
        })
        graph.endTransaction()
        expect(device.name).toBe("acme.gain:GainDeviceBox")
    })
})
