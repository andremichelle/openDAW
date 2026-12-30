// @vitest-environment jsdom
import {readFileSync} from "node:fs"
import * as path from "node:path"
import {describe, expect, it, vi} from "vitest"
import type {PresetMeta} from "@opendaw/studio-core"
import type {OdplugIndexEntry} from "@/opendaw-api/OdplugIndex"

vi.hoisted(() => {
    if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
})

vi.mock("@opendaw/lib-dom", async original => {
    const module = await original<typeof import("@opendaw/lib-dom")>()
    return {...module, Html: {...module.Html, adoptStyleSheet: () => "style"}}
})

const shared: OdplugIndexEntry = {
    uuid: "0cb46aca-8392-4f79-80cb-3821bf32de4c", id: "acme.radar", name: "Radar", version: "1.1.0", kind: "instrument",
    vendor: "Ana", size: 100, url: "https://opendaw.community/@ana/plugins/radar", description: "", license: "MIT", supersedes: []
}

const rack: PresetMeta = {
    uuid: "640a9318-9e11-4b34-b791-317fc5a30dab", name: "Radar Rack", description: "", created: 1, modified: 1,
    category: "audio-unit", instrument: "Vaporisateur", download: {samples: [], soundfonts: [], plugins: ["acme.radar"], size: 0}
}

const install = async () => {
    const {PluginCatalogue, PluginManifests} = await import("@opendaw/studio-adapters")
    const {SchemaRegistry} = await import("@opendaw/lib-box")
    const template = readFileSync(path.resolve(__dirname, "../../../../../studio/plugin-kit/template/schema.json"), "utf8")
    const [schema] = JSON.parse(template.replaceAll("__ID__", "acme.radar").replaceAll("__KEY__", "Radar"))
    const {"2": _index, ...fields} = schema.class.fields
    schema.class.fields = {...fields, "1": {...fields["1"], pointerType: "InstrumentHost"}, "2": {type: "string", name: "label"},
        "3": {type: "string", name: "icon"}}
    schema.tags = {type: "device", "device-type": "instrument", content: "notes"}
    const source = {
        id: "acme.radar", key: "Radar", version: "1.0.0", kind: "instrument", name: "Radar", icon: "Piano", brief: "", description: "",
        license: "MIT", manual: "", tags: [], boxType: schema.class.name, module: "radar.wasm", schema
    }
    const manifest = PluginManifests.parse(source)
    SchemaRegistry.register(manifest.schema ?? schema)
    PluginCatalogue.add(manifest, source)
}

describe("DeviceCatalog", () => {
    it("lists an installed odPlug once, with its version, its license and the author the Community names", async () => {
        const {DeviceCatalog} = await import("./DeviceCatalog")
        const listed = (odplugs: ReadonlyArray<OdplugIndexEntry>, published: ReadonlyArray<OdplugIndexEntry>) =>
            DeviceCatalog.entriesFor({type: "new-instrument"} as never,
                {presets: [], communityScripts: [], wclaps: [], soundfonts: [], odplugs, published})
                .filter(({name}) => name === "Radar")
                .map(({kind, facts}) => ({kind, facts: facts.map(({label, value}) => `${label} ${value}`)}))
        expect(listed([shared], [shared])).toEqual([
            {kind: "community-plugin", facts: ["Author Ana", "Version 1.1.0", "License MIT", expect.stringMatching(/^Size/)]}
        ])
        // a preset that plays it waits for Load while it is missing
        const downloadOf = () => DeviceCatalog.entriesFor({type: "new-instrument"} as never,
            {presets: [{...rack, source: "community"}], communityScripts: [], wclaps: [], soundfonts: [], odplugs: [], published: []})
            .find(({name}) => name === "Radar Rack")?.download
        expect(await downloadOf()?.unwrap().stored()).toBe(false)
        await install()
        expect(downloadOf()?.isEmpty()).toBe(true)
        // just installed by a pick in the open browser
        expect(listed([shared], [shared]).map(({kind}) => kind)).toEqual(["community-plugin"])
        expect(listed([], [shared])).toEqual([{kind: "device", facts: ["Author Ana", "Version 1.0.0", "License MIT"]}])
        // offline, or not on the Community
        expect(listed([], [])).toEqual([{kind: "device", facts: ["Version 1.0.0", "License MIT"]}])
    }, 30_000) // it loads much of the studio
})
