import {HOP, OVERLAP, SEGMENT_LENGTH} from "./Constants"

export type Segment = {
    readonly data: Float32Array
    readonly startSample: number
    readonly isLast: boolean
    readonly padSamples: number
}

export type Chunked = {
    readonly segments: ReadonlyArray<Segment>
    readonly totalSamples: number
}

export const chunkStereo = (left: Float32Array, right: Float32Array): Chunked => {
    const totalSamples = left.length
    const count = Math.max(1, Math.ceil((totalSamples - OVERLAP) / HOP))
    const segments: Array<Segment> = []
    for (let segmentIndex = 0; segmentIndex < count; segmentIndex++) {
        const start = segmentIndex * HOP
        const data = new Float32Array(2 * SEGMENT_LENGTH)
        const copyLen = Math.max(0, Math.min(SEGMENT_LENGTH, totalSamples - start))
        if (copyLen > 0) {
            data.set(left.subarray(start, start + copyLen), 0)
            data.set(right.subarray(start, start + copyLen), SEGMENT_LENGTH)
        }
        const padSamples = SEGMENT_LENGTH - copyLen
        segments.push({data, startSample: start, isLast: segmentIndex === count - 1, padSamples})
    }
    return {segments, totalSamples}
}

export const buildTriangularWeights = (): Float32Array => {
    const weights = new Float32Array(SEGMENT_LENGTH)
    for (let sampleIndex = 0; sampleIndex < SEGMENT_LENGTH; sampleIndex++) {
        if (sampleIndex < OVERLAP) {
            weights[sampleIndex] = (sampleIndex + 1) / OVERLAP
        } else if (sampleIndex >= SEGMENT_LENGTH - OVERLAP) {
            weights[sampleIndex] = (SEGMENT_LENGTH - sampleIndex) / OVERLAP
        } else {
            weights[sampleIndex] = 1.0
        }
    }
    return weights
}
