// Wiring + behaviour: a DattorroReverb audio-effect in a real unit's audio-fx chain adds a wet plate-reverb tail.
// With the wet path up the output differs from the dry-only setting (the reverb changes the signal) and stays
// finite/bounded — which only happens if the device is wired and its wet/dry/decay params applied. (The plate DSP
// is covered by dsp::dattorro; this proves the end-to-end chain.)
import {describe, expect, it} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {buildEffectProject, renderEffect, peakOf, allFinite} from "./helpers/effect-harness"
import {PluginDevices} from "@opendaw/studio-adapters"
import {DeviceFields, Float32Field} from "@opendaw/lib-box"

const dattorro = (wet: number, dry: number) =>
    buildEffectProject(0.3, (source, unit) => PluginDevices.createEffect(source, "DattorroReverbDeviceBox", UUID.generate(), box => {
        box.host.refer(unit.audioEffects)
        box.index.setValue(0)
        DeviceFields.typed(box, "preDelay", Float32Field).setValue(10.0)
        DeviceFields.typed(box, "bandwidth", Float32Field).setValue(0.9)
        DeviceFields.typed(box, "inputDiffusion1", Float32Field).setValue(0.75)
        DeviceFields.typed(box, "inputDiffusion2", Float32Field).setValue(0.625)
        DeviceFields.typed(box, "decay", Float32Field).setValue(0.6)
        DeviceFields.typed(box, "decayDiffusion1", Float32Field).setValue(0.7)
        DeviceFields.typed(box, "decayDiffusion2", Float32Field).setValue(0.5)
        DeviceFields.typed(box, "damping", Float32Field).setValue(0.1)
        DeviceFields.typed(box, "excursionRate", Float32Field).setValue(0.5)
        DeviceFields.typed(box, "excursionDepth", Float32Field).setValue(0.7)
        DeviceFields.typed(box, "wet", Float32Field).setValue(wet)
        DeviceFields.typed(box, "dry", Float32Field).setValue(dry)
    }))

const sine = (frequency: number) => `class Processor {
    voices = []
    noteOn(pitch, velocity, cent, id) { this.voices.push({id, phase: 0, gain: velocity * 0.25, freq: ${frequency}}) }
    noteOff(id) { this.voices = this.voices.filter(v => v.id !== id) }
    process(output, block) {
        const [l, r] = output
        for (const voice of this.voices) {
            for (let i = block.s0; i < block.s1; i++) {
                const s = Math.sin(voice.phase * Math.PI * 2) * voice.gain
                l[i] += s; r[i] += s
                voice.phase += voice.freq / sampleRate
            }
        }
    }
}`

const dattorroTone = (wet: number, dry: number, lowCut: number, highCut: number,
                      frequency: number) =>
    buildEffectProject(0.3, (source, unit) => PluginDevices.createEffect(source, "DattorroReverbDeviceBox", UUID.generate(), box => {
        box.host.refer(unit.audioEffects)
        box.index.setValue(0)
        DeviceFields.typed(box, "preDelay", Float32Field).setValue(10.0)
        DeviceFields.typed(box, "bandwidth", Float32Field).setValue(0.9)
        DeviceFields.typed(box, "inputDiffusion1", Float32Field).setValue(0.75)
        DeviceFields.typed(box, "inputDiffusion2", Float32Field).setValue(0.625)
        DeviceFields.typed(box, "decay", Float32Field).setValue(0.6)
        DeviceFields.typed(box, "decayDiffusion1", Float32Field).setValue(0.7)
        DeviceFields.typed(box, "decayDiffusion2", Float32Field).setValue(0.5)
        DeviceFields.typed(box, "damping", Float32Field).setValue(0.005)
        DeviceFields.typed(box, "excursionRate", Float32Field).setValue(0.5)
        DeviceFields.typed(box, "excursionDepth", Float32Field).setValue(0.7)
        DeviceFields.typed(box, "wet", Float32Field).setValue(wet)
        DeviceFields.typed(box, "dry", Float32Field).setValue(dry)
        DeviceFields.typed(box, "lowCut", Float32Field).setValue(lowCut)
        DeviceFields.typed(box, "highCut", Float32Field).setValue(highCut)
    }), sine(frequency))

const maxDiff = (a: Float32Array, b: Float32Array): number => {
    let max = 0
    for (let i = 0; i < a.length; i++) {max = Math.max(max, Math.abs(a[i] - b[i]))}
    return max
}

const energyOf = (buffer: Float32Array): number =>
    buffer.reduce((energy, sample) => energy + sample * sample, 0)

describe("dattorro reverb device", () => {
    it("audibly changes the signal when the wet path is up", async () => {
        const dryOnly = await renderEffect(dattorro(-100.0, 0.0)) // wet silenced -> dry only
        const wetted = await renderEffect(dattorro(0.0, 0.0))     // dry + full wet
        expect(allFinite(wetted)).toBe(true)
        expect(peakOf(wetted)).toBeLessThan(2.0)
        expect(maxDiff(wetted, dryOnly)).toBeGreaterThan(0.01) // the plate tail changes the output vs dry-only
    }, 30000)

    it("passes the dry signal when the wet path is silenced", async () => {
        const dryOnly = await renderEffect(dattorro(-100.0, 0.0))
        expect(allFinite(dryOnly)).toBe(true)
        expect(peakOf(dryOnly)).toBeGreaterThan(0.1)
    }, 30000)

    it("filters only the wet path at low and high cut", async () => {
        const lowOpen = energyOf(await renderEffect(dattorroTone(0.0, -100.0, 20.0, 20000.0, 100.0), 64))
        const lowCut = energyOf(await renderEffect(dattorroTone(0.0, -100.0, 1500.0, 20000.0, 100.0), 64))
        expect(lowOpen).toBeGreaterThan(0.0)
        expect(lowCut).toBeLessThan(lowOpen * 0.5)

        const highOpen = energyOf(await renderEffect(dattorroTone(0.0, -100.0, 20.0, 20000.0, 8000.0), 64))
        const highCut = energyOf(await renderEffect(dattorroTone(0.0, -100.0, 20.0, 2000.0, 8000.0), 64))
        expect(highOpen).toBeGreaterThan(0.0)
        expect(highCut).toBeLessThan(highOpen * 0.5)

        const dryOpen = await renderEffect(dattorroTone(-100.0, 0.0, 20.0, 20000.0, 100.0), 64)
        const dryCut = await renderEffect(dattorroTone(-100.0, 0.0, 1500.0, 20000.0, 100.0), 64)
        expect(allFinite(dryCut)).toBe(true)
        expect(maxDiff(dryOpen, dryCut)).toBeLessThan(1e-4)
    }, 60000)
})
