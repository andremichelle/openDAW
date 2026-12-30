import {NUM_STEMS, SEGMENT_LENGTH, STFT_FREQ_BINS, STFT_HOP, STFT_TIME_FRAMES} from "./Constants"
import {NormStats} from "./PreForward"
import {StftContext} from "./Stft"

const CAC = 4
const STEREO = 2

// Returns stems laid out as [1, 4, 2, SEGMENT_LENGTH]
export const htdemucsPostForward = (
    stft: StftContext,
    xOut: Float32Array,
    xtOut: Float32Array,
    {mean, std, meant, stdt}: NormStats
): Float32Array => {
    const FR = STFT_FREQ_BINS
    const T = STFT_TIME_FRAMES
    const FR_PLUS_1 = FR + 1
    const T_PLUS_4 = T + 4
    const nBinsFull = FR_PLUS_1 * T_PLUS_4
    const sources = new Float32Array(1 * NUM_STEMS * STEREO * SEGMENT_LENGTH)
    const realBuf = new Float32Array(nBinsFull)
    const imagBuf = new Float32Array(nBinsFull)
    for (let stem = 0; stem < NUM_STEMS; stem++) {
        for (let chan = 0; chan < STEREO; chan++) {
            const cacRealIdx = stem * (CAC * FR * T) + (chan * 2 + 0) * (FR * T)
            const cacImagIdx = stem * (CAC * FR * T) + (chan * 2 + 1) * (FR * T)
            realBuf.fill(0)
            imagBuf.fill(0)
            for (let freqIndex = 0; freqIndex < FR; freqIndex++) {
                for (let frameIndex = 0; frameIndex < T; frameIndex++) {
                    const srcR = cacRealIdx + freqIndex * T + frameIndex
                    const srcI = cacImagIdx + freqIndex * T + frameIndex
                    const dst = freqIndex * T_PLUS_4 + (frameIndex + 2)
                    realBuf[dst] = xOut[srcR] * std + mean
                    imagBuf[dst] = xOut[srcI] * std + mean
                }
            }
            const wave = stft.computeIstftChannel(realBuf, imagBuf, T_PLUS_4)
            const trimStart = (STFT_HOP / 2) * 3
            const dstBase = stem * (STEREO * SEGMENT_LENGTH) + chan * SEGMENT_LENGTH
            for (let sampleIndex = 0; sampleIndex < SEGMENT_LENGTH; sampleIndex++) {
                sources[dstBase + sampleIndex] = wave[trimStart + sampleIndex]
            }
        }
    }
    for (let stem = 0; stem < NUM_STEMS; stem++) {
        for (let chan = 0; chan < STEREO; chan++) {
            const base = stem * (STEREO * SEGMENT_LENGTH) + chan * SEGMENT_LENGTH
            for (let sampleIndex = 0; sampleIndex < SEGMENT_LENGTH; sampleIndex++) {
                sources[base + sampleIndex] += xtOut[base + sampleIndex] * stdt + meant
            }
        }
    }
    return sources
}
