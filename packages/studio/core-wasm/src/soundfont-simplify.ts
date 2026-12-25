// Builds the SIMPLIFIED soundfont BLOB the wasm engine consumes (see crates/stock-devices/device-soundfont/
// src/blob.rs — the format is a WASM CONTRACT mirrored on both sides). The main thread keeps the parsed SF2;
// this flattens it into a compact, directly-indexable structure so the wasm never parses SF2/RIFF.
//
// `encodeSoundfont` serializes a plain description (samples + per-preset regions) into the blob. `simplify-
// Soundfont` walks a parsed `SoundfontBank.Bank` into that description, resolving every SF2 generator EXACTLY as the TS
// `SoundfontVoice` does: preset-zone × instrument-zone flattening, instrument-overrides-preset precedence,
// timecent→seconds envelope conversion, sustain 1−x/1000, root-key/loop/pan resolution.

import type {SoundfontBank} from "@opendaw/studio-adapters"

// SF2 generator IDs (spec-fixed), the only ones the TS `SoundfontVoice` honors. Inlined to avoid a brittle
// cross-package deep import; they are a frozen contract.
const GeneratorType = {
    LoopStartOffset: 2,
    LoopEndOffset: 3,
    Pan: 17,
    AttackVolEnv: 34,
    DecayVolEnv: 36,
    SustainVolEnv: 37,
    ReleaseVolEnv: 38,
    KeyRange: 43,
    VelRange: 44,
    LoopStartCoarse: 45,
    LoopEndCoarse: 50,
    CoarseTune: 51,
    FineTune: 52,
    SampleId: 53,
    SampleModes: 54,
    OverridingRootKey: 58
} as const

// ---- The simplified description (pre-serialization) --------------------------------------------------------

export type SimpleSample = {
    pcm: Float32Array | Int16Array // Int16 is normalized (/ 32768) when written
    sampleRate: number
    loopStart: number   // relative to the sample start (as the SF2 parser makes them)
    loopEnd: number
}

export type SimpleRegion = {
    keyLo: number, keyHi: number, velLo: number, velHi: number
    sampleIndex: number
    rootKey: number
    tune?: number       // cents on top of the root key
    loopMode: number    // 0 = no loop, 1 = loop
    pan: number         // already /1000
    attack: number, decay: number, sustain: number, release: number // seconds / unit level (already converted)
}

export type SimpleSoundfont = {
    samples: ReadonlyArray<SimpleSample>
    presets: ReadonlyArray<ReadonlyArray<SimpleRegion>> // regions per preset (index = presetIndex)
}

// ---- Binary layout (mirrors blob.rs) -----------------------------------------------------------------------

const MAGIC = 0x4F53_4632 // "OSF2"
const HEADER_BYTES = 32
const SAMPLE_STRIDE = 24
const REGION_STRIDE = 40
const PRESET_STRIDE = 8
const COARSE_FRAMES = 32768

const layoutOf = ({samples, presets}: SimpleSoundfont) => {
    const regionCount = presets.reduce((sum, regions) => sum + regions.length, 0)
    const samplesOff = HEADER_BYTES
    const regionsOff = samplesOff + samples.length * SAMPLE_STRIDE
    const presetsOff = regionsOff + regionCount * REGION_STRIDE
    const pcmOff = presetsOff + presets.length * PRESET_STRIDE
    // samples that differ only in their loop share one plane
    const pcmFrames = Array.from(new Set(samples.map(({pcm}) => pcm))).reduce((sum, pcm) => sum + pcm.length, 0)
    return {regionCount, samplesOff, regionsOff, presetsOff, pcmOff, byteLength: pcmOff + pcmFrames * 4}
}

export const soundfontByteLength = (soundfont: SimpleSoundfont): number => layoutOf(soundfont).byteLength

const writePcm = (buffer: ArrayBufferLike, byteOffset: number, view: DataView, viewOffset: number,
                  pcm: Float32Array | Int16Array): void => {
    if (byteOffset % Float32Array.BYTES_PER_ELEMENT === 0) {
        const target = new Float32Array(buffer, byteOffset, pcm.length)
        if (pcm instanceof Float32Array) {
            target.set(pcm)
        } else {
            for (let index = 0; index < pcm.length; index++) {target[index] = pcm[index] / 32768.0}
        }
        return
    }
    for (let index = 0; index < pcm.length; index++) {
        view.setFloat32(viewOffset + index * 4, pcm instanceof Float32Array ? pcm[index] : pcm[index] / 32768.0, true)
    }
}

