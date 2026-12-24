import {describe, expect, it} from "vitest"
import knarz from "../../../../../crates/stock-devices/device-knarz/schema.json"
import schnipsel from "../../../../../crates/stock-devices/device-schnipsel/schema.json"
import wumms from "../../../../../crates/stock-devices/device-wumms/schema.json"
import {KnarzHints} from "../../../../../crates/stock-devices/device-knarz/editor/KnarzHints"
import {KnarzPlayer, KnarzSounds} from "../../../../../crates/stock-devices/device-knarz/editor/KnarzSounds"
import {SchnipselHints} from "../../../../../crates/stock-devices/device-schnipsel/editor/SchnipselHints"
import {WummsHints} from "../../../../../crates/stock-devices/device-wumms/editor/WummsHints"
import {WummsPlayer, WummsSounds} from "../../../../../crates/stock-devices/device-wumms/editor/WummsSounds"

type Schema = ReadonlyArray<{ readonly class: { readonly fields: Readonly<Record<string, Field>> } }>
type Field = { readonly name: string, readonly type: string, readonly value?: unknown, readonly parameter?: object, readonly constraints?: string | { readonly min?: number, readonly max?: number, readonly values?: ReadonlyArray<number>, readonly length?: number } }

const camel = (name: string) => name.replace(/-(.)/g, (_, letter: string) => letter.toUpperCase())
const parametersOf = (schema: Schema): ReadonlyMap<string, Field> =>
    new Map(Object.values(schema[0].class.fields).filter(field => "parameter" in field).map(field => [camel(field.name), field]))
const rangeOf = ({constraints}: Field): readonly [number, number] => typeof constraints === "object"
    ? [constraints.min ?? Math.min(...constraints.values ?? [0]), constraints.max ?? Math.max(...constraints.values ?? [1])] : [0, 1]

describe("sounds of the machines", () => {
    const machines = [{name: "Wumms", schema: wumms, sounds: WummsSounds, player: WummsPlayer}, {name: "Knarz", schema: knarz, sounds: KnarzSounds, player: KnarzPlayer}]
    machines.forEach(({name, schema, sounds, player}) => {
        it(`${name} has sounds of their own name within the ranges`, () => {
            const parameters = parametersOf(schema)
            const all = sounds.flatMap(group => group.sounds)
            expect(new Set(all.map(sound => sound.name)).size).toBe(all.length)
            all.forEach(sound => Object.entries(sound.knobs).forEach(([knob, value]) => {
                const field = parameters.get(knob)
                expect(field, `${sound.name} ${knob}`).toBeDefined()
                if (field === undefined || typeof value === "boolean") {return}
                const [min, max] = rangeOf(field)
                expect(value, `${sound.name} ${knob}`).toBeGreaterThanOrEqual(min)
                expect(value, `${sound.name} ${knob}`).toBeLessThanOrEqual(max)
            }))
        })

        it(`${name} begins with its first sound`, () => {
            const parameters = parametersOf(schema)
            const values = new Map(Array.from(parameters, ([path, {value, type}]) => [path, type === "boolean" ? value ?? false : value]))
            expect(Object.entries(player.defaults).map(([path, value]) => [path, values.get(path)])).toEqual(Object.entries(player.defaults))
            expect(sounds[0].sounds[0].knobs).toEqual({})
        })
    })
})

describe("hints of the machines", () => {
    it("explain every knob", () => {
        const knobs = (schema: Schema) => Array.from(parametersOf(schema)).filter(([, {type}]) => type === "float32").map(([path]) => path)
        expect(knobs(wumms).filter(path => WummsHints(path) === undefined)).toEqual([])
        expect(knobs(knarz).filter(path => KnarzHints(path) === undefined)).toEqual([])
        expect(knobs(schnipsel).filter(path => SchnipselHints(path) === undefined)).toEqual([])
        expect(SchnipselHints("part10Sample")).toBe(SchnipselHints("part1Sample"))
    })
})
