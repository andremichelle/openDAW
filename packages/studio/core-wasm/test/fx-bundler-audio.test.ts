// The FX Bundler through the real engine.wasm: a bundled chain must sound exactly like the same chain unbundled,
// dry and wet must blend it with the input, and an edit after load must reach the bundled devices.
import {describe, expect, it} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {AudioFxBundlerBox} from "@opendaw/studio-boxes"
import type {AudioUnitBox} from "@opendaw/studio-boxes"
import type {Box, BoxGraph, Field} from "@opendaw/lib-box"
import type {Pointers} from "@opendaw/studio-enums"
import {allFinite, buildEffectProject, peakOf, renderEffect, renderEffectToggling} from "./helpers/effect-harness"
import {PluginDevices} from "@opendaw/studio-adapters"
import {EffectDeviceSchemaBox, DeviceFields, Float32Field} from "@opendaw/lib-box"

const reverb = (source: BoxGraph, host: Field<Pointers.AudioEffectHost>, index: number): EffectDeviceSchemaBox =>
    PluginDevices.createEffect(source, "ReverbDeviceBox", UUID.generate(), box => {
        box.host.refer(host)
        box.index.setValue(index)
        DeviceFields.typed(box, "decay", Float32Field).setValue(0.8)
        DeviceFields.typed(box, "dry", Float32Field).setValue(Number.NEGATIVE_INFINITY)
        DeviceFields.typed(box, "wet", Float32Field).setValue(0.0)
    })

const stereoTool = (source: BoxGraph, host: Field<Pointers.AudioEffectHost>, index: number): EffectDeviceSchemaBox =>
    PluginDevices.createEffect(source, "StereoToolDeviceBox", UUID.generate(), box => {
        box.host.refer(host)
        box.index.setValue(index)
        DeviceFields.typed(box, "volume", Float32Field).setValue(-9.0)
        DeviceFields.typed(box, "panning", Float32Field).setValue(0.4)
    })

// dry -inf / wet 0 dB (the default) is the chain alone, dry 0 / wet -inf the input alone
const bundled = (dry: number, wet: number, populate: (source: BoxGraph, bundler: AudioFxBundlerBox) => void): BoxGraph =>
    buildEffectProject(0.3, (source: BoxGraph, unit: AudioUnitBox): Box => {
        const bundler = AudioFxBundlerBox.create(source, UUID.generate(), box => {
            box.host.refer(unit.audioEffects)
            box.index.setValue(0)
            box.dry.setValue(dry)
            box.wet.setValue(wet)
        })
        populate(source, bundler)
        return bundler
    })

const plain = (populate: (source: BoxGraph, unit: AudioUnitBox) => Box): BoxGraph => buildEffectProject(0.3, populate)

const maxDifference = (left: Float32Array, right: Float32Array): number =>
    left.reduce((max, sample, index) => Math.max(max, Math.abs(sample - right[index])), 0)

describe("FX Bundler (audible)", () => {
    it("a bundled chain renders exactly like the same chain unbundled", async () => {
        const inside = await renderEffect(bundled(Number.NEGATIVE_INFINITY, 0.0, (source, bundler) => {
            stereoTool(source, bundler.audioEffects, 0)
            reverb(source, bundler.audioEffects, 1)
        }), 96)
        const outside = await renderEffect(plain((source, unit) => {
            stereoTool(source, unit.audioEffects, 0)
            return reverb(source, unit.audioEffects, 1)
        }), 96)
        expect(allFinite(inside)).toBe(true)
        expect(peakOf(inside)).toBeGreaterThan(1e-3)
        expect(maxDifference(inside, outside)).toBe(0)
    }, 30000)

    it("an empty bundler passes the signal through untouched", async () => {
        const inside = await renderEffect(bundled(Number.NEGATIVE_INFINITY, 0.0, () => {}))
        const dry = await renderEffect(plain((_source, unit) => unit))
        expect(peakOf(inside)).toBeGreaterThan(0.1)
        expect(maxDifference(inside, dry)).toBeLessThan(1e-6)
    }, 30000)

    it("dry alone is the input, whatever the chain does", async () => {
        const inside = await renderEffect(bundled(0.0, Number.NEGATIVE_INFINITY, (source, bundler) => {
            stereoTool(source, bundler.audioEffects, 0)
        }))
        const dry = await renderEffect(plain((_source, unit) => unit))
        expect(maxDifference(inside, dry)).toBeLessThan(1e-6)
    }, 30000)

    it("a disabled device inside the bundler is bypassed", async () => {
        const inside = await renderEffect(bundled(Number.NEGATIVE_INFINITY, 0.0, (source, bundler) => {
            stereoTool(source, bundler.audioEffects, 0).enabled.setValue(false)
        }))
        const dry = await renderEffect(plain((_source, unit) => unit))
        expect(maxDifference(inside, dry)).toBeLessThan(1e-6)
    }, 30000)

    it("turning dry and wet after load moves from the chain to the input", async () => {
        let bundlerBox: AudioFxBundlerBox | undefined
        const source = bundled(Number.NEGATIVE_INFINITY, 0.0, (src, bundler) => {
            bundlerBox = bundler
            stereoTool(src, bundler.audioEffects, 0)
        })
        const out = await renderEffectToggling(source, () => {
            bundlerBox?.dry.setValue(0.0)
            bundlerBox?.wet.setValue(Number.NEGATIVE_INFINITY)
        })
        const len = 256
        const before = peakOf(out.subarray(16 * len, 24 * len))
        const after = peakOf(out.subarray(40 * len, 48 * len))
        expect(after).toBeGreaterThan(before * 2) // -9 dB in the chain, 0 dB dry
    }, 30000)
})
