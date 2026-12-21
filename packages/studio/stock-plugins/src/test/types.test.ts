// A plugin's types.d.ts is generated from its schema (plans/done/opendaw-plugin-fold.md, step 5): it must compile against the
// published lib-box and lib-std types and type every own field by name, so a change there cannot silently break it.
import {mkdtempSync, readFileSync, writeFileSync} from "node:fs"
import {tmpdir} from "node:os"
import * as path from "node:path"
import {createRequire} from "node:module"
import {fileURLToPath} from "node:url"
import ts from "typescript"
import {describe, expect, it} from "vitest"
import {buildTypes, renderTypes} from "../../scripts/types"

const require = createRequire(import.meta.url)
const FOLD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../../../crates/stock-devices/device-fold")
const readJson = (file: string): Record<string, unknown> => JSON.parse(readFileSync(path.join(FOLD, file), "utf8"))

// what an SDK user writes against Fold's types: the own fields are typed, any other name falls back to Field
const USAGE = `
import type {Option} from "@opendaw/lib-std"
import type {Field, Float32Field, Int32Field, PointerTypes} from "@opendaw/lib-box"
import type {FoldDeviceBox} from "./types"
type Equals<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false
declare const box: FoldDeviceBox
const drive = box.field("drive")
const overSampling = box.field("overSampling")
const other = box.field("somethingElse")
export const checks: [
    Equals<typeof drive, Option<Float32Field<PointerTypes>>>,
    Equals<typeof overSampling, Option<Int32Field<PointerTypes>>>,
    Equals<typeof other, Option<Field>>
] = [true, true, true]
export const index: number = box.index.getValue()
`

