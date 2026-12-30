// The names of object A follow the exciter, in the order of the engine's `string_type` (pluck.rs) and pipe table (wind.rs).
import {readFileSync} from "node:fs"
import * as path from "node:path"
import {describe, expect, it} from "vitest"
import {KorpusLabels} from "../../../../../crates/stock-devices/device-korpus/editor/KorpusLabels"

const schema = readFileSync(path.resolve(__dirname, "../../../../../crates/stock-devices/device-korpus/schema.json"), "utf8")
const materials = ["Marimba", "Vibraphone", "Bell", "Membrane", "Plate", "Piano Wire"]
const names = (exciter: number) => materials.map((material, index) => KorpusLabels.objectA(exciter, index, material))

describe("KorpusLabels", () => {
    it("names the material for Strike, Breath and Bow", () => {
        for (const exciter of [0, 1, 2]) {expect(names(exciter)).toEqual(materials)}
    })
    it("names the string for Pick", () =>
        expect(names(3)).toEqual(["Nylon", "Steel", "Chime", "Banjo", "Guitar", "Wire"]))
    it("names the pipe for Wind", () =>
        expect(names(4)).toEqual(["Bamboo", "Silver", "Whistle", "Husky", "Breathy", "Reed"]))
    it("matches the exciter order of the schema", () =>
        expect(schema.replace(/\s/g, "")).toContain('["Strike","Breath","Bow","Pick","Wind"]'))
})
