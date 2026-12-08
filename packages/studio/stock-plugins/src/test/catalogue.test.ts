import {describe, expect, it} from "vitest"
import {mkdtempSync, writeFileSync} from "node:fs"
import {tmpdir} from "node:os"
import * as path from "node:path"
import {Pointers} from "@opendaw/studio-enums"
import {Catalogue} from "../../scripts/catalogue"

describe("the stock catalogue", () => {
    it("reads every plugin of crates/stock-devices, sorted by id, Fold at 1.0.0", () => {
        const ids = Catalogue.readCatalogue().map(({id}) => String(id))
        expect(ids).toEqual([...ids].sort((left, right) => left.localeCompare(right)))
        expect(Catalogue.readCatalogue().find(({key}) => key === "Fold")?.version).toBe("1.0.0")
    })

    it("needs a version major.minor.patch for a plugin with a schema", () => {
        expect(() => Catalogue.checkVersion("ok.json", "1.0.0")).not.toThrow()
        expect(() => Catalogue.checkVersion("ok.json", "12.4.30")).not.toThrow()
        expect(() => Catalogue.checkVersion("v.json", undefined)).toThrow(/v.json: a plugin with a schema needs a version major.minor.patch, not 'undefined'/)
        expect(() => Catalogue.checkVersion("v.json", "1.0")).toThrow(/not '1.0'/)
        expect(() => Catalogue.checkVersion("v.json", 1)).toThrow(/not '1'/)
    })

    it("knows the pointer names, refuses unknown names and numbers, keeps every other list", () => {
        expect(() => Catalogue.checkPointers("test", {pointerType: "Automation", pointerRules: {accepts: ["Modulation", "MIDIControl"]}})).not.toThrow()
        expect(() => Catalogue.checkPointers("test.json", {pointerType: "NoSuchPointer"})).toThrow(/test.json: unknown pointer type 'NoSuchPointer'/)
        expect(() => Catalogue.checkPointers("test.json", {accepts: [Pointers.Automation]})).toThrow(/unknown pointer type '9'/)
        expect(() => Catalogue.checkPointers("test.json", {parameter: {labels: ["2x", "4x"]}})).not.toThrow()
    })

    it("refuses two plugins with the same id, key, box type or module", () => {
        const plugin = (file: string, id: string, key: string) => ({file, manifest: {id, key, boxType: `${key}Box`, module: `${key}.wasm`}})
        expect(() => Catalogue.checkUnique([plugin("a.json", "a", "A"), plugin("b.json", "b", "B")])).not.toThrow()
        expect(() => Catalogue.checkUnique([plugin("a.json", "a", "A"), plugin("b.json", "a", "B")])).toThrow(/b.json: duplicate id 'a'/)
        expect(() => Catalogue.checkUnique([plugin("a.json", "a", "A"), plugin("b.json", "b", "A")])).toThrow(/b.json: duplicate key 'A'/)
    })

    it("copies a schema.json next to its plugin.json: the device box and the plugin's other boxes", () => {
        const folder = mkdtempSync(path.join(tmpdir(), "stock-plugin-"))
        const manifest = path.join(folder, "plugin.json")
        const box = (name: string) => ({
            type: "box", class: {name, fields: {1: {type: "pointer", name: "host", pointerType: "AudioEffectHost", mandatory: true}}}
        })
        const write = (value: unknown) => writeFileSync(path.join(folder, "schema.json"), JSON.stringify(value))
        expect(Catalogue.schemasOf(manifest, "TestDeviceBox")).toBeUndefined()
        write([box("TestDeviceBox")])
        const single = Catalogue.schemasOf(manifest, "TestDeviceBox")
        expect(JSON.stringify(single?.schema)).toContain(`"pointerType":"AudioEffectHost"`)
        expect(single?.boxes).toEqual([])
        write([box("TestLaneBox"), box("TestDeviceBox")])
        const both = Catalogue.schemasOf(manifest, "TestDeviceBox")
        expect(Reflect.get(Object(both?.schema).class, "name")).toBe("TestDeviceBox")
        expect(both?.boxes.map(each => Reflect.get(Object(each).class, "name"))).toEqual(["TestLaneBox"])
        expect(() => Catalogue.schemasOf(manifest, "OtherDeviceBox")).toThrow(/declares no 'OtherDeviceBox', the manifest's box type/)
        write(box("TestDeviceBox"))
        expect(() => Catalogue.schemasOf(manifest, "TestDeviceBox")).toThrow(/must be a list of box schemas/)
        write([])
        expect(() => Catalogue.schemasOf(manifest, "TestDeviceBox")).toThrow(/must be a list of box schemas/)
        write([{type: "box"}])
        expect(() => Catalogue.schemasOf(manifest, "TestDeviceBox")).toThrow(/box 0 has no class name/)
        write([box("TestDeviceBox"), box("TestDeviceBox")])
        expect(() => Catalogue.schemasOf(manifest, "TestDeviceBox")).toThrow(/declares 'TestDeviceBox' twice/)
    })

    it("checks a manifest's kind and worker modules", () => {
        expect(() => Catalogue.checkManifest("ok.json", {kind: "audio-effect", workers: ["convolver_worker.wasm"]})).not.toThrow()
        expect(() => Catalogue.checkManifest("ok.json", {kind: "instrument"})).not.toThrow()
        expect(() => Catalogue.checkManifest("kind.json", {kind: "utility"})).toThrow(/kind.json: unknown kind 'utility'/)
        expect(() => Catalogue.checkManifest("ok.json", {kind: "midi-effect", script: "script.js"})).not.toThrow()
        expect(() => Catalogue.checkManifest("script.json", {kind: "midi-effect", script: "script.ts"})).toThrow(/script must be a .js file/)
        expect(() => Catalogue.checkManifest("script.json", {kind: "midi-effect", script: 7})).toThrow(/script must be a .js file/)
        expect(() => Catalogue.checkManifest("ok.json", {kind: "midi-effect", migrate: "migrate.js"})).not.toThrow()
        expect(() => Catalogue.checkManifest("migrate.json", {kind: "midi-effect", migrate: "migrate.ts"})).toThrow(/migrate must be a .js file/)
        expect(() => Catalogue.checkManifest("ok.json", {kind: "midi-effect", shortcuts: {"delete-lane": {code: "DeleteAction", description: "Delete", shift: false}}})).not.toThrow()
        expect(() => Catalogue.checkManifest("keys.json", {kind: "midi-effect", shortcuts: {x: {code: 3, description: "x"}}})).toThrow(/shortcuts must map ids/)
        expect(() => Catalogue.checkManifest("keys.json", {kind: "midi-effect", shortcuts: {x: {code: "KeyA", description: "x", ctrl: 1}}})).toThrow(/shortcuts must map ids/)
        expect(() => Catalogue.checkManifest("keys.json", {kind: "midi-effect", shortcuts: []})).toThrow(/shortcuts must map ids/)
        expect(() => Catalogue.checkManifest("workers.json", {kind: "midi-effect", workers: ["worker.js"]})).toThrow(/list of .wasm files/)
        expect(() => Catalogue.checkManifest("workers.json", {kind: "midi-effect", workers: "worker.wasm"})).toThrow(/list of .wasm files/)
    })

    it("needs the schema's device-type to be the manifest's kind", () => {
        const schema = (deviceType: unknown) => ({type: "box", class: {name: "TestDeviceBox", fields: {}}, tags: {"device-type": deviceType}})
        expect(() => Catalogue.checkManifest("ok.json", {kind: "audio-effect", schema: schema("audio-effect")})).not.toThrow()
        expect(() => Catalogue.checkManifest("type.json", {kind: "audio-effect", schema: schema("instrument")}))
            .toThrow(/type.json: the schema's device-type 'instrument' is not the kind 'audio-effect'/)
        expect(() => Catalogue.checkManifest("type.json", {kind: "instrument", schema: {type: "box"}})).toThrow(/device-type 'undefined'/)
    })
})
