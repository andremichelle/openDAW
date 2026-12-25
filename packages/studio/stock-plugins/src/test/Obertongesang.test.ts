import {describe, expect, it} from "vitest"
import schema from "../../../../../crates/stock-devices/device-obertongesang/schema.json"
import {ObertongesangDefaults} from "../../../../../crates/stock-devices/device-obertongesang/editor/ObertongesangDefaults"
import {ObertongesangSounds} from "../../../../../crates/stock-devices/device-obertongesang/editor/ObertongesangPlayer"
import {DroneStage} from "../../../../../crates/stock-devices/synth-parts/editor/DroneStage"
import {ObertongesangSky} from "../../../../../crates/stock-devices/device-obertongesang/editor/ObertongesangSky"

const camel = (name: string) => name.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase())
const parameters = Object.values(schema[0].class.fields).flatMap(field => "parameter" in field && "value" in field ? [field] : [])
const sounds = ObertongesangSounds.flatMap(group => group.sounds)

describe("Obertongesang", () => {
    it("knows the defaults of its schema", () =>
        expect(ObertongesangDefaults).toEqual(Object.fromEntries(parameters.filter(({name}) => !["pitch", "drone", "volume"].includes(name))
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

    it("finds every star again at its place", () => {
        const {Lowest, Highest, isSky, overtoneAt, placeOf} = ObertongesangSky
        Array.from({length: Highest - Lowest + 1}, (_, index) => index + Lowest).forEach(overtone => {
            const place = placeOf(overtone)
            expect(overtoneAt(place)).toBe(overtone)
            expect(isSky(place)).toBe(true)
            expect(place.x > 40 && place.x < DroneStage.Width - 40 && place.y > 40 && place.y < DroneStage.Height - 40).toBe(true)
        })
        expect(isSky(ObertongesangSky.Mouth)).toBe(false)
        expect([overtoneAt({x: 10, y: 589}), overtoneAt({x: 1190, y: 589})]).toEqual([Lowest, Highest])
    })
})
