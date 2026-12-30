// Issue 674: an SF2 keeps shared settings in a global zone and moves the loop of a sample per zone. Both were dropped,
// so a short looped waveform played once and stopped.
import {describe, expect, it} from "vitest"
import {BasicInstrument, BasicPreset, BasicSample, BasicSoundBank, BasicZone, SoundBankLoader} from "spessasynth_core"
import {SoundfontBank} from "@opendaw/studio-adapters"
import {describeSoundfont, encodeSoundfont, SimpleSoundfont} from "../src/soundfont-simplify"

const LoopStartOffset = 2, LoopEndOffset = 3, Attack = 34, Release = 38, Sustain = 37, SampleModes = 54

type Setup = { zone: BasicZone, second: BasicZone, instrumentGlobal: BasicZone, presetGlobal: BasicZone, sample: BasicSample }

const read = (setup: (parts: Setup) => void): SimpleSoundfont => {
    const bank = new BasicSoundBank()
    const sample = new BasicSample("saw", 44100, 60, 0, 1, 100, 900)
    sample.setAudioData(Float32Array.from({length: 1000}, (_, index) => (index % 100) / 100 - 0.5), 44100)
    const instrument = new BasicInstrument()
    instrument.name = "instrument"
    const zone = instrument.createZone(sample), second = instrument.createZone(sample)
    zone.keyRange = {min: 0, max: 59}
    second.keyRange = {min: 60, max: 127}
    const preset = new BasicPreset(bank)
    preset.name = "preset"
    preset.createZone(instrument)
    setup({zone, second, instrumentGlobal: instrument.globalZone, presetGlobal: preset.globalZone, sample})
    bank.addSamples(sample)
    bank.addInstruments(instrument)
    bank.addPresets(preset)
    const bytes = bank.writeSF2()
    return describeSoundfont(SoundfontBank.from(SoundBankLoader.fromArrayBuffer(bytes.slice(0)), bytes))
}

describe("soundfont global zone", () => {
    it("gives every zone what the zones would say themselves", () => {
        const settings = (zone: BasicZone) => {
            zone.setGenerator(SampleModes, 1)
            zone.setGenerator(Sustain, 200)
            zone.setGenerator(Release, 0)
        }
        const own = read(({zone, second}) => {settings(zone); settings(second)})
        const shared = read(({instrumentGlobal}) => settings(instrumentGlobal))
        expect(own.presets[0][0]).toMatchObject({loopMode: 1, sustain: 0.8, release: 1.0})
        expect(shared).toEqual(own)
    })
    it("lets a zone override it", () => {
        const {presets: [[first, second]]} = read(({zone, instrumentGlobal}) => {
            instrumentGlobal.setGenerator(Release, 0)
            zone.setGenerator(Release, 1200)
        })
        expect([first.release, second.release]).toEqual([2.0, 1.0])
    })
    it("applies the preset's key range", () => {
        const {presets: [regions]} = read(({presetGlobal}) => presetGlobal.keyRange = {min: 40, max: 70})
        expect(regions.map(({keyLo, keyHi}) => [keyLo, keyHi])).toEqual([[40, 59], [60, 70]])
    })
    it("reads an envelope time of the preset as an offset, not as a time", () => {
        const {presets: [[region]]} = read(({presetGlobal}) => presetGlobal.setGenerator(Attack, 1200))
        expect(region.attack).toBeLessThan(0.01)
    })
})

describe("soundfont loop offsets", () => {
    it("moves the loop per zone and stores the audio once", () => {
        const plain = read(() => {})
        const moved = read(({second}) => {
            second.setGenerator(LoopStartOffset, 50)
            second.setGenerator(LoopEndOffset, -100)
        })
        const loopOf = ({samples, presets: [regions]}: SimpleSoundfont, index: number) => {
            const {loopStart, loopEnd} = samples[regions[index].sampleIndex]
            return [loopStart, loopEnd]
        }
        expect(loopOf(moved, 0)).toEqual([100, 900])
        expect(loopOf(moved, 1)).toEqual([150, 800])
        expect(moved.samples.length).toBe(2)
        expect(encodeSoundfont(moved).byteLength - encodeSoundfont(plain).byteLength).toBe(24)
        const view = new DataView(encodeSoundfont(moved)), table = view.getUint32(20, true)
        expect(view.getUint32(table + 24, true)).toBe(view.getUint32(table, true))
    })
    it("does not loop an empty loop", () => {
        const {presets: [[region]]} = read(({sample, instrumentGlobal}) => {
            sample.loopStart = 0
            sample.loopEnd = 0
            instrumentGlobal.setGenerator(SampleModes, 1)
        })
        expect(region.loopMode).toBe(0)
    })
})
