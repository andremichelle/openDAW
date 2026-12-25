import {describe, expect, it} from "vitest"
import {NamedFrequencies} from "../../../../../crates/stock-devices/synth-parts/editor/NamedFrequencies"
import {KlangkreisFrequencies} from "../../../../../crates/stock-devices/device-klangkreis/editor/KlangkreisFrequencies"
import {KlangkreisMoods} from "../../../../../crates/stock-devices/device-klangkreis/editor/KlangkreisMoods"
import {KlangkreisStick} from "../../../../../crates/stock-devices/device-klangkreis/editor/KlangkreisStick"
import {KlangkreisVoices} from "../../../../../crates/stock-devices/device-klangkreis/editor/KlangkreisVoices"

describe("Klangkreis", () => {
    it("sounds each known frequency itself with the others in pure intervals", () => {
        const {Solfeggio, Planets, Concert} = NamedFrequencies
        const {harmony, hertzOf} = KlangkreisFrequencies;
        [...Solfeggio, ...Planets, ...Concert, {hertz: 40, hint: "low"}, {hertz: 270, hint: "gap"}, {hertz: 3000, hint: "high"}].forEach(({hertz}) => {
            const tunes = harmony(hertz)
            expect(tunes.every(tune => Math.abs(tune) <= 12), `${hertz}`).toBe(true)
            const sounding = tunes.map((tune, voice) => hertzOf(voice, tune)).filter((_, voice) => KlangkreisVoices.All[voice].pitched)
            expect(Math.min(...sounding.map(value => Math.abs(value - hertz))), `${hertz}`).toBeLessThan(0.001)
            // apart from octaves only the root, third, fifth and sixth
            const pure = [0, Math.log2(5 / 4), Math.log2(3 / 2), Math.log2(5 / 3), 1]
            sounding.forEach(value => {
                const interval = Math.log2(value / hertz)
                const within = interval - Math.floor(interval)
                expect(Math.min(...pure.map(expected => Math.abs(within - expected))), `${hertz} ${value}`).toBeLessThan(0.0001)
            })
        })
    })
    it("gives each of the first eight its own frequency", () => {
        const {Solfeggio} = NamedFrequencies
        const {harmony, hertzOf} = KlangkreisFrequencies
        Solfeggio.filter(({hertz}) => hertz !== 285).forEach(({hertz}) =>
            expect(new Set(harmony(hertz).slice(0, 8).map((tune, voice) => Math.round(hertzOf(voice, tune)))).size, `${hertz}`).toBe(8))
    })
    it("folds a frequency out of reach by octaves", () => {
        const {tuneTo, hertzOf} = KlangkreisFrequencies
        expect(hertzOf(0, tuneTo(0, 528))).toBeCloseTo(132)
        expect(hertzOf(5, tuneTo(5, 528))).toBeCloseTo(528)
    })
    it("has moods that set all voices and the same knobs", () => KlangkreisMoods.forEach(({name, sings, tunes, knobs}) => {
        expect([sings.length, tunes.length], name).toEqual([KlangkreisVoices.All.length, KlangkreisVoices.All.length])
        expect(sings.some(sing => sing > 0) && sings.every(sing => sing >= 0 && sing <= 1), name).toBe(true)
        expect(Object.keys(knobs).sort(), name).toEqual(Object.keys(KlangkreisMoods[0].knobs).sort())
    }))
    it("has a place of its own for each voice, on the lake", () => {
        const {All, Width, Height} = KlangkreisVoices
        All.forEach(({x, y, radius, name}, index) => {
            expect(x - radius >= 0 && x + radius <= Width && y - radius >= 0 && y + radius <= Height, name).toBe(true)
            All.slice(index + 1).forEach(other =>
                expect(Math.hypot(x - other.x, y - other.y), `${name} ${other.name}`).toBeGreaterThan(radius + other.radius))
        })
    })
    it("measures how fast a finger circles, across the seam as well", () => {
        const circle = (turnsPerSecond: number) => {
            const stick = new KlangkreisStick(1, 0)
            const speeds = Array.from({length: 60}, (_, frame) => {
                const angle = (frame + 1) / 60 * turnsPerSecond * Math.PI * 2
                stick.move(Math.cos(angle), Math.sin(angle))
                return stick.advance(1 / 60)
            })
            return {stick, speed: speeds[59]}
        }
        expect(circle(0.45).speed).toBeCloseTo(0.5, 1)
        expect(circle(-3).speed).toBeGreaterThan(0.95)
        const {stick} = circle(1)
        expect(stick.isCircling).toBe(true)
        Array.from({length: 60}, () => stick.advance(1 / 60))
        expect(stick.speed).toBe(0)
        const tap = new KlangkreisStick(1, 0)
        tap.move(1, 0.1)
        expect(tap.isCircling).toBe(false)
    })
})
