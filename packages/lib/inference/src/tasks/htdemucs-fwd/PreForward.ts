import {HT_EPS, SEGMENT_LENGTH, STFT_FREQ_BINS, STFT_TIME_FRAMES} from "./Constants"
import {buildSpectrogramInput, StftContext} from "./Stft"

export type NormStats = {
    readonly mean: number
    readonly std: number
    readonly meant: number
    readonly stdt: number
}

export type PreForwardResult = NormStats & {
    readonly xBuf: Float32Array
    readonly xtBuf: Float32Array
}

const normalizeInPlace = (buffer: Float32Array): {mean: number, std: number} => {
    const n = buffer.length
    let sum = 0
    for (let index = 0; index < n; index++) {sum += buffer[index]}
    const mean = sum / n
    let sqSum = 0
    for (let index = 0; index < n; index++) {
        const diff = buffer[index] - mean
        sqSum += diff * diff
    }
    const std = Math.sqrt(sqSum / (n - 1))
    const invDenom = 1 / (HT_EPS + std)
    for (let index = 0; index < n; index++) {buffer[index] = (buffer[index] - mean) * invDenom}
    return {mean, std}
}

// Normalizes a planar stereo segment into the x and xt tensors plus the stats for de-normalizing
export const htdemucsPreForward = (stft: StftContext, segmentData: Float32Array): PreForwardResult => {
    const xBuf = new Float32Array(1 * 4 * STFT_FREQ_BINS * STFT_TIME_FRAMES)
    buildSpectrogramInput(stft, segmentData, xBuf, SEGMENT_LENGTH)
    const {mean, std} = normalizeInPlace(xBuf)
    const xtBuf = new Float32Array(segmentData.length)
    xtBuf.set(segmentData)
    const {mean: meant, std: stdt} = normalizeInPlace(xtBuf)
    return {xBuf, xtBuf, mean, std, meant, stdt}
}
