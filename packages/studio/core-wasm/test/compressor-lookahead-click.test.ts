// #79: toggling the compressor's lookahead mid-playback must not click. Lookahead adds a 5ms delay and (in the
// buggy version) its ring buffers were frozen while disabled, so enabling read stale/zero content and the output
// jumped. We render a steady sine through a compressing Compressor, flip `lookahead` on at quantum 24, and assert
// the left channel stays continuous across the toggle (no sample-to-sample step far above the steady-state slope).
import {describe, expect, it} from "vitest"
import {Option, UUID} from "@opendaw/lib-std"
import {RenderQuantum} from "@opendaw/lib-dsp"
import {allFinite, buildEffectProject, leftChannel, maxStep, renderEffectToggling} from "./helpers/effect-harness"
import {PluginDevices} from "@opendaw/studio-adapters"
import {EffectDeviceSchemaBox, DeviceFields, BooleanField, Float32Field} from "@opendaw/lib-box"

const compressorProject = (initialLookahead: boolean): { source: ReturnType<typeof buildEffectProject>, box: EffectDeviceSchemaBox } => {
    let captured: Option<EffectDeviceSchemaBox> = Option.None
    const source = buildEffectProject(0.8, (src, unit) => {
        const box = PluginDevices.createEffect(src, "CompressorDeviceBox", UUID.generate(), box => {
            box.host.refer(unit.audioEffects)
            box.index.setValue(0)
            DeviceFields.typed(box, "lookahead", BooleanField).setValue(initialLookahead)
            DeviceFields.typed(box, "automakeup", BooleanField).setValue(false)
            DeviceFields.typed(box, "autoattack", BooleanField).setValue(false)
            DeviceFields.typed(box, "autorelease", BooleanField).setValue(false)
            DeviceFields.typed(box, "inputgain", Float32Field).setValue(0.0)
            DeviceFields.typed(box, "threshold", Float32Field).setValue(-30.0)
            DeviceFields.typed(box, "ratio", Float32Field).setValue(8.0)
            DeviceFields.typed(box, "knee", Float32Field).setValue(0.0)
            DeviceFields.typed(box, "attack", Float32Field).setValue(1.0)
            DeviceFields.typed(box, "release", Float32Field).setValue(50.0)
            DeviceFields.typed(box, "makeup", Float32Field).setValue(0.0)
            DeviceFields.typed(box, "mix", Float32Field).setValue(1.0)
        })
        captured = Option.wrap(box)
        return box
    })
    return {source, box: captured.unwrap()}
}

describe("compressor lookahead toggle", () => {
    const toggleAt = 24
    const assertContinuous = (out: Float32Array) => {
        expect(allFinite(out)).toBe(true)
        const left = leftChannel(out)
        const steadyStep = maxStep(left, RenderQuantum * 8, RenderQuantum * 20)
        const toggleStep = maxStep(left, RenderQuantum * (toggleAt - 2), RenderQuantum * (toggleAt + 6))
        // A click is a hard discontinuity; the continuous sine's steady step bounds the acceptable delta.
        expect(toggleStep).toBeLessThan(steadyStep * 3)
    }

    it("does not click when lookahead is switched ON during playback", async () => {
        const {source, box} = compressorProject(false)
        assertContinuous(await renderEffectToggling(source, () => DeviceFields.typed(box, "lookahead", BooleanField).setValue(true), {quanta: 48, toggleAt}))
    }, 30000)

    it("does not click when lookahead is switched OFF during playback", async () => {
        const {source, box} = compressorProject(true)
        assertContinuous(await renderEffectToggling(source, () => DeviceFields.typed(box, "lookahead", BooleanField).setValue(false), {quanta: 48, toggleAt}))
    }, 30000)
})
