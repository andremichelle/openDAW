// The script declarations of the stock plugins are generated from each plugin's manifest and schema
// (plans/opendaw-plugins.md, section 6.2): the generated file must be current, the flattened declarations the code
// editor reads must hold every plugin's interface and its entry in the effects map.
import {readFileSync} from "node:fs"
import {fileURLToPath} from "node:url"
import {describe, expect, it} from "vitest"
import {PLUGIN_API_FILE, PLUGIN_IMPLS_FILE, renderPluginApi, renderPluginImpls} from "../../scripts/plugin-api"
import {asInstanceOf, isDefined, panic, UUID, Strings} from "@opendaw/lib-std"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {Facades} from "../impl/Facades"
import {DeviceBoxes} from "../impl/devices/DeviceBoxes"
import type {AudioEffects, MIDIEffects} from "../Api"
import {SchemaBox, SchemaRegistry} from "@opendaw/lib-box"
import {PluginCatalogue, PluginDevices, SchemaParameters} from "@opendaw/studio-adapters"
import {Pointers} from "@opendaw/studio-enums"
import {PluginAudioEffectImpls} from "../impl/devices/PluginAudioEffectImpls"
import {PluginFacades} from "../impl/devices/PluginFacades"
import {createFixture, impl} from "./Fixture"

const declarations = readFileSync(fileURLToPath(new URL("../api.declaration.d.ts", import.meta.url)), "utf8")