const compile = (directory: string): ReadonlyArray<string> => {
    const program = ts.createProgram([path.join(directory, "usage.ts")], {
        strict: true, noEmit: true, skipLibCheck: true, target: ts.ScriptTarget.ES2022,
        module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler,
        paths: {
            "@opendaw/lib-box": [require.resolve("@opendaw/lib-box").replace(/index\.js$/, "index.d.ts")],
            "@opendaw/lib-std": [require.resolve("@opendaw/lib-std").replace(/index\.js$/, "index.d.ts")]
        }
    })
    return ts.getPreEmitDiagnostics(program).map(diagnostic => ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"))
}

describe("plugin types", () => {
    it("types Fold's own fields by name and compiles against lib-box", () => {
        const directory = mkdtempSync(path.join(tmpdir(), "plugin-types-"))
        writeFileSync(path.join(directory, "types.d.ts"), renderTypes(readJson("plugin.json"), readJson("schema.json")))
        writeFileSync(path.join(directory, "usage.ts"), USAGE)
        expect(compile(directory)).toEqual([])
    }, 60000)
    it("leaves the common fields to the box class and documents every own field", () => {
        const text = renderTypes(readJson("plugin.json"), readJson("schema.json"))
        expect(text).toContain("export interface FoldDeviceBox extends EffectDeviceSchemaBox")
        expect(text).not.toMatch(/readonly (host|index|label|enabled|minimized):/)
        expect(text.match(/\/\*\* .+ \*\/\n {4}readonly /g)?.length).toBe(3)
    })
    it("types an instrument, nested objects and arrays, and documents fields without a description", () => {
        const schema = {
            class: {
                name: "ToyDeviceBox", fields: {
                    1: {type: "pointer", name: "host"}, 3: {type: "string", name: "label"},
                    10: {type: "float32", name: "cutoff", value: 1000, constraints: {min: 20, max: 20000, scaling: "exponential"}, unit: "Hz"},
                    11: {type: "object", name: "envelope", class: {name: "Envelope", fields: {1: {type: "boolean", name: "loop", value: false}}}},
                    12: {type: "array", name: "steps", length: 4, element: {type: "int32", constraints: {length: 16}}},
                    13: {type: "reserved", name: "gone"},
                    14: {type: "bytes", name: "state"}
                }
            },
            tags: {"device-type": "instrument"}
        }
        const text = renderTypes({id: "acme.toy", version: "1.0.0", description: "A toy", boxType: "ToyDeviceBox"}, [schema])
        expect(text).toContain("export interface ToyDeviceBox extends InstrumentDeviceSchemaBox")
        expect(text).toContain("/** cutoff: 20 to 20000 Hz, default 1000 */")
        expect(text).toContain("readonly envelope: ToyDeviceBoxEnvelope")
        expect(text).toContain("export interface ToyDeviceBoxEnvelope extends SchemaObjectField")
        expect(text).toContain("readonly steps: ArrayField<Int32Field<PointerTypes>>")
        expect(text).toContain("readonly state: ByteArrayField<PointerTypes>")
        expect(text).not.toContain("gone")
        expect(text).not.toContain("readonly label")
    })
    it("types a MIDI effect and a device without a kind, and documents every constraint shape", () => {
        const fields = {
            10: {type: "int32", name: "mode", value: 0, constraints: {length: 4}},
            11: {type: "float32", name: "gain", constraints: "decibel", unit: "dB"},
            12: {type: "int32", name: "rate", constraints: {values: [1, 2, 4]}},
            13: {type: "string", name: "title"},
            18: {type: "string", name: "shape", value: "a", values: ["a", "b"]},
            19: {type: "string", name: "curve", values: ["x"], description: "The curve"},
            14: {type: "pointer", name: "target"},
            15: {type: "field", name: "input"},
            16: {type: "matrix", name: "grid"},
            17: {type: "boolean", name: "flag", deprecated: true}
        }
        const midi = renderTypes({id: "acme.midi", version: "1.0.0", description: "Notes", boxType: "MidiDeviceBox"},
            [{class: {name: "MidiDeviceBox", fields}, tags: {"device-type": "midi-effect"}}])
        expect(midi).toContain("export interface MidiDeviceBox extends EffectDeviceSchemaBox")
        const text = renderTypes({id: "acme.util", version: "1.0.0", description: "A utility", boxType: "util-device"},
            [{class: {name: "util-device", fields}}])
        expect(text).toContain("export interface UtilDevice extends DeviceSchemaBox")
        expect(text).toContain("/** mode: 0 to 3, default 0 */")
        expect(text).toContain("/** gain: decibel dB */")
        expect(text).toContain("/** rate: one of 1, 2, 4 */")
        expect(text).toContain("/** title */\n    readonly title: StringField<PointerTypes>")
        expect(text).toContain("readonly target: PointerField<PointerTypes>")
        expect(text).toContain("readonly input: Field<PointerTypes>")
        expect(text).toContain("readonly grid: Field\n")
        expect(text).toContain('/** shape: default "a" (one of "a", "b") */')
        expect(text).toContain('/** The curve (one of "x") */')
        expect(text).not.toContain("flag")
    })
    it("types the plugin's other boxes on SchemaBox and refuses a list without the device box", () => {
        const manifest = {id: "acme.lanes", version: "1.0.0", description: "Lanes", boxType: "LanesDeviceBox"}
        const text = renderTypes(manifest, [
            {class: {name: "LaneBox", fields: {1: {type: "pointer", name: "device"}, 2: {type: "int32", name: "note", value: 60}}}},
            {class: {name: "LanesDeviceBox", fields: {10: {type: "int32", name: "pattern", value: 0}}}, tags: {"device-type": "midi-effect"}}
        ])
        expect(text.indexOf("export interface LanesDeviceBox extends EffectDeviceSchemaBox"))
            .toBeLessThan(text.indexOf("export interface LaneBox extends SchemaBox"))
        expect(text).toContain("/** Lanes */\nexport interface LanesDeviceBox")
        expect(text).toContain("readonly device: PointerField<PointerTypes>")
        expect(text).toContain("import type {EffectDeviceSchemaBox, Field, Int32Field, PointerField, PointerTypes, SchemaBox}")
        expect(() => renderTypes(manifest, [])).toThrow(/acme.lanes: schema.json declares no 'LanesDeviceBox'/)
        expect(() => renderTypes(manifest, {})).toThrow(/declares no 'LanesDeviceBox'/)
    })
    it("writes types.d.ts next to each plugin's other files", () => {
        const outDir = mkdtempSync(path.join(tmpdir(), "plugin-types-out-"))
        const fold = path.join(outDir, "opendaw.fold", "types.d.ts")
        expect(buildTypes(outDir)).toContain(fold)
        expect(readFileSync(fold, "utf8")).toBe(renderTypes(readJson("plugin.json"), readJson("schema.json")))
    })
})
