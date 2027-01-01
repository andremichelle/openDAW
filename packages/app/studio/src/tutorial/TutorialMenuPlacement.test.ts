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
    it("reads the rectangle of an element, which has its values in getters", () => {
        class ElementRect {
            get x() {return 280}
            get y() {return 300}
            get width() {return 150}
            get height() {return 400}
        }
        expect(TutorialMenuPlacement.avoid(layoutAt(350), card, new ElementRect(), viewport).x).toBe(682)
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
    it("goes to the bottom corner on the wider side when a window leaves no room beside it", () => {
        const window = {x: 192, y: 52, width: 1133, height: 720}
        expect(TutorialMenuPlacement.avoidWindow(layoutAt(580), card, window, {width: 1512, height: 806}))
            .toEqual({x: 8, y: 598, side: undefined, notch: 140})
        expect(TutorialMenuPlacement.avoidWindow(layoutAt(580), card, {...window, x: 100}, {width: 1512, height: 806}).x).toBe(1224)
    })
    it("does not cover what the step is about beside the window either", () => {
        const window = {x: 400, y: 0, width: 300, height: 700}
        const screen = {width: 1512, height: 806}
        const layout = layoutAt(500)
        const target = {x: 900, y: layout.y + 10, width: 60, height: 24}
        expect(TutorialMenuPlacement.avoidWindow(layout, card, window, screen).x).toBe(712)
        expect(TutorialMenuPlacement.avoidWindow(layout, card, window, screen, target).x).toBe(400 - card.width - 12)
    })
    it("does not go to a corner that covers what the step is about", () => {
        const window = {x: 192, y: 52, width: 1133, height: 720}
        const screen = {width: 1512, height: 806}
        const target = (x: number, width: number) => ({x, y: 700, width, height: 40})
        const layout = layoutAt(580)
        expect(TutorialMenuPlacement.avoidWindow(layout, card, window, screen, target(200, 60)).x).toBe(1224)
        expect(TutorialMenuPlacement.avoidWindow(layout, card, window, screen, target(700, 60)).x).toBe(8)
        expect(TutorialMenuPlacement.avoidWindow(layout, card, window, screen, target(100, 1300))).toBe(layout)
    })
    it("stays when neither side has room", () => {
        const layout = layoutAt(100)
        expect(TutorialMenuPlacement.avoid(layout, card, menuAt(100), {width: 600, height: 860})).toBe(layout)
    })
})
