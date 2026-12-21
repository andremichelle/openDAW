// A plugin ships its script API as a script module (plans/opendaw-plugins.md, decision 15): it extends the host's facade
// of its device box through a PluginScriptContext, the worker installs the modules a script runs with before it starts.
import {mkdirSync, mkdtempSync, readFileSync, writeFileSync} from "node:fs"
import {tmpdir} from "node:os"
import * as path from "node:path"
import {afterEach, describe, expect, it, vi} from "vitest"
import {asInstanceOf, Option, UUID} from "@opendaw/lib-std"
import {Int32Field, SchemaBox, SchemaRegistry} from "@opendaw/lib-box"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {PluginCatalogue, PluginDevices, PluginModules, PluginScriptModule, PluginScriptModules} from "@opendaw/studio-adapters"
import {Pointers} from "@opendaw/studio-enums"
import {PluginScripts} from "../impl/devices/PluginScripts"
import {PluginScriptLoader} from "../PluginScriptLoader"
import {ScriptRunner} from "../ScriptRunner"
import {Facades} from "../impl/Facades"
import {readPlugins, renderPluginApi, renderPluginImpls} from "../../scripts/plugin-api"
import {createFixture, FakeHost, impl} from "./Fixture"

SchemaRegistry.register({
    type: "box", tags: {type: "device", "device-type": "audio-effect"},
    class: {
        name: "acme.toy:ToyDeviceBox", fields: {
            1: {type: "pointer", name: "host", pointerType: Pointers.AudioEffectHost, mandatory: true},
            2: {type: "int32", name: "index", constraints: "index", unit: ""}, 3: {type: "string", name: "label"},
            4: {type: "boolean", name: "enabled", value: true}, 5: {type: "boolean", name: "minimized", value: false},
            10: {type: "field", name: "lanes", pointerRules: {accepts: [Pointers.EuclidLane], mandatory: false}}
        }
    }
})
SchemaRegistry.register({
    type: "box",
    class: {
        name: "acme.toy:LaneBox", fields: {
            1: {type: "pointer", name: "device", pointerType: Pointers.EuclidLane, mandatory: true},
            2: {type: "int32", name: "index", constraints: "index", unit: ""},
            3: {type: "int32", name: "note", value: 60, constraints: {min: 0, max: 127}, unit: ""}
        }
    }
})

const toy = () => {
    const {project} = createFixture()
    const context = impl(project).context
    const unit = asInstanceOf(Facades.boxOf(project.addInstrumentUnit("Vaporisateur")), AudioUnitBox)
    const device = context.edit(() => PluginDevices.createEffect(context.boxGraph, "acme.toy:ToyDeviceBox", UUID.generate(),
        box => box.host.refer(unit.audioEffects)))
    return {context, device, script: PluginScripts.contextOf(context, device, ["acme.toy:LaneBox"])}
}

const notes = (lanes: ReadonlyArray<SchemaBox>): ReadonlyArray<unknown> => lanes.map(lane => lane.field("note").unwrap("note"))
    .map(field => field instanceof Int32Field ? field.getValue() : null)

afterEach(() => {
    vi.restoreAllMocks()
    PluginScripts.uninstall("acme.toy:ToyDeviceBox")
})

