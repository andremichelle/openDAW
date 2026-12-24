import {describe, expect, it} from "vitest"
import {KlangkreisExamples} from "../../../../../crates/stock-devices/device-klangkreis/editor/KlangkreisExamples"
import {KlangkreisPattern} from "../../../../../crates/stock-devices/device-klangkreis/editor/KlangkreisPattern"
import {KlangkreisStick} from "../../../../../crates/stock-devices/device-klangkreis/editor/KlangkreisStick"
import {KlangkreisVoices} from "../../../../../crates/stock-devices/device-klangkreis/editor/KlangkreisVoices"

const {bitOf, has, write} = KlangkreisPattern

describe("KlangkreisPattern", () => {
    it("keeps an accent only beside a sound", () => {
        const accented = write(0, "accent", 3, true)
        expect(has(accented, bitOf("strike", 3))).toBe(true)
        expect(write(accented, "strike", 3, false)).toBe(0)
        const rubbed = write(accented, "rub", 3, true)
        expect(has(write(rubbed, "strike", 3, false), bitOf("accent", 3))).toBe(true)
        expect(KlangkreisPattern.without(rubbed | bitOf("strike", 4), 3)).toBe(bitOf("strike", 4))
    })
    it("finds the nearest active step at any pace", () => {
        const all = new Array<number>(16).fill(0)
        expect(KlangkreisPattern.nearest(250, 480, all)).toBe(1)
        expect(KlangkreisPattern.nearest(3600, 240, all)).toBe(15)
        expect(KlangkreisPattern.nearest(240, 240, [0, KlangkreisPattern.Skipped, 0])).toBe(2)
    })
    it("has examples of sixteen steps for known voices", () => KlangkreisExamples.forEach(({name, lines, tunes}) => {
        expect(Object.values(lines).every(line => /^[xXrR.]{16}$/.test(line ?? "")), name).toBe(true)
        expect(Object.keys(lines).every(line => KlangkreisVoices.All.some(voice => voice.name === line)), name).toBe(true)
        expect(tunes?.length ?? 8, name).toBe(8)
    }))
    it("has a place of its own for each voice, inside the surface", () => {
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
        Array.from({length: 60}, () => stick.advance(1 / 60))
        expect(stick.advance(1 / 60)).toBe(0)
    })
})
