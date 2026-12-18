import {AudioData} from "@opendaw/lib-dsp"
import {stretchExports} from "./stretch-wasm"

export const transposeAudio = async (audioData: AudioData, cents: number, moduleUrl: string): Promise<AudioData> => {
    const exports = await stretchExports(moduleUrl)
    const {numberOfFrames, numberOfChannels, sampleRate, frames} = audioData
    if (numberOfFrames === 0) {return audioData}
    const bytes = numberOfFrames * 4
    // Allocate every plane before taking any view: a growing memory detaches every existing view.
    const leftPtr = exports.alloc_bytes(bytes)
    const rightPtr = exports.alloc_bytes(bytes)
    const outLeftPtr = exports.alloc_bytes(bytes)
    const outRightPtr = exports.alloc_bytes(bytes)
    new Float32Array(exports.memory.buffer, leftPtr, numberOfFrames).set(frames[0])
    new Float32Array(exports.memory.buffer, rightPtr, numberOfFrames).set(frames[numberOfChannels > 1 ? 1 : 0])
    exports.transpose(leftPtr, rightPtr, numberOfFrames, sampleRate, cents, outLeftPtr, outRightPtr)
    // transpose() allocates internally too, so the result views must be taken from the buffer afterwards.
    const transposed = AudioData.create(sampleRate, numberOfFrames, numberOfChannels)
    transposed.frames.forEach((plane, channel) => plane.set(
        new Float32Array(exports.memory.buffer, channel === 0 ? outLeftPtr : outRightPtr, numberOfFrames)))
    exports.free_bytes(leftPtr, bytes)
    exports.free_bytes(rightPtr, bytes)
    exports.free_bytes(outLeftPtr, bytes)
    exports.free_bytes(outRightPtr, bytes)
    return transposed
}
