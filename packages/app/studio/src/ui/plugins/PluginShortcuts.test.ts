// The keys a plugin declares in plugin.json are listed with the studio's shortcuts under its key, Euclid's where its
// rebound keys were stored before ("euclid").
import {describe, expect, it} from "vitest"
import {Key, Shortcut} from "@opendaw/lib-dom"
import {PluginShortcuts} from "./PluginShortcuts"

describe("PluginShortcuts", () => {
    it("lists Euclid's delete-lane key as before", () => {
        const {factory, workingDefinition} = PluginShortcuts.contexts()["euclid"]
        expect(factory["delete-lane"].shortcut.equals(Shortcut.of(Key.DeleteAction))).toBe(true)
        expect(factory["delete-lane"].description).toBe("Delete the focused Euclid lane")
        expect(workingDefinition).not.toBe(factory)
        expect(PluginShortcuts.of("EuclidDeviceBox").unwrap("euclid")).toBe(workingDefinition)
    })
    it("has none for a plugin without shortcuts or an unknown box", () => {
        expect(PluginShortcuts.contexts()["fold"]).toBeUndefined()
        expect(PluginShortcuts.of("FoldDeviceBox").isEmpty()).toBe(true)
        expect(PluginShortcuts.of("NoSuchBox").isEmpty()).toBe(true)
    })
})