describe("PluginScriptContext", () => {
    it("appends, collects, moves and removes the plugin's own boxes in index order", () => {
        const {script, device} = toy()
        const lanes = device.field("lanes").unwrap("lanes")
        const appended = script.edit(() => [36, 38, 42].map(note =>
            script.append("acme.toy:LaneBox", lanes, lane => asInstanceOf(script.field(lane, "note"), Int32Field).setValue(note))))
        expect(notes(script.collect(lanes))).toEqual([36, 38, 42])
        script.edit(() => script.move(appended[2], 0))
        expect(notes(script.collect(lanes))).toEqual([42, 36, 38])
        script.edit(() => script.move(appended[2], 99))
        expect(notes(script.collect(lanes))).toEqual([36, 38, 42])
        script.edit(() => script.remove(appended[0]))
        expect(notes(script.collect(lanes))).toEqual([38, 42])
        expect(script.collect(lanes).map(lane => asInstanceOf(script.field(lane, "index"), Int32Field).getValue())).toEqual([0, 1])
        expect(script.box).toBe(device)
    })
    it("binds fields with the usual checks and keeps one object per box", () => {
        const {script, device} = toy()
        const lane = script.edit(() => script.append("acme.toy:LaneBox", device.field("lanes").unwrap("lanes")))
        const facade = script.cached(lane, () => {
            const target = {}
            script.bind(target, {note: script.field(lane, "note")})
            return target
        })
        expect(script.cached(lane, () => ({}))).toBe(facade)
        Reflect.set(facade, "note", 72)
        expect(Reflect.get(facade, "note")).toBe(72)
        Reflect.set(facade, "note", 200)
        expect(Reflect.get(facade, "note")).toBe(127)
        expect(() => Reflect.set(facade, "note", "C3")).toThrow(TypeError)
    })
    it("refuses a box type the plugin does not own, a field that is no value and a box in no collection", () => {
        const {context, script, device} = toy()
        expect(() => script.edit(() => script.append("TapeDeviceBox", device.field("lanes").unwrap("lanes"))))
            .toThrow(/TapeDeviceBox is no box type of this plugin/)
        expect(() => script.field(device, "lanes")).toThrow(/'lanes' of acme.toy:ToyDeviceBox is no plain value/)
        expect(() => script.field(device, "nothing")).toThrow(/has no field 'nothing'/)
        expect(() => script.edit(() => script.append("acme.toy:LaneBox", device.field("label").unwrap("label"))))
            .toThrow(/cannot point into label/)
        expect(() => script.move(device, 0)).not.toThrow()
        SchemaRegistry.register({
            type: "box", class: {
                name: "acme.toy:FlatBox",
                fields: {1: {type: "pointer", name: "device", pointerType: Pointers.EuclidLane, mandatory: true}}
            }
        })
        const flat = PluginScripts.contextOf(context, device, ["acme.toy:FlatBox"])
        expect(() => flat.edit(() => flat.append("acme.toy:FlatBox", device.field("lanes").unwrap("lanes"))))
            .toThrow(/acme.toy:FlatBox has no index/)
    })
})

describe("PluginScripts", () => {
    const plugin = (scripted: boolean) => () => Option.wrap({id: "acme.toy", key: "Toy", scripted, boxes: ["acme.toy:LaneBox"]})

    it("extends a facade by the installed module, refuses a scripted plugin that was not loaded", () => {
        const {context, device} = toy()
        const module: PluginScriptModule = {default: (script, facade) => Reflect.set(facade, "lanes", script.box.name)}
        PluginScripts.install("acme.toy:ToyDeviceBox", module)
        expect(PluginScripts.isInstalled("acme.toy:ToyDeviceBox")).toBe(true)
        const facade = {}
        PluginScripts.extend(context, facade, device, plugin(true))
        expect(Reflect.get(facade, "lanes")).toBe("acme.toy:ToyDeviceBox")
        PluginScripts.uninstall("acme.toy:ToyDeviceBox")
        expect(() => PluginScripts.extend(context, {}, device, plugin(true)))
            .toThrow(/The plugin 'acme.toy' is not loaded for this script, name "Toy" in the script text/)
        expect(() => PluginScripts.extend(context, {}, device, plugin(false))).not.toThrow()
        expect(() => PluginScripts.extend(context, {}, device)).not.toThrow()
    })
    it("installs the modules a script runs with before it starts, each once", async () => {
        const load = vi.spyOn(PluginModules, "load").mockResolvedValue({default: () => {}})
        const runner = new ScriptRunner(new FakeHost())
        const plugins = [{boxType: "acme.toy:ToyDeviceBox", url: "https://studio.test/plugins/acme.toy/script.js"}]
        expect(await runner.evaluate("return 1", {sampleRate: 48000, baseFrequency: 440, plugins})).toBe(1)
        await PluginScriptLoader.install(plugins)
        expect(load).toHaveBeenCalledTimes(1)
        expect(PluginScripts.isInstalled("acme.toy:ToyDeviceBox")).toBe(true)
        expect(await runner.evaluate("return 2", {sampleRate: 48000, baseFrequency: 440})).toBe(2)
    })
    it("hands the worker's instance of every shared library to a script module", () => {
        expect(Array.from(PluginScriptLoader.shared.keys())).toEqual(PluginScriptModules.Shared)
    })
    it("refuses a file that exports no script module", async () => {
        vi.spyOn(PluginModules, "load").mockResolvedValue({})
        await expect(PluginScriptLoader.install([{boxType: "acme.toy:ToyDeviceBox", url: "https://studio.test/x.js"}]))
            .rejects.toThrow(/x.js exports no script module/)
    })
})

