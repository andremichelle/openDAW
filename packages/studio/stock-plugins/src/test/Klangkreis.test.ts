import {describe, expect, it} from "vitest"
import {KlangkreisMoods} from "../../../../../crates/stock-devices/device-klangkreis/editor/KlangkreisMoods"
import {KlangkreisStick} from "../../../../../crates/stock-devices/device-klangkreis/editor/KlangkreisStick"
import {KlangkreisVoices} from "../../../../../crates/stock-devices/device-klangkreis/editor/KlangkreisVoices"

describe("Klangkreis", () => {
    it("has moods that set all of the eight and the same knobs", () => KlangkreisMoods.forEach(({name, sings, tunes, knobs}) => {
        expect([sings.length, tunes.length], name).toEqual([8, 8])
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
