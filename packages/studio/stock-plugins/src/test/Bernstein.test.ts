import {describe, expect, it} from "vitest"
import schema from "../../../../../crates/stock-devices/device-bernstein/schema.json"
import {BernsteinDefaults} from "../../../../../crates/stock-devices/device-bernstein/editor/BernsteinDefaults"
import {BernsteinResponse} from "../../../../../crates/stock-devices/device-bernstein/editor/BernsteinResponse"
import {BernsteinKeyboard} from "../../../../../crates/stock-devices/device-bernstein/editor/BernsteinKeyboard"
import {BernsteinLabels} from "../../../../../crates/stock-devices/device-bernstein/editor/BernsteinLabels"
import {BernsteinSounds} from "../../../../../crates/stock-devices/device-bernstein/editor/BernsteinSounds"

const camel = (name: string) => name.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase())
const parameters = Object.values(schema[0].class.fields).flatMap(field => "parameter" in field && "value" in field ? [field] : [])
const sounds = BernsteinSounds.flatMap(group => group.sounds)

describe("Bernstein", () => {
    it("knows the defaults of its schema", () =>
        expect(BernsteinDefaults).toEqual(Object.fromEntries(parameters.map(({name, value}) => [camel(name), value]))))

    it("has sounds of their own name within the ranges", () => {
        expect(new Set(sounds.map(({name}) => name)).size).toBe(sounds.length)
        const ranges = new Map(parameters.map(({name, ...field}): [string, readonly [number, number]] => {
            const constraints = "constraints" in field ? field.constraints : "unipolar"
            return [camel(name), typeof constraints === "string" ? [0, 1] : [constraints.min, constraints.max]]
        }))
        sounds.forEach(({name, knobs}) => Object.entries(knobs).forEach(([knob, value]) => {
            const [min, max] = ranges.get(knob) ?? [1, 0]
            expect(Number(value), `${name} ${knob}`).toBeGreaterThanOrEqual(min)
            expect(Number(value), `${name} ${knob}`).toBeLessThanOrEqual(max)
        }))
    })

    it("shows only knobs that exist", () => {
        const {Blocks, Knobs, Play, Strip} = BernsteinLabels
        const shown = [...Blocks.flatMap(blocks => blocks.flatMap(({knobs}) => knobs)), ...Play.map(([path]) => path), ...Strip]
        shown.forEach(path => expect(Knobs).toHaveProperty(path))
        Object.keys(Knobs).forEach(path => expect(BernsteinDefaults).toHaveProperty(path))
    })

    it("draws low passes that fall and peak with resonance", () => {
        for (const model of [0, 1, 2, 3]) {
            expect(BernsteinResponse.gain(model, 0.01, 0, 0)).toBeCloseTo(1, 1)
            expect(BernsteinResponse.gain(model, 10, 0, 0)).toBeLessThan(0.02)
            expect(BernsteinResponse.gain(model, 1, 0.9, 0)).toBeGreaterThan(BernsteinResponse.gain(model, 0.01, 0.9, 0))
        }
        expect(BernsteinResponse.gain(3, 1, 0, 0.5)).toBeCloseTo(0, 5)
    })

    it("finds the black and the white keys", () => {
        const middle = (white: number) => (white + 0.5) / 15
        expect([0, 1, 2, 3, 4, 5, 6, 7, 14].map(white => BernsteinKeyboard.keyAt(middle(white), 0.9))).toEqual([0, 2, 4, 5, 7, 9, 11, 12, 24])
        expect([1, 2, 4, 5, 6, 8].map(right => BernsteinKeyboard.keyAt(right / 15, 0.2))).toEqual([1, 3, 6, 8, 10, 13])
        expect(BernsteinKeyboard.keyAt(3 / 15 + 0.001, 0.2)).toBe(5)
        expect(BernsteinKeyboard.keyAt(2, 0.9)).toBe(24)
    })
})