// writes the blob into `buffer` at `byteOffset`, which must hold `soundfontByteLength` bytes
export const writeSoundfont = (soundfont: SimpleSoundfont, buffer: ArrayBufferLike, byteOffset: number): void => {
    const {samples, presets} = soundfont
    const {regionCount, samplesOff, regionsOff, presetsOff, pcmOff, byteLength} = layoutOf(soundfont)
    const view = new DataView(buffer, byteOffset, byteLength)
    view.setUint32(0, MAGIC, true)
    view.setUint32(4, 1, true) // version
    view.setUint32(8, samples.length, true)
    view.setUint32(12, regionCount, true)
    view.setUint32(16, presets.length, true)
    view.setUint32(20, samplesOff, true)
    view.setUint32(24, regionsOff, true)
    view.setUint32(28, presetsOff, true)
    // Sample table + PCM (concatenated planes).
    let pcmCursor = pcmOff
    const planes = new Map<Float32Array | Int16Array, number>()
    samples.forEach((sample, index) => {
        const base = samplesOff + index * SAMPLE_STRIDE
        const known = planes.get(sample.pcm)
        view.setUint32(base, known ?? pcmCursor, true)
        view.setUint32(base + 4, sample.pcm.length, true)
        view.setFloat32(base + 8, sample.sampleRate, true)
        view.setUint32(base + 12, sample.loopStart, true)
        view.setUint32(base + 16, sample.loopEnd, true)
        if (known !== undefined) {return}
        planes.set(sample.pcm, pcmCursor)
        writePcm(buffer, byteOffset + pcmCursor, view, pcmCursor, sample.pcm)
        pcmCursor += sample.pcm.length * 4
    })
    // Region table (all presets flattened) + preset table (each preset's [start, count) range).
    let regionCursor = 0
    presets.forEach((regions, presetIndex) => {
        const presetBase = presetsOff + presetIndex * PRESET_STRIDE
        view.setUint32(presetBase, regionCursor, true)
        view.setUint32(presetBase + 4, regions.length, true)
        for (const region of regions) {
            const base = regionsOff + regionCursor * REGION_STRIDE
            view.setUint8(base, region.keyLo)
            view.setUint8(base + 1, region.keyHi)
            view.setUint8(base + 2, region.velLo)
            view.setUint8(base + 3, region.velHi)
            view.setUint32(base + 4, region.sampleIndex, true)
            view.setUint32(base + 8, region.rootKey, true)
            view.setUint32(base + 12, region.loopMode, true)
            view.setFloat32(base + 16, region.pan, true)
            view.setFloat32(base + 20, region.attack, true)
            view.setFloat32(base + 24, region.decay, true)
            view.setFloat32(base + 28, region.sustain, true)
            view.setFloat32(base + 32, region.release, true)
            view.setFloat32(base + 36, region.tune ?? 0.0, true)
            regionCursor++
        }
    })
}

export const encodeSoundfont = (soundfont: SimpleSoundfont): ArrayBuffer => {
    const buffer = new ArrayBuffer(soundfontByteLength(soundfont))
    writeSoundfont(soundfont, buffer, 0)
    return buffer
}

// ---- SF2 → simplified description (mirrors SoundfontVoice's generator resolution) --------------------------

type Zone = {generators: Record<number, {value?: number, range?: {lo: number, hi: number}}>}

const numeric = (zone: Zone, type: number): number | undefined => zone.generators[type]?.value
// instrument-overrides-preset, matching TS `getCombinedGenerator`.
const combined = (preset: Zone, inst: Zone, type: number): number | undefined => numeric(inst, type) ?? numeric(preset, type)
// tuning generators of a preset add to the instrument's
const summed = (preset: Zone, inst: Zone, type: number): number => (numeric(inst, type) ?? 0) + (numeric(preset, type) ?? 0)
const timecentsToSeconds = (value: number | undefined): number => value !== undefined ? Math.pow(2.0, value / 1200.0) : 0.005
const rangeOf = (zone: Zone, type: number): {lo: number, hi: number} => zone.generators[type]?.range ?? {lo: 0, hi: 127}

