import {describe, expect, it} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {DeviceBaseSchemas} from "@opendaw/studio-boxes"
import {PluginCompatibility} from "./PluginCompatibility"
import {PluginManifests} from "./PluginManifests"
import {PluginSchemas} from "./PluginSchemas"

const Accepts = ["Modulation", "Automation", "MIDIControl"]
const parameter = (name: string, more: object = {}): object => ({
    type: "float32", name, value: 0.5, unit: "%", constraints: "unipolar", pointerRules: {accepts: Accepts, mandatory: false}, ...more
})
const plain = (name: string, more: object = {}): object => ({type: "int32", name, constraints: "any", unit: "", ...more})
const box = (name: string, fields: object, more: object = {}): object => ({type: "box", class: {name: `acme.x:${name}`, fields}, ...more})
const slot = {type: "object", name: "", class: {name: "Slot", fields: {1: parameter("gain"), 2: plain("mode")}}}
const Fields = {
    10: parameter("rate"), 11: plain("shape"), 12: {type: "pointer", name: "source", pointerType: "SideChain", mandatory: false},
    13: {type: "array", name: "slots", length: 4, element: slot}, 14: {type: "string", name: "mode", values: ["a", "b"]},
    15: {type: "reserved", name: ""}, 16: {type: "field", name: "patterns", pointerRules: {accepts: ["Pattern"], mandatory: false}},
    17: {type: "boolean", name: "sync"}
}
const Tags = {"device-type": "audio-effect", "content": "audio"}
const pattern = box("PatternBox", {1: plain("steps")})
const version = (fields: object = Fields, more: Partial<PluginCompatibility.Odplug> = {}, boxMore: object = {tags: Tags}): PluginCompatibility.Odplug => ({
    kind: "audio-effect", boxType: "acme.x:XDeviceBox", migrates: false, schemas: [box("XDeviceBox", fields, boxMore), pattern], ...more
})
const lossesOf = (fields: object, more: Partial<PluginCompatibility.Odplug> = {}, boxMore?: object) =>
    PluginCompatibility.odplug(version(), version({...Fields, ...fields}, more, boxMore))
const without = (key: number): object => Object.fromEntries(Object.entries(Fields).filter(([other]) => other !== String(key)))

