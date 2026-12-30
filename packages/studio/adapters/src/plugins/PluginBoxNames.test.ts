import {describe, expect, it} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {SchemaValidation} from "@opendaw/lib-box"
import {PluginBoxNames} from "./PluginBoxNames"

describe("PluginBoxNames", () => {
    const build = UUID.toString(UUID.generate())
    const plain = "acme.tremolo:TremoloDeviceBox"
    const full = PluginBoxNames.join(plain, build)

    it("joins and splits", () => {
        expect(PluginBoxNames.plainOf(full)).toBe(plain)
        expect(PluginBoxNames.buildOf(full).unwrap()).toBe(build)
        expect(PluginBoxNames.pluginIdOf(full)).toBe("acme.tremolo")
        expect(PluginBoxNames.isUnversioned(full)).toBe(false)
    })
    it("leaves a name without a build", () => {
        expect(PluginBoxNames.plainOf(plain)).toBe(plain)
        expect(PluginBoxNames.buildOf(plain).isEmpty()).toBe(true)
        expect(PluginBoxNames.isUnversioned(plain)).toBe(true)
    })
    it("leaves a stock name", () => {
        expect(PluginBoxNames.plainOf("DelayDeviceBox")).toBe("DelayDeviceBox")
        expect(PluginBoxNames.pluginIdOf("DelayDeviceBox")).toBe("")
        expect(PluginBoxNames.isUnversioned("DelayDeviceBox")).toBe(false)
    })
    it("is no build when the last part is no content address", () => {
        expect(PluginBoxNames.buildOf(`${plain}:1.0.0`).isEmpty()).toBe(true)
        expect(PluginBoxNames.buildOf(`acme:${build}`).isEmpty()).toBe(true)
    })
    it("is a box name the schema validation takes", () =>
        expect(() => SchemaValidation.check({type: "box", class: {name: full, fields: {}}, pointerRules: {accepts: [], mandatory: false}})).not.toThrow())
})
