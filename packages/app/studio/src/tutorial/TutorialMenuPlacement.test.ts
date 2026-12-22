import {describe, expect, it} from "vitest"
import {CardLayout} from "@/ui/tour/TourPlacement"
import {TutorialMenuPlacement} from "./TutorialMenuPlacement"

const viewport = {width: 1500, height: 860}
const card = {width: 280, height: 200}
const layoutAt = (x: number): CardLayout => ({x, y: 330, side: "above", notch: 140})
const menuAt = (x: number) => ({x, y: 300, width: 150, height: 400})

describe("TutorialMenuPlacement", () => {
    it("leaves a card alone that no menu reaches", () => {
        const layout = layoutAt(800)
        expect(TutorialMenuPlacement.avoid(layout, card, menuAt(280), viewport)).toBe(layout)
        const before = layoutAt(20)
        expect(TutorialMenuPlacement.avoid(before, card, menuAt(400), viewport)).toBe(before)
    })
    it("goes to the right of the menu and its submenu, without a notch", () => {
        expect(TutorialMenuPlacement.avoid(layoutAt(350), card, menuAt(280), viewport)).toEqual({x: 682, y: 330, side: undefined, notch: 140})
    })
    it("goes to the left where the right has no room", () => {
        expect(TutorialMenuPlacement.avoid(layoutAt(1100), card, menuAt(1100), viewport).x).toBe(808)
    })
    it("makes room for the window of a plugin, only where the card would cover it", () => {
        const window = {x: 330, y: 190, width: 846, height: 525}
        expect(TutorialMenuPlacement.avoidWindow(layoutAt(277), card, window, viewport).x).toBe(1188)
        expect(TutorialMenuPlacement.avoidWindow(layoutAt(277), card, window, {...viewport, width: 1300}).x).toBe(38)
        const below = {...layoutAt(277), y: 720}
        expect(TutorialMenuPlacement.avoidWindow(below, card, window, viewport)).toBe(below)
    })
    it("stays when neither side has room", () => {
        const layout = layoutAt(100)
        expect(TutorialMenuPlacement.avoid(layout, card, menuAt(100), {width: 600, height: 860})).toBe(layout)
    })
})