describe("Plugin script API", () => {
    it("is generated from the current plugin files", () => {
        expect(readFileSync(PLUGIN_API_FILE, "utf8")).toBe(renderPluginApi())
    })

    it("declares Fold from its schema: fields, ranges and descriptions", () => {
        const generated = renderPluginApi()
        expect(generated).toContain(`export interface FoldEffect extends AudioEffect {`)
        expect(generated).toContain(`    /** Drive in dB (0 to 30, default 0) */\n    drive: float`)
        expect(generated).toContain(`    overSampling: 0 | 1 | 2`)
        expect(generated).toContain(`    /** Output volume in dB (-18 to 0, default 0) */\n    volume: float`)
        const fold = generated.slice(generated.indexOf("export interface FoldEffect"), generated.indexOf("\n}\n", generated.indexOf("export interface FoldEffect")))
        expect(fold).not.toMatch(/\b(host|index|label|enabled|minimized):/)
        expect(generated).toContain(`    "Fold": FoldEffect`)
    })

    it("reaches the code editor's declarations", () => {
        expect(declarations).toContain("interface AudioEffects extends PluginAudioEffects {")
        expect(declarations).toContain("interface PluginAudioEffects {")
        expect(declarations).toContain("interface FoldEffect extends AudioEffect {")
    })

    it("creates Fold by its key with the declared fields", () => {
        const {project} = createFixture()
        const fold = project.addInstrumentUnit("Vaporisateur").addAudioEffect("Fold", {drive: 12, overSampling: 2, volume: -6})
        expect(fold.key).toBe("Fold")
        expect([fold.drive, fold.overSampling, fold.volume]).toEqual([12, 2, -6])
        expect(() => Reflect.set(fold, "overSampling", 3)).toThrow(RangeError)
    })

    it("creates Korpus, a plugin instrument, by its key and sets its parameters", () => {
        const {project} = createFixture()
        const korpus = project.addInstrumentUnit("Korpus").instrument
        if (korpus.key !== "Korpus") {throw new Error("expected a Korpus")}
        korpus.objectA = 2
        korpus.intensity = 0.25
        korpus.tuneA = 7
        expect([korpus.objectA, korpus.intensity, korpus.tuneA]).toEqual([2, 0.25, 7])
        expect(korpus.label).toBe("Korpus")
        expect(() => {korpus.tuneA = 25}).not.toThrow()
        expect(korpus.tuneA).toBe(24)
    })

    it("creates Atem, a plugin instrument, by its key and sets its parameters", () => {
        const {project} = createFixture()
        const unit = project.addInstrumentUnit("Atem", {label: "Sax"})
        const atem = unit.instrument
        if (atem.key !== "Atem") {throw new Error("expected an Atem")}
        expect([atem.mouthpiece, atem.breath, atem.voicing, atem.droneNote]).toEqual([1, expect.closeTo(0.7, 6), 1, 38])
        atem.bore = 1
        atem.stiffness = 0.35
        atem.rate = 4.5
        expect(atem.bore).toBe(1)
        expect(atem.stiffness).toBeCloseTo(0.35, 6)
        expect(atem.rate).toBeCloseTo(4.5, 6)
        expect(unit.addValueTrack(atem, "breath")).toBeDefined()
        const ney = project.addInstrumentUnit("Atem", {
            label: "Ney", instrument: {mouthpiece: 6, tuning: 6, root: 2, shade: 0.3, drone: 0.4, droneNote: 38, diameter: 0.2}
        }).instrument
        if (ney.key !== "Atem") {throw new Error("expected an Atem")}
        expect([ney.mouthpiece, ney.tuning, ney.root, ney.droneInterval, ney.articulation]).toEqual([6, 6, 2, 1, 1])
        expect(ney.shade).toBeCloseTo(0.3, 6)
        expect(ney.diameter).toBeCloseTo(0.2, 6)
        ney.mouthpiece = 9
        expect(ney.mouthpiece).toBe(7)
    })

    it("declares every scriptable field type, skips the common, structural and deprecated fields and other kinds", () => {
        const field = (name: string, type: string, extra: object = {}) => ({type, name, ...extra})
        const generated = renderPluginApi([{
            manifest: {key: "Probe", kind: "audio-effect", description: "A probe"},
            schema: {
                class: {
                    fields: {
                        1: field("host", "pointer"), 2: field("index", "int32"), 3: field("label", "string"),
                        10: field("bypass", "boolean", {parameter: {description: "Bypass"}}),
                        11: field("comment", "string"),
                        12: field("steps", "int32", {constraints: {min: 1, max: 16}}),
                        13: field("target", "pointer"),
                        14: field("old", "float32", {deprecated: true}),
                        15: field("band", "object"),
                        16: field("pan", "float32", {constraints: "bipolar"})
                    }
                }
            }
        }, {manifest: {key: "Notes", kind: "modulator"}, schema: {}}, {manifest: "not an object", schema: []}])
        expect(generated).toContain("export interface ProbeEffect extends AudioEffect {")
        expect(generated).toContain("    /** Bypass */\n    bypass: boolean")
        expect(generated).toContain("    /** comment */\n    comment: string")
        expect(generated).toContain("    /** steps */\n    steps: int")
        expect(generated).toContain("    /** pan */\n    pan: bipolar")
        expect(generated).toContain(`import type {bipolar, int} from "@opendaw/lib-std"`)
        expect(generated).not.toMatch(/\b(host|index|label|target|old|band):/)
        expect(generated).not.toContain("Notes")
        expect(renderPluginApi([{manifest: {key: "Flag", kind: "audio-effect"}, schema: {class: {fields: {10: field("on", "boolean")}}}}]))
            .not.toContain("@opendaw/lib-std")
    })

    it("generates the typed facades of the plugins without a script module", () => {
        expect(readFileSync(PLUGIN_IMPLS_FILE, "utf8")).toBe(renderPluginImpls())
        const generated = renderPluginImpls()
        expect(generated).toContain("export class WaveshaperEffectImpl extends PluginAudioEffectImpl implements WaveshaperEffect {")
        expect(generated).toContain(`    declare equation: "hardclip" | "cubicSoft" | "tanh" | "sigmoid" | "arctan" | "asymmetric"`)
        expect(generated).toContain(`            case "FoldDeviceBox": return Option.wrap(new FoldEffectImpl(context, box, "Fold", audioUnitOf))`)
        expect(generated).toMatch(/export type AnyPluginAudioEffectImpl = (\w+EffectImpl \| )*FoldEffectImpl( \| \w+EffectImpl)*\n/)
        expect(generated).toMatch(/export type AnyPluginAudioEffectImpl = [^\n]*WaveshaperEffectImpl/)
        const none = renderPluginImpls([])
        expect(none).toContain("export type AnyPluginAudioEffectImpl = never")
        expect(none).not.toContain("import type {float")
    })

    it("binds Waveshaper's fields from its schema, its equation only to the schema's values", () => {
        const {project} = createFixture()
        const waveshaper = project.addInstrumentUnit("Vaporisateur").addAudioEffect("Waveshaper", {equation: "tanh", mix: 0.5})
        expect([waveshaper.key, waveshaper.equation, waveshaper.mix, waveshaper.inputGain]).toEqual(["Waveshaper", "tanh", 0.5, 0])
        waveshaper.equation = "arctan"
        expect(waveshaper.equation).toBe("arctan")
        expect(() => Reflect.set(waveshaper, "equation", "tanh(x)")).toThrow(RangeError)
        expect(() => Reflect.set(waveshaper, "equation", 3)).toThrow(TypeError)
        expect(Object.keys(waveshaper)).toEqual(expect.arrayContaining(["equation", "inputGain", "outputGain", "mix"]))
        expect(Object.keys(waveshaper)).not.toContain("host")
        expect(waveshaper.audioUnit.kind).toBe("instrument")
    })

    it.each(PluginCatalogue.stock
        .filter(({schema, kind, script, boxes}) => isDefined(schema) && (kind === "audio-effect" || kind === "midi-effect")
            && !isDefined(script) && (boxes ?? []).length === 0)
        .map(({key, kind}) => [key, kind]))("a script creates %s and sets every parameter through its facade", (key, kind) => {
        const {project} = createFixture()
        const unit = project.addInstrumentUnit("Vaporisateur")
        const isMIDIKey = (name: string): name is keyof MIDIEffects => Object.keys(DeviceBoxes.MIDIEffectLabels).includes(name)
        const isAudioKey = (name: string): name is keyof AudioEffects => Object.keys(DeviceBoxes.AudioEffectLabels).includes(name)
        const effect: object = kind === "midi-effect" && isMIDIKey(key) ? unit.addMIDIEffect(key)
            : isAudioKey(key) ? unit.addAudioEffect(key) : panic(`${key} is no effect key`)
        expect(Reflect.get(effect, "key")).toBe(key)
        const box = asInstanceOf(Facades.boxOf(effect), SchemaBox)
        const descriptions = SchemaParameters.describe(box)
        // a plugin without parameters (Zeitgeist plays a groove) has nothing to set
        expect(descriptions.length > 0 || box.name === "ZeitgeistDeviceBox").toBe(true)
        descriptions.filter(({field}) => !field.deprecated).forEach(description => {
            // a field in a nested object (a Revamp band) is reached through that object's member
            const keys = Array.from(description.field.address.fieldKeys)
            const walk = keys.slice(0, -1).reduce(({holder, fields}, key) => {
                const parent = fields[key]
                if (parent.type !== "object") {throw new Error(`${key} is no object`)}
                return {holder: Reflect.get(holder, Strings.hyphenToCamelCase(parent.name)), fields: parent.class.fields}
            }, {holder: effect, fields: box.schema.class.fields})
            // a parameter whose field name is taken ("key") is reached by its script name
            const schema = walk.fields[keys[keys.length - 1]]
            const script = schema.type === "int32" || schema.type === "float32" || schema.type === "boolean" ? schema.parameter?.script : undefined
            const name = script ?? description.field.fieldName
            const value = description.type === "number" ? description.valueMapping.y(0.37) : !description.field.getValue()
            Reflect.set(walk.holder, name, value)
            expect(description.field.getValue(), name).toBe(typeof value === "number" ? Math.fround(value) : value)
            expect(Reflect.get(walk.holder, name), name).toBe(description.field.getValue())
        })
        expect(Reflect.get(effect, "key")).toBe(key)
    })

    it("has no facade for a schema box of no stock plugin and skips deprecated fields", () => {
        const {project} = createFixture()
        const context = impl(project).context
        SchemaRegistry.register({
            type: "box", tags: {type: "device", "device-type": "audio-effect"},
            class: {
                name: "acme.probe:ProbeDeviceBox", fields: {
                    1: {type: "pointer", name: "host", pointerType: Pointers.AudioEffectHost, mandatory: true},
                    2: {type: "int32", name: "index", constraints: "index", unit: ""}, 3: {type: "string", name: "label"},
                    4: {type: "boolean", name: "enabled", value: true}, 5: {type: "boolean", name: "minimized", value: false},
                    10: {type: "float32", name: "old", value: 0, constraints: "unipolar", unit: "", deprecated: true},
                    11: {type: "boolean", name: "on", value: true}
                }
            }
        })
        const unit = asInstanceOf(Facades.boxOf(project.addInstrumentUnit("Vaporisateur")), AudioUnitBox)
        const box = context.edit(() => PluginDevices.createEffect(context.boxGraph, "acme.probe:ProbeDeviceBox", UUID.generate(),
            probe => probe.host.refer(unit.audioEffects)))
        expect(PluginAudioEffectImpls.create(context, box, () => {throw new Error("unused")}).isEmpty()).toBe(true)
        const target = {}
        PluginFacades.bindFields(context, target, box)
        expect(Object.keys(target)).toEqual(["on"])
    })

    it("refuses a field that would replace a member of the facade", () => {
        const {project} = createFixture()
        const context = impl(project).context
        SchemaRegistry.register({
            type: "box", tags: {type: "device", "device-type": "audio-effect"},
            class: {
                name: "acme.clash:ClashDeviceBox", fields: {
                    1: {type: "pointer", name: "host", pointerType: Pointers.AudioEffectHost, mandatory: true},
                    2: {type: "int32", name: "index", constraints: "index", unit: ""}, 3: {type: "string", name: "label"},
                    4: {type: "boolean", name: "enabled", value: true}, 5: {type: "boolean", name: "minimized", value: false},
                    10: {type: "int32", name: "key", value: 0, constraints: {min: 0, max: 11}, unit: ""}
                }
            }
        })
        const unit = asInstanceOf(Facades.boxOf(project.addInstrumentUnit("Vaporisateur")), AudioUnitBox)
        const box = context.edit(() => PluginDevices.createEffect(context.boxGraph, "acme.clash:ClashDeviceBox", UUID.generate(),
            clash => clash.host.refer(unit.audioEffects)))
        expect(() => PluginFacades.bindFields(context, {key: "Clash"}, box)).toThrow(/takes the script name 'key', which is taken/)
        SchemaRegistry.register({
            type: "box", tags: {type: "device", "device-type": "audio-effect"},
            class: {
                name: "acme.twice:TwiceDeviceBox", fields: {
                    1: {type: "pointer", name: "host", pointerType: Pointers.AudioEffectHost, mandatory: true},
                    2: {type: "int32", name: "index", constraints: "index", unit: ""}, 3: {type: "string", name: "label"},
                    4: {type: "boolean", name: "enabled", value: true}, 5: {type: "boolean", name: "minimized", value: false},
                    10: {type: "float32", name: "rate", value: 0, constraints: "unipolar", unit: ""},
                    11: {type: "float32", name: "speed", value: 0, constraints: "unipolar", unit: "", parameter: {script: "rate"}}
                }
            }
        })
        const twice = context.edit(() => PluginDevices.createEffect(context.boxGraph, "acme.twice:TwiceDeviceBox", UUID.generate(),
            device => device.host.refer(unit.audioEffects)))
        expect(() => PluginFacades.bindFields(context, {}, twice)).toThrow(/'speed' takes the script name 'rate'/)
    })
})
