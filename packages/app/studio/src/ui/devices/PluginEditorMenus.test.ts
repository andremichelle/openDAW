// A plugin's plain menu entries become studio menu items: labels, flags, shortcuts by id, submenus and actions.
import {describe, expect, it, vi} from "vitest"
import {MenuItem} from "@opendaw/studio-core"
import {PluginEditorMenus} from "./PluginEditorMenus"

vi.hoisted(() => {
    if (!Reflect.has(globalThis, "AudioWorkletNode")) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
})

const shortcutOf = (id: string) => id === "delete-lane" ? ["⌫"] : undefined
const dataOf = (item: MenuItem) => item.data

describe("PluginEditorMenus", () => {
    it("turns entries into items, children on demand and actions on trigger", () => {
        const triggered: Array<string> = []
        const root = PluginEditorMenus.rootOf(() => [
            {label: "Copy", action: () => triggered.push("copy")},
            {label: "Delete", shortcut: "delete-lane", separatorBefore: true, action: () => triggered.push("delete")},
            {label: "Unknown key", shortcut: "nothing", selectable: false},
            {label: "Rate", children: () => [{label: "1/16", checked: true, action: () => triggered.push("rate")}]}
        ], shortcutOf)
        const [copy, remove, unknown, rate] = root.collectChildren()
        expect(dataOf(copy)).toMatchObject({label: "Copy"})
        expect(dataOf(remove)).toMatchObject({label: "Delete", shortcut: ["⌫"]})
        expect(remove.separatorBefore).toBe(true)
        expect(dataOf(unknown)).toMatchObject({label: "Unknown key", shortcut: undefined})
        expect(unknown.selectable).toBe(false)
        expect(rate.hasChildren).toBe(true)
        expect(copy.hasChildren).toBe(false)
        const [sixteenth] = rate.collectChildren()
        expect(dataOf(sixteenth)).toMatchObject({label: "1/16", checked: true})
        copy.trigger()
        remove.trigger()
        unknown.trigger()
        sixteenth.trigger()
        expect(triggered).toEqual(["copy", "delete", "rate"])
    })
})