describe("the declarations of a plugin with a script module", () => {
    it("replace the generated ones, its facade class takes every declared member", () => {
        const declarations = "export interface ToyEffect extends AudioEffect {\n    readonly key: \"Toy\"\n    addLane(): void\n}"
        const files = [{manifest: {key: "Toy", kind: "audio-effect", boxType: "acme.toy:ToyDeviceBox"}, schema: {}, declarations}]
        expect(renderPluginApi(files)).toContain(declarations)
        const impls = renderPluginImpls(files)
        expect(impls).toContain("export interface ToyEffectImpl extends ToyEffect {}")
        expect(impls).toContain("export class ToyEffectImpl extends PluginAudioEffectImpl {\n    declare readonly key: \"Toy\"\n}")
    })
    it("are read from script/script.d.ts and required for a script module", () => {
        const devices = mkdtempSync(path.join(tmpdir(), "plugin-api-"))
        const folder = path.join(devices, "device-toy")
        mkdirSync(path.join(folder, "script"), {recursive: true})
        writeFileSync(path.join(folder, "plugin.json"), JSON.stringify({id: "acme.toy", key: "Toy", script: "script.js", boxType: "T"}))
        writeFileSync(path.join(folder, "schema.json"), JSON.stringify([{class: {name: "T", fields: {}}}]))
        expect(() => readPlugins(devices)).toThrow(/acme.toy: a script module needs script\/script.d.ts/)
        writeFileSync(path.join(folder, "script", "script.d.ts"), "  export interface ToyEffect {}\n")
        expect(readPlugins(devices)[0].declarations).toBe("export interface ToyEffect {}")
        writeFileSync(path.join(folder, "plugin.json"), JSON.stringify({id: "acme.toy", key: "Toy", boxType: "T"}))
        writeFileSync(path.join(folder, "schema.json"), JSON.stringify({}))
        expect(readPlugins(devices)[0].schema).toBeUndefined()
    })
})

