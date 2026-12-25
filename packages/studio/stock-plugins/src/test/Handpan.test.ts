import {describe, expect, it} from "vitest"
import schema from "../../../../../crates/stock-devices/device-handpan/schema.json"
import {HandpanDefaults} from "../../../../../crates/stock-devices/device-handpan/editor/HandpanDefaults"
import {HandpanSounds} from "../../../../../crates/stock-devices/device-handpan/editor/HandpanPlayer"
import {HandpanField} from "../../../../../crates/stock-devices/device-handpan/editor/HandpanField"
import {HandpanScales} from "../../../../../crates/stock-devices/device-handpan/editor/HandpanScales"

const camel = (name: string) => name.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase())
const parameters = Object.values(schema[0].class.fields).flatMap(field => "parameter" in field && "value" in field ? [field] : [])
const sounds = HandpanSounds.flatMap(group => group.sounds)

describe("Handpan", () => {
    it("knows the defaults of its schema", () =>
        expect(HandpanDefaults).toEqual(Object.fromEntries(parameters.filter(({name}) => !["pitch", "drone", "volume"].includes(name))
            .map(({name, value}) => [camel(name), value]))))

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

    it("has a place of its own for every field, on the steel", () => {
        const {Count, Large, Small, distance, fieldOf, indexAt} = HandpanField;
        [Large, Small].forEach(({body, kinds}) => {
            const fields = Array.from({length: Count}, (_, field) => fieldOf(body, field))
            fields.forEach((oval, field) => {
                expect(indexAt(body, oval)).toBe(field)
                expect(distance(body, {x: oval.x, y: oval.y + Math.sign(oval.y - body.y) * oval.radiusY})).toBeLessThan(1)
                fields.slice(field + 1).forEach(other => expect(Math.hypot(
                    (oval.x - other.x) / (oval.radiusX + other.radiusX), (oval.y - other.y) / (oval.radiusY + other.radiusY))).toBeGreaterThan(1))
            })
            kinds.forEach(({x, y, width, height}) => [x, x + width].forEach(side => expect(distance(body, {x: side, y: y + height})).toBeGreaterThan(1)))
        })
    })

    it("climbs in every scale", () => HandpanScales.All.forEach(({steps}, scale) => {
        expect(steps.length).toBe(HandpanField.Count)
        steps.slice(1).forEach((_, index) => expect(HandpanScales.ratioOf(scale, index + 1)).toBeGreaterThan(HandpanScales.ratioOf(scale, index)))
    }))
})
