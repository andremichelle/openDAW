import {describe, expect, it} from "vitest"
import schema from "../../../../../crates/stock-devices/device-zappel/schema.json"
import {ZappelDefaults} from "../../../../../crates/stock-devices/device-zappel/editor/ZappelDefaults"
import {ZappelGrooves} from "../../../../../crates/stock-devices/device-zappel/editor/ZappelGrooves"
import {ZappelKeys} from "../../../../../crates/stock-devices/device-zappel/editor/ZappelKeys"
import {ZappelLabels} from "../../../../../crates/stock-devices/device-zappel/editor/ZappelLabels"
import {ZappelPattern} from "../../../../../crates/stock-devices/device-zappel/editor/ZappelPattern"
import {ZappelRoll} from "../../../../../crates/stock-devices/device-zappel/editor/ZappelRoll"

const camel = (name: string) => name.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase())
const parameters = Object.values(schema[0].class.fields).flatMap(field => "parameter" in field && "value" in field ? [field] : [])
const ranges = new Map(parameters.map(({name, ...field}): [string, readonly [number, number]] => {
    const constraints = "constraints" in field ? field.constraints : "unipolar"
    return [camel(name), typeof constraints === "string" ? [constraints === "bipolar" ? -1 : 0, 1] : [constraints.min, constraints.max]]
}))

describe("Zappel", () => {
    it("knows the defaults of its schema", () =>
        expect(ZappelDefaults).toEqual(Object.fromEntries(parameters.map(({name, value}) => [camel(name), value]))))

    it("packs and unpacks a step", () => {
        const step = {on: true, place: 14, magic: 12, value: 7, loudness: 2, length: 1}
        expect(ZappelPattern.unpack(ZappelPattern.pack(step))).toEqual(step)
        expect(ZappelPattern.unpack(0)).toEqual(ZappelPattern.Empty)
    })

    it("names every sound the tracks have and every knob", () => {
        ZappelLabels.Tracks.forEach(({sounds}, track) => {
            expect(sounds.length - 1).toBe(ranges.get(ZappelPattern.pathOf(track, "Sound"))?.[1])
            sounds.forEach(({start, knobs}) => expect([start.length, knobs.length]).toEqual([4, 4]))
            ZappelLabels.Pages.forEach(({paths}) => paths.forEach(path => expect(ZappelDefaults).toHaveProperty(ZappelPattern.pathOf(track, path))))
        })
        ZappelLabels.Mixer.paths.forEach(path => expect(ZappelDefaults).toHaveProperty(path))
        expect(ZappelLabels.Scales.length - 1).toBe(ranges.get("scale")?.[1])
        expect(ZappelLabels.Magics.length - 1 + ZappelLabels.Touches.length).toBe(ZappelKeys.Whites)
        expect(ZappelLabels.Magics.every(({values}) => values.length <= ZappelKeys.Blacks)).toBe(true)
    })

    it("has grooves of their own name within the ranges", () => {
        expect(new Set(ZappelGrooves.All.map(({name}) => name)).size).toBe(ZappelGrooves.All.length)
        ZappelGrooves.All.forEach(({name, knobs, parts}) => {
            expect(parts).toHaveLength(ZappelPattern.Tracks)
            Object.entries(Object.assign({}, knobs, ...parts.map(ZappelGrooves.knobsOf))).forEach(([knob, value]) => {
                const [min, max] = ranges.get(knob) ?? [1, 0]
                expect(Number(value), `${name} ${knob}`).toBeGreaterThanOrEqual(min)
                expect(Number(value), `${name} ${knob}`).toBeLessThanOrEqual(max)
            })
            parts.forEach((part, track) => ZappelGrooves.wordsOf(part, track).forEach(word => {
                expect(ZappelPattern.pack(ZappelPattern.unpack(word))).toBe(word)
                expect(ZappelPattern.unpack(word).place).toBeLessThan(ZappelPattern.Places)
            }))
        })
    })

    it("finds the key under a finger", () => {
        expect([0, 6, 13].map(white => ZappelKeys.keyAt((white + 0.5) / 14, 0.9))).toEqual([0, 6, 13])
        expect(ZappelKeys.keyAt(1 / 14, 0.2)).toBe(14)
        expect(ZappelKeys.keyAt(4 / 14, 0.2)).toBeUndefined()
        expect(ZappelKeys.keyAt(1.2, 0.2)).toBeUndefined()
        const tones = Array.from({length: ZappelKeys.Count}, (_, key) => ZappelKeys.toneOf(key)).sort((left, right) => left - right)
        expect(tones).toEqual(Array.from({length: ZappelKeys.Count}, (_, index) => index - 7))
        expect(ZappelKeys.BlackAfter.map(white => ZappelKeys.toneOf(white) + 1)).toEqual(ZappelKeys.BlackAfter.map((_, black) => ZappelKeys.toneOf(14 + black)))
    })

    it("keeps the tracks apart in the piano roll", () => {
        const zones = Array.from({length: ZappelPattern.Tracks}, (_, track) =>
            new Set(Array.from({length: 36}, (_, index) => ZappelPattern.zoneKey(track, index - 12))))
        zones.forEach((zone, track) => zones.slice(track + 1).forEach(other => expect(Array.from(zone).some(key => other.has(key))).toBe(false)))
        expect(ZappelPattern.zoneKey(5, 0)).toBe(72)
    })

    it("walks through the steps as the engine does", () => {
        const step = {...ZappelPattern.Empty, on: true}
        const steps = [{...step, magic: 2, value: 1}, step]
        expect([0, 1, 2, 3, 4].map(index => ZappelRoll.placeAt(steps, index).slot)).toEqual([0, 0, 0, 1, 0])
        expect(ZappelRoll.placeAt(steps, 7)).toEqual({slot: 1, round: 1, before: 3, hits: 4})
        expect(ZappelRoll.placeAt([ZappelPattern.Empty, step], 3)).toEqual({slot: 1, round: 1, before: 0, hits: 1})
    })
})
