// @vitest-environment jsdom

import {beforeEach, describe, expect, it} from "vitest"
import {IconSymbol} from "@opendaw/studio-enums"
import {PanelMemory} from "./PanelMemory"
import {PanelState} from "./PanelState"
import {PanelType} from "./PanelType"

const createPanel = (minimized: boolean, notMinimizable: boolean = false) => PanelState.create({
    type: "panel", name: "Editor", icon: IconSymbol.Pencil, panelType: PanelType.ContentEditor,
    constrains: {type: "flex", minSize: 0, flex: 1}, minimized, notMinimizable
})

describe("PanelMemory", () => {
    beforeEach(() => localStorage.clear())
    it("starts as configured while nothing is remembered", () => {
        expect(createPanel(true).isMinimized).toBe(true)
        expect(createPanel(false).isMinimized).toBe(false)
    })
    it("opens a panel as it was left", () => {
        createPanel(true).isMinimized = false
        expect(createPanel(true).isMinimized).toBe(false)
        createPanel(false).isMinimized = true
        expect(createPanel(false).isMinimized).toBe(true)
        expect(PanelMemory.isMinimized(PanelType.DevicePanel).isEmpty()).toBe(true)
    })
    it("never closes a panel that cannot be minimized, and leaves the memory of its type alone", () => {
        createPanel(false).isMinimized = true
        const fixed = createPanel(false, true)
        expect(fixed.isMinimized).toBe(false)
        fixed.isMinimized = false
        expect(PanelMemory.isMinimized(PanelType.ContentEditor).unwrap("memory")).toBe(true)
    })
    it("ignores what it cannot read", () => {
        localStorage.setItem("panels-minimized", "not json")
        expect(createPanel(true).isMinimized).toBe(true)
        localStorage.setItem("panels-minimized", JSON.stringify({ContentEditor: "no"}))
        expect(createPanel(true).isMinimized).toBe(true)
    })
})