describe("PluginCompatibility", () => {
    it("lets the same settings and new ones pass", () => {
        expect(PluginCompatibility.odplug(version(), version())).toEqual([])
        expect(lossesOf({
            20: parameter("depth"), 15: plain("reused"), 21: {type: "pointer", name: "extra", pointerType: "SideChain", mandatory: false},
            13: {type: "array", name: "slots", length: 8, element: slot}, 14: {type: "string", name: "mode", values: ["b", "a", "c"]},
            10: parameter("speed", {value: 0.1, pointerRules: {mandatory: false, accepts: [...Accepts, "MacroMapping"]}})
        })).toEqual([])
        expect(PluginCompatibility.odplug(version(), {...version(), schemas: [...version().schemas, box("NewBox", {1: plain("x")})]})).toEqual([])
    })
    it("does not mind the order of keys", () => {
        const range = (constraints: object) => version({...Fields, 10: parameter("rate", {constraints})})
        expect(PluginCompatibility.odplug(range({min: 0, max: 1, scaling: "linear"}), range({scaling: "linear", max: 1, min: 0}))).toEqual([])
    })
    it.each<[string, () => ReadonlyArray<string>, string]>([
        ["another kind", () => PluginCompatibility.odplug(version(), version(Fields, {kind: "midi-effect"})), "it was audio-effect and is now midi-effect"],
        ["another device box", () => PluginCompatibility.odplug(version(), version(Fields, {boxType: "acme.x:Other"})), "its device was acme.x:XDeviceBox and is now acme.x:Other"],
        ["a box gone", () => PluginCompatibility.odplug(version(), {...version(), schemas: version().schemas.slice(0, 1)}), "the box acme.x:PatternBox is gone"],
        ["a parameter gone", () => PluginCompatibility.odplug(version(), version(without(10))), "the parameter rate is gone"],
        ["a field gone", () => PluginCompatibility.odplug(version(), version(without(11))), "shape is gone"],
        ["another type", () => lossesOf({11: parameter("shape")}), "shape was int32 and is now float32"],
        ["another pointer type", () => lossesOf({12: {type: "pointer", name: "source", pointerType: "Other", mandatory: false}}), "source points to something else"],
        ["a pointer turned mandatory", () => lossesOf({12: {type: "pointer", name: "source", pointerType: "SideChain", mandatory: true}}), "source now has to be connected"],
        ["a new mandatory pointer", () => lossesOf({30: {type: "pointer", name: "must", pointerType: "SideChain", mandatory: true}}), "must is new and has to be connected"],
        ["a mandatory pointer in a reserved place", () => lossesOf({15: {type: "pointer", name: "must", pointerType: "SideChain", mandatory: true}}), "field 15 is new and has to be connected"],
        ["a new mandatory pointer in a list", () => lossesOf({30: {type: "array", name: "many", length: 2, element: {type: "pointer", mandatory: true}}}), "many is new and has to be connected"],
        ["a shorter list", () => lossesOf({13: {type: "array", name: "slots", length: 3, element: slot}}), "the list slots is shorter"],
        ["another element", () => lossesOf({13: {type: "array", name: "slots", length: 4, element: plain("")}}), "slots was object and is now int32"],
        ["a parameter gone in a list", () => lossesOf({13: {type: "array", name: "slots", length: 4, element: {...slot, class: {name: "Slot", fields: {2: plain("mode")}}}}}), "the parameter slots.gain is gone"],
        ["a parameter that accepts less", () => lossesOf({10: parameter("rate", {pointerRules: {accepts: ["Automation"], mandatory: false}})}), "rate accepts less than before"],
        ["a field turned exclusive", () => lossesOf({16: {type: "field", name: "patterns", pointerRules: {accepts: ["Pattern"], mandatory: false, exclusive: true}}}), "patterns now takes a single connection"],
        ["a field turned mandatory", () => lossesOf({16: {type: "field", name: "patterns", pointerRules: {accepts: ["Pattern"], mandatory: true}}}), "patterns now has to be connected"],
        ["a parameter turned reserved", () => lossesOf({10: {type: "reserved", name: ""}}, {migrates: true}), "the parameter rate is gone"],
        ["another device-type", () => lossesOf({}, {}, {tags: {...Tags, "device-type": "instrument"}}), "its “device-type” changed"],
        ["other content", () => lossesOf({}, {}, {tags: {...Tags, content: "notes"}}), "its “content” changed"],
        ["a field of another box gone", () => PluginCompatibility.odplug(version(), {...version(), schemas: [version().schemas[0], box("PatternBox", {})]}), "PatternBox: steps is gone"]
    ])("refuses %s", (_name, losses, expected) => expect(losses()).toEqual([expected]))
    it.each<[string, object, string]>([
        ["a changed range", {10: parameter("rate", {constraints: {min: 0, max: 2, scaling: "linear"}})}, "the range of rate changed"],
        ["a changed curve", {10: parameter("rate", {parameter: {curve: {type: "center", center: 0.1}}})}, "the range of rate changed"],
        ["more choices", {10: parameter("rate", {parameter: {labels: ["a", "b", "c"]}})}, "the range of rate changed"],
        ["a deprecated field", {17: {type: "boolean", name: "sync", deprecated: true}}, "sync is now deprecated"],
        ["a reserved field", {11: {type: "reserved", name: ""}}, "shape is now reserved"],
        ["fewer words", {14: {type: "string", name: "mode", values: ["a"]}}, "mode takes fewer values"]
    ])("takes %s only with a migrate.js", (_name, fields, reason) => {
        expect(lossesOf(fields)).toEqual([`${reason}, which needs a migrate.js`])
        expect(lossesOf(fields, {migrates: true})).toEqual([])
    })
    it("compares installed versions by the names their author wrote", () => {
        const base = PluginSchemas.pointerNames(DeviceBaseSchemas["audio-effect"])
        const installed = (build: string, fields: object) => PluginManifests.settingsOf(PluginManifests.parse(PluginManifests.withBuild({
            id: "acme.x", key: "X", version: "1.0.0", kind: "audio-effect", name: "X", icon: "Waveform", brief: "", description: "",
            manual: "", tags: [], boxType: "acme.x:XDeviceBox", module: "x.wasm",
            schema: {
                type: "box", tags: {type: "device", "device-type": "audio-effect"},
                class: {name: "acme.x:XDeviceBox", fields: {...Reflect.get(Object(Reflect.get(Object(base), "class")), "fields"), ...fields}}
            }
        }, UUID.asString(build))))
        const older = installed("0f3a7c1e-52b4-4d2a-9e61-7b8c9d0e1f2a", {10: parameter("rate")})
        const [first, second] = ["1f3a7c1e-52b4-4d2a-9e61-7b8c9d0e1f2a", "2f3a7c1e-52b4-4d2a-9e61-7b8c9d0e1f2a"]
        expect(PluginCompatibility.odplug(older, installed(first, {10: parameter("rate")}))).toEqual([])
        expect(PluginCompatibility.odplug(older, installed(second, {}))).toEqual(["the parameter rate is gone"])
    })
    it("compares every plugin of a WebCLAP and its parameters by id", () => {
        const wclap = (parameters: PluginCompatibility.Wclap["parameters"], kind: string = "audio-effect"): PluginCompatibility.Wclap =>
            ({clapId: "acme.a", name: "A", kind, parameters})
        const other: PluginCompatibility.Wclap = {clapId: "acme.b", name: "B", kind: "instrument", parameters: []}
        const rate = {id: 7, name: "Rate", usable: true}
        const {wclap: compare} = PluginCompatibility
        expect(compare([wclap([rate])], [other, wclap([{...rate, name: "Speed"}, {id: 8, name: "New", usable: true}])])).toEqual([])
        expect(compare([wclap([rate])], [wclap([])])).toEqual(["the parameter Rate is gone"])
        expect(compare([wclap([rate])], [wclap([{...rate, usable: false}])])).toEqual(["the parameter Rate is hidden or read-only now"])
        expect(compare([wclap([{...rate, usable: false}])], [wclap([])])).toEqual([])
        expect(compare([wclap([rate]), other], [wclap([])])).toEqual(["A: the parameter Rate is gone", "the plugin B is gone"])
        expect(compare([wclap([])], [wclap([], "instrument")])).toEqual(["it was audio-effect and is now instrument"])
        expect(compare([wclap(undefined)], [wclap([])])).toEqual([])
        expect(compare([wclap([rate])], [wclap(undefined)])).toEqual(["its parameters cannot be read any more"])
    })
})
