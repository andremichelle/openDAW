// @vitest-environment jsdom

import {afterEach, describe, expect, it, vi} from "vitest"

// jsdom parses no stylesheets, which the component adopts on import
vi.mock("@opendaw/lib-dom", async original => {
    const module = await original<typeof import("@opendaw/lib-dom")>()
    return {...module, Html: {...module.Html, adoptStyleSheet: () => "Markdown"}}
})

// The manuals are their own app: the studio has no route for them, so a manual link opens the manuals window,
// while inside the manuals app it stays a route
describe("manual links", () => {
    afterEach(() => {
        vi.restoreAllMocks()
        window.history.replaceState(null, "", "/")
    })

    const click = async (pathname: string): Promise<{ opened: Array<unknown>, routed: boolean }> => {
        window.history.replaceState(null, "", pathname)
        const {renderMarkdown} = await import("./Markdown")
        const {RouteLocation} = await import("@opendaw/lib-jsx")
        const opened: Array<unknown> = []
        vi.spyOn(window, "open").mockImplementation((...args: Array<unknown>) => {
            opened.push(args)
            return null
        })
        const navigate = vi.spyOn(RouteLocation.get(), "navigateTo").mockImplementation(() => true)
        const element = document.createElement("div")
        renderMarkdown(element, "[FX Composite](/manuals/devices/audio/effect-composite)")
        element.querySelector("a")?.dispatchEvent(new MouseEvent("click", {bubbles: true, cancelable: true}))
        return {opened, routed: navigate.mock.calls.length > 0}
    }

    it("opens the manuals window from the studio, its router has no manual pages", async () => {
        const {opened, routed} = await click("/changelog")
        expect(opened).toEqual([["/manuals/devices/audio/effect-composite", "manuals"]])
        expect(routed).toBe(false)
    })

    it("routes inside the manuals app", async () => {
        const {opened, routed} = await click("/manuals/devices/audio/fx-bundler")
        expect(opened).toEqual([])
        expect(routed).toBe(true)
    })
})
