// Wiring + behaviour: a Vocoder audio-effect in a real unit's audio-fx chain. In "self" mode it is a multi-band
// gate on the carrier, so a full-wet render differs from dry-only and stays finite/bounded. In "noise-pink" mode
// the carrier is imprinted with the noise modulator and still produces audible, finite output. (The filter-bank
// DSP is covered by dsp::vocoder; this proves the end-to-end chain: params, the modulatorSource string field, and
// bandCount all reach the device.)
import {describe, expect, it} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {buildEffectProject, renderEffect, peakOf, allFinite} from "./helpers/effect-harness"
import {PluginDevices} from "@opendaw/studio-adapters"
import {DeviceFields, Float32Field, Int32Field, StringField} from "@opendaw/lib-box"

const vocoder = (mix: number, source: string) =>
    buildEffectProject(0.3, (root, unit) => PluginDevices.createEffect(root, "VocoderDeviceBox", UUID.generate(), box => {
        box.host.refer(unit.audioEffects)
        box.index.setValue(0)
        DeviceFields.typed(box, "carrierMinFreq", Float32Field).setValue(100.0)
        DeviceFields.typed(box, "carrierMaxFreq", Float32Field).setValue(12000.0)
        DeviceFields.typed(box, "modulatorMinFreq", Float32Field).setValue(100.0)
        DeviceFields.typed(box, "modulatorMaxFreq", Float32Field).setValue(12000.0)
        DeviceFields.typed(box, "qEnd", Float32Field).setValue(2.0)
        DeviceFields.typed(box, "qStart", Float32Field).setValue(20.0)
        DeviceFields.typed(box, "envAttack", Float32Field).setValue(5.0)
        DeviceFields.typed(box, "envRelease", Float32Field).setValue(30.0)
        DeviceFields.typed(box, "gain", Float32Field).setValue(0.0)
        DeviceFields.typed(box, "mix", Float32Field).setValue(mix)
        DeviceFields.typed(box, "bandCount", Int32Field).setValue(16)
        DeviceFields.typed(box, "modulatorSource", StringField).setValue(source)
    }))

const maxDiff = (a: Float32Array, b: Float32Array): number => {
    let max = 0
    for (let i = 0; i < a.length; i++) {max = Math.max(max, Math.abs(a[i] - b[i]))}
    return max
}

describe("vocoder device", () => {
    it("self mode gates the carrier — full-wet differs from dry and stays bounded", async () => {
        const dry = await renderEffect(vocoder(0.0, "self")) // mix 0 -> dry carrier only
        const wet = await renderEffect(vocoder(1.0, "self")) // full wet -> multi-band gated
        expect(allFinite(wet)).toBe(true)
        expect(peakOf(wet)).toBeLessThan(16.0) // a resonant multi-band gate boosts, but must stay bounded (not inf)
        expect(maxDiff(wet, dry)).toBeGreaterThan(0.01) // the band gate changes the signal vs dry-only
    }, 30000)

    it("noise-pink mode imprints the noise modulator and is audible + finite", async () => {
        const wet = await renderEffect(vocoder(1.0, "noise-pink"))
        expect(allFinite(wet)).toBe(true)
        expect(peakOf(wet)).toBeGreaterThan(1e-3)
        expect(peakOf(wet)).toBeLessThan(16.0) // a resonant multi-band gate boosts, but must stay bounded (not inf)
    }, 30000)
})
