// The script declarations of the stock plugins are generated from each plugin's manifest and schema
// (plans/opendaw-plugins.md, section 6.2): the generated file must be current, the flattened declarations the code
// editor reads must hold every plugin's interface and its entry in the effects map.
import {readFileSync} from "node:fs"
import {fileURLToPath} from "node:url"
import {describe, expect, it} from "vitest"
import {PLUGIN_API_FILE, renderPluginApi} from "../../scripts/plugin-api"
import {createFixture} from "./Fixture"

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
        expect(generated).not.toMatch(/\b(host|index|label|enabled|minimized):/)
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
                        15: field("band", "object")
                    }
                }
            }
        }, {manifest: {key: "Notes", kind: "midi-effect"}, schema: {}}, {manifest: "not an object", schema: []}])
        expect(generated).toContain("export interface ProbeEffect extends AudioEffect {")
        expect(generated).toContain("    /** Bypass */\n    bypass: boolean")
        expect(generated).toContain("    /** comment */\n    comment: string")
        expect(generated).toContain("    /** steps */\n    steps: int")
        expect(generated).toContain(`import type {int} from "@opendaw/lib-std"`)
        expect(generated).not.toMatch(/\b(host|index|label|target|old|band):/)
        expect(generated).not.toContain("Notes")
        expect(renderPluginApi([{manifest: {key: "Flag", kind: "audio-effect"}, schema: {class: {fields: {10: field("on", "boolean")}}}}]))
            .not.toContain("@opendaw/lib-std")
    })
})