export const describeSoundfont = (soundfont: SoundfontBank.Bank): SimpleSoundfont => {
    const samples: SimpleSample[] = []
    const indicesByRef = new Map<object, Array<number>>()
    const internSample = ({data, header: {sampleRate}}: SoundfontBank.Sample, loopStart: number, loopEnd: number): number => {
        const indices = indicesByRef.get(data) ?? []
        const existing = indices.find(index => samples[index].loopStart === loopStart && samples[index].loopEnd === loopEnd)
        if (existing !== undefined) {return existing}
        const index = samples.length
        samples.push({pcm: data, sampleRate, loopStart, loopEnd})
        indicesByRef.set(data, [...indices, index])
        return index
    }
    const loopPoint = (zone: Zone, point: number, frames: number, fine: number, coarse: number): number => {
        const offset = (numeric(zone, fine) ?? 0) + (numeric(zone, coarse) ?? 0) * COARSE_FRAMES
        return offset === 0 ? point : Math.max(0, Math.min(frames, point + offset))
    }
    const presets: SimpleRegion[][] = soundfont.presets.map(preset => {
        const regions: SimpleRegion[] = []
        for (const presetZone of preset.zones as ReadonlyArray<Zone & {instrument: {zones: ReadonlyArray<Zone & {sample: any}>}}>) {
            const presetKey = rangeOf(presetZone, GeneratorType.KeyRange)
            const presetVel = rangeOf(presetZone, GeneratorType.VelRange)
            for (const instZone of presetZone.instrument.zones) {
                const instKey = rangeOf(instZone, GeneratorType.KeyRange)
                const instVel = rangeOf(instZone, GeneratorType.VelRange)
                // A note matches iff it is inside BOTH zones' ranges (TS tests each independently) = the intersection.
                const keyLo = Math.max(presetKey.lo, instKey.lo), keyHi = Math.min(presetKey.hi, instKey.hi)
                const velLo = Math.max(presetVel.lo, instVel.lo), velHi = Math.min(presetVel.hi, instVel.hi)
                if (keyLo > keyHi || velLo > velHi) {continue} // empty intersection: unreachable, drop it
                const sample = instZone.sample ?? soundfont.samples[numeric(instZone, GeneratorType.SampleId) ?? 0]
                if (sample === undefined) {continue}
                const {data: {length}, header: {startLoop, endLoop}} = sample
                const loopStart = loopPoint(instZone, startLoop, length, GeneratorType.LoopStartOffset, GeneratorType.LoopStartCoarse)
                const loopEnd = loopPoint(instZone, endLoop, length, GeneratorType.LoopEndOffset, GeneratorType.LoopEndCoarse)
                const sampleIndex = internSample(sample, loopStart, loopEnd)
                const rootKey = numeric(instZone, GeneratorType.OverridingRootKey) ?? sample.header.originalPitch ?? 60
                const tune = summed(presetZone, instZone, GeneratorType.CoarseTune) * 100
                    + summed(presetZone, instZone, GeneratorType.FineTune) + (sample.header.pitchCorrection ?? 0)
                const sampleModes = combined(presetZone, instZone, GeneratorType.SampleModes) ?? 0
                const sustain = combined(presetZone, instZone, GeneratorType.SustainVolEnv)
                regions.push({
                    keyLo, keyHi, velLo, velHi, sampleIndex, rootKey, tune,
                    loopMode: (sampleModes === 1 || sampleModes === 3) && loopEnd > loopStart ? 1 : 0,
                    pan: (combined(presetZone, instZone, GeneratorType.Pan) ?? 0) / 1000.0,
                    attack: timecentsToSeconds(combined(presetZone, instZone, GeneratorType.AttackVolEnv)),
                    decay: timecentsToSeconds(combined(presetZone, instZone, GeneratorType.DecayVolEnv)),
                    sustain: 1.0 - (sustain ?? 0.0) / 1000.0,
                    release: timecentsToSeconds(combined(presetZone, instZone, GeneratorType.ReleaseVolEnv))
                })
            }
        }
        return regions
    })
    return {samples, presets}
}

export const simplifySoundfont = (soundfont: SoundfontBank.Bank): ArrayBuffer => encodeSoundfont(describeSoundfont(soundfont))
