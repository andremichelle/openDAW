import {int} from "@opendaw/lib-std"
import {AudioData, AudioSplice, dbToGain, SampleEffect, SampleEffects} from "@opendaw/lib-dsp"
import {SampleRange} from "@/ui/pages/sample-editor/SampleDocument"

export namespace RecordingTake {
    export const FolderName = "Recordings"

    const normalizer: SampleEffect = SampleEffects.byId("normalize").unwrap("normalize")

    export const fullRange = ({numberOfFrames}: AudioData): SampleRange => ({from: 0, to: numberOfFrames})

    export const moveEdge = (range: SampleRange, edge: "from" | "to", frame: number, numberOfFrames: int,
                             minFrames: int): SampleRange => {
        const gap = Math.min(minFrames, numberOfFrames)
        if (edge === "from") {
            return {from: Math.round(Math.max(0, Math.min(frame, range.to - gap))), to: range.to}
        }
        return {from: range.from, to: Math.round(Math.min(numberOfFrames, Math.max(frame, range.from + gap)))}
    }

    export type Options = Readonly<{ normalize: boolean, fade: boolean }>

    export const FadeSeconds = 0.001

    export const render = (audio: AudioData, {from, to}: SampleRange, {normalize, fade}: Options): AudioData => {
        const kept = AudioSplice.slice(audio, from, to)
        const result = normalize ? scaled(kept, normalizeGain(kept, fullRange(kept))) : kept
        if (fade) {fadeEdges(result, Math.round(FadeSeconds * result.sampleRate))}
        return result
    }

    export const fadeEdges = ({frames, numberOfFrames}: AudioData, fadeFrames: int): void => {
        const length = Math.min(fadeFrames, Math.floor(numberOfFrames / 2))
        for (const channel of frames) {
            for (let index = 0; index < length; index++) {
                const gain = index / length
                channel[index] *= gain
                channel[numberOfFrames - 1 - index] *= gain
            }
        }
    }

    export const normalizeGain = ({frames}: AudioData, {from, to}: SampleRange): number => {
        let peak = 0.0
        for (const channel of frames) {
            for (let index = from; index < to; index++) {peak = Math.max(peak, Math.abs(channel[index]))}
        }
        return peak === 0.0 ? 1.0 : dbToGain(SampleEffect.defaultsOf(normalizer)[0]) / peak
    }

    export const scaled = (audio: AudioData, gain: number): AudioData => {
        if (gain === 1.0) {return audio}
        const target = AudioData.create(audio.sampleRate, audio.numberOfFrames, audio.numberOfChannels)
        audio.frames.forEach((channel, index) => {
            const output = target.frames[index]
            for (let frame = 0; frame < channel.length; frame++) {output[frame] = channel[frame] * gain}
        })
        return target
    }

    export const nameOf = (date: Date): string => {
        const two = (value: int) => String(value).padStart(2, "0")
        return `Recording ${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} `
            + `${two(date.getHours())}.${two(date.getMinutes())}.${two(date.getSeconds())}`
    }
}
