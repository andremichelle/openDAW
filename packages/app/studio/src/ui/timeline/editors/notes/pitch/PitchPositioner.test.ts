import {describe, expect, it, vi} from "vitest"
import {PitchPositioner} from "./PitchPositioner"

// the scrollbars bring style sheets along
vi.hoisted(() => {
    Reflect.set(globalThis, "CSSStyleSheet", class {
        cssRules = [{}]
        replaceSync() {}
    })
    Reflect.set(globalThis, "document", {adoptedStyleSheets: []})
})

const create = (rows: ReadonlyArray<number>): PitchPositioner => {
    const positioner = new PitchPositioner()
    positioner.height = 200
    positioner.centerNote = 60
    positioner.rows = rows
    return positioner
}

vi.mock("@opendaw/lib-dom", async original => {
    const module = await original<typeof import("@opendaw/lib-dom")>()
    return {...module, Html: {...module.Html, adoptStyleSheet: () => ""}}
})

describe("PitchPositioner", () => {
    it.each([{rows: []}, {rows: [36, 38, 42, 60]}])("finds the pitch of each row in $rows", ({rows}) => {
        const positioner = create(rows)
        for (const pitch of positioner.visibleRows) {
            const y = positioner.pitchToY(pitch)
            expect(positioner.yToPitch(y + 1)).toBe(pitch)
            expect(positioner.yToPitch(y + positioner.noteHeight - 1)).toBe(pitch)
        }
    })
    it.each([{rows: []}, {rows: [36, 38, 42, 60]}])("axis values keep their place in $rows", ({rows}) => {
        const {valueAxis, rows: visible, noteHeight} = create(rows)
        const top = create(rows).pitchToY(visible[visible.length - 1])
        for (let y = Math.max(0, top); y < Math.min(200, top + visible.length * noteHeight); y += 3) {
            expect(valueAxis.valueToAxis(valueAxis.axisToValue(y))).toBeCloseTo(y)
        }
    })
    it("shows all rows again when nothing is left to fold", () => {
        const positioner = create([36, 38])
        expect(positioner.isFolded).toBe(true)
        expect(positioner.totalHeight).toBe(2 * positioner.noteHeight)
        positioner.rows = []
        expect(positioner.isFolded).toBe(false)
        expect(positioner.totalHeight).toBe(128 * positioner.noteHeight)
    })
    it("keeps the height of the rows in its limits", () => {
        const positioner = create([])
        positioner.noteHeight = 100
        expect(positioner.noteHeight).toBe(PitchPositioner.MaxNoteHeight)
        positioner.noteHeight = 1
        expect(positioner.noteHeight).toBe(PitchPositioner.MinNoteHeight)
    })
})