describe("a plugin from a file", () => {
    it("is in scripts with its key, its schema fields and its script module", () => {
        const schema = JSON.parse(readFileSync(path.resolve(__dirname, "../../../plugin-kit/template/schema.json"), "utf8")
            .replaceAll("__ID__", "acme.gain").replaceAll("__KEY__", "Gain"))[0]
        PluginCatalogue.installAdded(JSON.stringify([{
            id: "acme.gain", key: "Gain", version: "1.0.0", kind: "audio-effect", name: "Gain", icon: "Waveform", brief: "Gain",
            description: "Changes the level", manual: "", tags: [], boxType: "acme.gain:GainDeviceBox", module: "acme_gain.wasm",
            script: "script.js", schema
        }]))
        PluginScripts.install("acme.gain:GainDeviceBox", {default: (_context, facade) => Object.defineProperty(facade, "loud", {get: () => true})})
        const {project} = createFixture()
        const context = impl(project).context
        const unit = asInstanceOf(Facades.boxOf(project.addInstrumentUnit("Vaporisateur")), AudioUnitBox)
        context.edit(() => PluginDevices.createEffect(context.boxGraph, "acme.gain:GainDeviceBox", UUID.generate(),
            box => box.host.refer(unit.audioEffects)))
        const effect = project.instrumentUnits[0].audioEffects[0]
        expect(effect.key).toBe("Gain")
        expect(typeof Reflect.get(effect, "gain")).toBe("number")
        expect(Reflect.get(effect, "loud")).toBe(true)
        PluginScripts.uninstall("acme.gain:GainDeviceBox")
    })
    it("is added by its key, an effect to a chain and an instrument as a unit", () => {
        const schema = JSON.parse(readFileSync(path.resolve(__dirname, "../../../plugin-kit/template/schema.json"), "utf8")
            .replaceAll("__ID__", "acme.level").replaceAll("__KEY__", "Level"))[0]
        const voice = {
            type: "box", tags: {type: "device", "device-type": "instrument", content: "notes"}, class: {
                name: "acme.voice:VoiceDeviceBox", fields: {
                    1: {type: "pointer", name: "host", pointerType: "InstrumentHost", mandatory: true},
                    2: {type: "string", name: "label"}, 3: {type: "string", name: "icon"},
                    4: {type: "boolean", name: "enabled", value: true}, 5: {type: "boolean", name: "minimized", value: false},
                    10: {type: "int32", name: "voices", value: 4, constraints: {min: 1, max: 16}, unit: ""}
                }
            }
        }
        const facts = {version: "1.0.0", icon: "Waveform", description: "", manual: "", tags: []}
        PluginCatalogue.installAdded(JSON.stringify([
            {...facts, id: "acme.level", key: "Level", kind: "audio-effect", name: "Level", brief: "Level",
                boxType: "acme.level:LevelDeviceBox", module: "acme_level.wasm", schema},
            {...facts, id: "acme.voice", key: "Voice", kind: "instrument", name: "Voice", brief: "Voice",
                boxType: "acme.voice:VoiceDeviceBox", module: "acme_voice.wasm", schema: voice}
        ]))
        const {project} = createFixture()
        const unit = Reflect.apply(project.addInstrumentUnit, project, ["Voice", {label: "Lead"}])
        expect(unit.instrument.key).toBe("Voice")
        expect(unit.instrument.label).toBe("Lead")
        expect(Reflect.get(unit.instrument, "voices")).toBe(4)
        expect(unit.noteTracks.length).toBe(1)
        const effect = Reflect.apply(unit.addAudioEffect, unit, ["Level"])
        expect(effect.key).toBe("Level")
        expect(effect.label).toBe("Level")
        expect(typeof Reflect.get(effect, "gain")).toBe("number")
        expect(project.instrumentUnits[0].audioEffects[0].key).toBe("Level")
        expect(() => Reflect.apply(unit.addMIDIEffect, unit, ["Level"])).toThrow(/key/)
        expect(() => Reflect.apply(project.addInstrumentUnit, project, ["Level"])).toThrow(/Voice/)
    })
    it("swaps the tracks when an audio instrument from a file is replaced by a notes instrument and back", () => {
        const looper = {
            type: "box", tags: {type: "device", "device-type": "instrument", content: "audio"}, class: {
                name: "acme.looper:LooperDeviceBox", fields: {
                    1: {type: "pointer", name: "host", pointerType: "InstrumentHost", mandatory: true},
                    2: {type: "string", name: "label"}, 3: {type: "string", name: "icon"},
                    4: {type: "boolean", name: "enabled", value: true}, 5: {type: "boolean", name: "minimized", value: false}
                }
            }
        }
        PluginCatalogue.installAdded(JSON.stringify([{version: "1.0.0", icon: "Waveform", description: "", manual: "", tags: [],
            id: "acme.looper", key: "Looper", kind: "instrument", name: "Looper", brief: "Looper",
            boxType: "acme.looper:LooperDeviceBox", module: "acme_looper.wasm", schema: looper}]))
        const {project} = createFixture()
        const unit = Reflect.apply(project.addInstrumentUnit, project, ["Looper"])
        expect(unit.audioTracks.length).toBe(1)
        expect(unit.noteTracks.length).toBe(0)
        unit.setInstrument("Vaporisateur")
        expect(unit.noteTracks.length).toBe(1)
        expect(unit.audioTracks.length).toBe(0)
        Reflect.apply(unit.setInstrument, unit, ["Looper"])
        expect(unit.audioTracks.length).toBe(1)
        expect(unit.noteTracks.length).toBe(0)
    })
})
