import {describe, expect, it} from "vitest"
import schema from "../../../../../crates/stock-devices/device-murmel/schema.json"
import {MurmelDefaults} from "../../../../../crates/stock-devices/device-murmel/editor/MurmelDefaults"
import {MurmelLabels} from "../../../../../crates/stock-devices/device-murmel/editor/MurmelLabels"
import {MarbleKnob} from "../../../../../crates/stock-devices/synth-parts/editor/MarbleKnob"
import {MurmelSounds} from "../../../../../crates/stock-devices/device-murmel/editor/MurmelSounds"

const camel = (name: string) => name.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase())
const parameters = Object.values(schema[0].class.fields).flatMap(field => "parameter" in field && "value" in field ? [field] : [])
const sounds = MurmelSounds.flatMap(group => group.sounds)

describe("Murmel", () => {
    it("knows the defaults of its schema", () =>
        expect(MurmelDefaults).toEqual(Object.fromEntries(parameters.map(({name, value}) => [camel(name), value]))))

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

    it("has four known knobs on every page and sensible places for them", () => {
        const {Pages, knobsOf} = MurmelLabels
        Pages.forEach(page => {
            page.paths.forEach(path => expect(MurmelDefaults).toHaveProperty(path))
            page.choice?.kinds.forEach(({start}, kind) => {
                start.forEach(value => expect(value >= 0 && value <= 1).toBe(true))
                expect(knobsOf(page, kind)).toHaveLength(4)
            })
        })
        expect(["0", "0.34", "1"].map(value => MarbleKnob.stepOf(["A", "B", "C"], Number(value)))).toEqual(["A", "B", "C"])
    })

    it("offers as many kinds as the schema knows", () => {
        const highest = new Map(parameters.flatMap(({name, ...field}) =>
            "constraints" in field && typeof field.constraints !== "string" ? [[camel(name), field.constraints.max] as const] : []))
        MurmelLabels.Pages.forEach(({choice}) => {if (choice !== undefined) {expect(choice.kinds.length - 1).toBe(highest.get(choice.path))}})
        expect(MurmelLabels.Targets.length - 1).toBe(highest.get("wobbleTarget"))
    })
})
