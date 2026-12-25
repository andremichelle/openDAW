import {describe, expect, it} from "vitest"
import schema from "../../../../../crates/stock-devices/device-didgeridoo/schema.json"
import {DidgeridooDefaults} from "../../../../../crates/stock-devices/device-didgeridoo/editor/DidgeridooDefaults"
import {DidgeridooSounds} from "../../../../../crates/stock-devices/device-didgeridoo/editor/DidgeridooPlayer"
import {DidgeridooField} from "../../../../../crates/stock-devices/device-didgeridoo/editor/DidgeridooField"

const camel = (name: string) => name.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase())
const parameters = Object.values(schema[0].class.fields).flatMap(field => "parameter" in field && "value" in field ? [field] : [])
const sounds = DidgeridooSounds.flatMap(group => group.sounds)

describe("Didgeridoo", () => {
    it("knows the defaults of its schema", () =>
        expect(DidgeridooDefaults).toEqual(Object.fromEntries(parameters.filter(({name}) => !["pitch", "drone", "volume"].includes(name))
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

    it("has a place of its own for everything and finds the mouth again", () => {
        const {Large, Small, openAt, placeOf, tongueAt} = DidgeridooField;
        [Large, Small].forEach(({rhythms, speed, mouth, calls}) => {
            const boxes = [...rhythms, ...speed, mouth, ...calls]
            boxes.forEach((box, index) => boxes.slice(index + 1).forEach(other =>
                expect(box.x + box.width <= other.x || other.x + other.width <= box.x || box.y + box.height <= other.y || other.y + other.height <= box.y).toBe(true)))
            const place = placeOf(mouth, 0.3, 0.8)
            expect(tongueAt(mouth, place)).toBeCloseTo(0.3)
            expect(openAt(mouth, place)).toBeCloseTo(0.8)
        })
    })
})
