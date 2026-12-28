// The keys a plugin declares in plugin.json are listed with the studio's shortcuts under its key, Euclid's where its
// rebound keys were stored before ("euclid").
import {describe, expect, it} from "vitest"
import {Key, Shortcut} from "@opendaw/lib-dom"
import {PluginCatalogue, PluginManifest, PluginShortcut} from "@opendaw/studio-adapters"
import {PluginShortcuts} from "./PluginShortcuts"

const manifestOf = (version: string, shortcuts?: Readonly<Record<string, PluginShortcut>>): PluginManifest => ({
    id: "acme.steps", key: "Global", version, kind: "instrument", name: "Steps", icon: "Piano", brief: "", description: "",
    manual: "", tags: [], boxType: "acme.steps:StepsDeviceBox", module: "steps.wasm", shortcuts
})
const add = (manifest: PluginManifest): void => PluginCatalogue.add(manifest, manifest)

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
    it("lists the keys an added plugin declares, apart from the stock ones, and keeps rebound ones in another version", () => {
        const next: PluginShortcut = {code: Key.ArrowUp, description: "Next step"}
        const clear: PluginShortcut = {code: Key.DeleteAction, description: "Clear"}
        add(manifestOf("1.0.0", {next, clear}))
        const definitions = PluginShortcuts.of("acme.steps:StepsDeviceBox").unwrap("steps")
        expect(PluginShortcuts.contexts()["plugin:acme.steps"].workingDefinition).toBe(definitions)
        expect(PluginShortcuts.contexts()["global"]).toBeUndefined()
        expect(PluginShortcuts.contexts()["euclid"]).toBeDefined()
        expect(PluginShortcuts.nameOf("plugin:acme.steps").unwrap("name")).toBe("Steps")
        expect(PluginShortcuts.nameOf("euclid").isEmpty()).toBe(true)
        const rebound = Shortcut.of(Key.KeyN, {shift: true})
        definitions["next"].shortcut.overrideWith(rebound)
        add(manifestOf("1.0.1", {next, clear}))
        expect(PluginShortcuts.of("acme.steps:StepsDeviceBox").unwrap("steps")).toBe(definitions)
        add(manifestOf("1.1.0", {next, clear: {...clear, shift: true}, last: {code: Key.End, description: "Last step"}}))
        const updated = PluginShortcuts.of("acme.steps:StepsDeviceBox").unwrap("steps")
        expect(Object.keys(updated)).toEqual(["next", "clear", "last"])
        expect(updated["next"].shortcut.equals(rebound)).toBe(true)
        expect(updated["clear"].shortcut.equals(Shortcut.of(Key.DeleteAction, {shift: true}))).toBe(true)
        add(manifestOf("1.2.0"))
        expect(PluginShortcuts.of("acme.steps:StepsDeviceBox").isEmpty()).toBe(true)
    })
    it("takes two equal keys of an added plugin as they are", () => {
        const twice: PluginShortcut = {code: Key.KeyA, description: "Twice"}
        add(manifestOf("2.0.0", {one: twice, two: twice}))
        expect(Object.keys(PluginShortcuts.contexts()["plugin:acme.steps"].factory)).toEqual(["one", "two"])
    })
})
