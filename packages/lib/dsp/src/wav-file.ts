import {Arrays, int, panic} from "@opendaw/lib-std"
import {AudioData} from "./audio-data"
import {PcmData} from "./pcm-data"

export namespace WavFile {
    const MAGIC_RIFF = 0x46464952
    const MAGIC_WAVE = 0x45564157
    const MAGIC_FMT = 0x20746d66
    const MAGIC_DATA = 0x61746164

    type Layout = {
        readonly audioFormat: int
        readonly bitsPerSample: int
        readonly numberOfChannels: int
        readonly sampleRate: number
        readonly numberOfFrames: int
        readonly dataOffset: int
    }

    const locate = (view: DataView): Layout => {
        if (view.getUint32(0, true) !== MAGIC_RIFF
            || view.getUint32(8, true) !== MAGIC_WAVE) {
            return panic("Not a RIFF/WAVE file")
        }
        let fmtOffset = -1
        let dataOffset = -1
        let dataSize = 0
        for (let o = 12; o + 8 <= view.byteLength;) {
            const id = view.getUint32(o, true)
            const size = view.getUint32(o + 4, true)
            const next = o + 8 + ((size + 1) & ~1)
            if (id === MAGIC_FMT) fmtOffset = o + 8
            if (id === MAGIC_DATA) {
                dataOffset = o + 8
                dataSize = size
            }
            o = next
        }
        if (fmtOffset < 0 || dataOffset < 0) {
            return panic("Missing fmt or data chunk")
        }
        const audioFormat = view.getUint16(fmtOffset, true)  // 1 = PCM, 3 = IEEE float
        const numberOfChannels = view.getUint16(fmtOffset + 2, true)
        const sampleRate = view.getUint32(fmtOffset + 4, true)
        const blockAlign = view.getUint16(fmtOffset + 12, true)
        const bitsPerSample = view.getUint16(fmtOffset + 14, true)
        const bytesPerSample = bitsPerSample / 8
        if (blockAlign !== numberOfChannels * bytesPerSample) {
            return panic("Invalid block alignment")
        }
        const numberOfFrames = Math.floor(dataSize / blockAlign)
        return {audioFormat, bitsPerSample, numberOfChannels, sampleRate, numberOfFrames, dataOffset}
    }

    export const decodeFloats = (buffer: ArrayBuffer): AudioData => {
        const view = new DataView(buffer)
        const {audioFormat, bitsPerSample, numberOfChannels, sampleRate, numberOfFrames, dataOffset} = locate(view)
        const audioData = AudioData.create(sampleRate, numberOfFrames, numberOfChannels)
        if (audioFormat === 3 && bitsPerSample === 32) {
            const interleaved = new Float32Array(buffer, dataOffset, numberOfFrames * numberOfChannels)
            for (let i = 0, w = 0; i < numberOfFrames; i++) {
                for (let c = 0; c < numberOfChannels; c++) {
                    const value = interleaved[w++]
                    audioData.frames[c][i] = Number.isFinite(value) ? value : 0.0 // a float file can carry NaN or Infinity
                }
            }
        } else if (audioFormat === 1 && bitsPerSample === 16) {
            for (let i = 0, offset = dataOffset; i < numberOfFrames; i++) {
                for (let c = 0; c < numberOfChannels; c++) {
                    audioData.frames[c][i] = view.getInt16(offset, true) / 32768
                    offset += 2
                }
            }
        } else if (audioFormat === 1 && bitsPerSample === 24) {
            for (let i = 0, offset = dataOffset; i < numberOfFrames; i++) {
                for (let c = 0; c < numberOfChannels; c++) {
                    const low = view.getUint16(offset, true)
                    const high = view.getInt8(offset + 2)
                    audioData.frames[c][i] = (high * 65536 + low) / 8388608
                    offset += 3
                }
            }
        } else {
            return panic(`Unsupported WAV format: ${audioFormat}, ${bitsPerSample}-bit`)
        }
        return audioData
    }

    // whether the first 44 bytes are the header of a 16 bit PCM file as `encodePcm` writes it
    export const isSixteenBit = (head: Uint8Array): boolean => {
        if (head.byteLength < 44) {return false}
        const view = new DataView(head.buffer, head.byteOffset, head.byteLength)
        return view.getUint32(0, true) === MAGIC_RIFF && view.getUint32(8, true) === MAGIC_WAVE
            && view.getUint32(12, true) === MAGIC_FMT && view.getUint16(20, true) === 1 && view.getUint16(34, true) === 16
    }

    // 16 bit PCM stays 16 bit, everything else is decoded to floats
    export const decodePcm = (buffer: ArrayBuffer): PcmData => {
        const view = new DataView(buffer)
        const {audioFormat, bitsPerSample, numberOfChannels, sampleRate, numberOfFrames, dataOffset} = locate(view)
        if (audioFormat !== 1 || bitsPerSample !== 16) {return {format: "float32", ...decodeFloats(buffer)}}
        const frames = PcmData.createInt16(numberOfFrames, numberOfChannels)
        // an odd data offset cannot be viewed as 16 bit words
        const interleaved = dataOffset % 2 === 0 ? new Int16Array(buffer, dataOffset, numberOfFrames * numberOfChannels)
            : new Int16Array(buffer.slice(dataOffset, dataOffset + numberOfFrames * numberOfChannels * 2))
        frames.forEach((plane, channel) => {
            for (let frame = 0, index = channel; frame < numberOfFrames; frame++, index += numberOfChannels) {
                plane[frame] = interleaved[index]
            }
        })
        return {format: "int16", sampleRate, numberOfFrames, numberOfChannels, frames}
    }

    // 16 bit frames as 16 bit PCM with nothing rounded, float frames as `encodeFloats` writes them
    export const encodePcm = (pcm: PcmData): ArrayBuffer => {
        if (pcm.format === "float32") {return encodeFloats(pcm)}
        const {sampleRate, numberOfFrames, numberOfChannels, frames} = pcm
        const dataSize = numberOfFrames * numberOfChannels * 2
        const view = new DataView(new ArrayBuffer(44 + dataSize))
        view.setUint32(0, MAGIC_RIFF, true)
        view.setUint32(4, 36 + dataSize, true)
        view.setUint32(8, MAGIC_WAVE, true)
        view.setUint32(12, MAGIC_FMT, true)
        view.setUint32(16, 16, true)
        view.setUint16(20, 1, true)
        view.setUint16(22, numberOfChannels, true)
        view.setUint32(24, sampleRate, true)
        view.setUint32(28, sampleRate * numberOfChannels * 2, true)
        view.setUint16(32, numberOfChannels * 2, true)
        view.setUint16(34, 16, true)
        view.setUint32(36, MAGIC_DATA, true)
        view.setUint32(40, dataSize, true)
        const interleaved = new Int16Array(view.buffer, 44, numberOfFrames * numberOfChannels)
        frames.forEach((plane, channel) => {
            for (let frame = 0, index = channel; frame < numberOfFrames; frame++, index += numberOfChannels) {
                interleaved[index] = plane[frame]
            }
        })
        return view.buffer as ArrayBuffer
    }

    type AudioBufferLike = {
        readonly sampleRate: number
        readonly length: number
        readonly numberOfChannels: number
        getChannelData(channel: number): Float32Array
    }

    /**
     * Encode the audio as a 16-bit PCM WAV file. Float samples are clamped
     * to [-1, 1] and scaled to int16. Same input shape as `encodeFloats`
     * (`AudioData` or `AudioBufferLike`); output is a complete RIFF/WAVE
     * ArrayBuffer ready to drop into a Blob or pass to importers expecting
     * standard 16-bit WAV.
     */
    export const encodeInts16 = (audio: AudioData | AudioBufferLike, maxLength: int = Number.MAX_SAFE_INTEGER): ArrayBuffer =>
        encodeInts(audio, 2, maxLength)

    export const encodeInts24 = (audio: AudioData | AudioBufferLike, maxLength: int = Number.MAX_SAFE_INTEGER): ArrayBuffer =>
        encodeInts(audio, 3, maxLength)

    const encodeInts = (audio: AudioData | AudioBufferLike, bytesPerSample: 2 | 3, maxLength: int): ArrayBuffer => {
        const sampleRate = audio.sampleRate
        let numberOfFrames: number
        let numberOfChannels: number
        let frames: ReadonlyArray<Float32Array>
        if ("getChannelData" in audio) {
            frames = Arrays.create(index => audio.getChannelData(index), audio.numberOfChannels)
            numberOfFrames = audio.length
            numberOfChannels = audio.numberOfChannels
        } else {
            frames = audio.frames
            numberOfFrames = audio.numberOfFrames
            numberOfChannels = audio.frames.length
        }
        numberOfFrames = Math.min(maxLength, numberOfFrames)
        const dataSize = numberOfFrames * numberOfChannels * bytesPerSample
        const size = 44 + dataSize + (dataSize & 1)
        const buf = new ArrayBuffer(size)
        const view = new DataView(buf)
        view.setUint32(0, MAGIC_RIFF, true)
        view.setUint32(4, size - 8, true)
        view.setUint32(8, MAGIC_WAVE, true)
        view.setUint32(12, MAGIC_FMT, true)
        view.setUint32(16, 16, true)
        view.setUint16(20, 1, true) // 1 = PCM
        view.setUint16(22, numberOfChannels, true)
        view.setUint32(24, sampleRate, true)
        view.setUint32(28, sampleRate * numberOfChannels * bytesPerSample, true)
        view.setUint16(32, numberOfChannels * bytesPerSample, true)
        view.setUint16(34, 8 * bytesPerSample, true)
        view.setUint32(36, MAGIC_DATA, true)
        view.setUint32(40, dataSize, true)
        let w = 44
        for (let i = 0; i < numberOfFrames; ++i) {
            for (let j = 0; j < numberOfChannels; ++j) {
                const sample = frames[j][i]
                const clamped = sample < -1 ? -1 : sample > 1 ? 1 : sample
                if (bytesPerSample === 2) {
                    view.setInt16(w, Math.round(clamped * 0x7fff), true)
                } else {
                    const value = Math.round(clamped * 0x7fffff)
                    view.setUint16(w, value & 0xffff, true)
                    view.setInt8(w + 2, value >> 16)
                }
                w += bytesPerSample
            }
        }
        return view.buffer
    }

    export const encodeFloats = (audio: AudioData | AudioBufferLike, maxLength: int = Number.MAX_SAFE_INTEGER): ArrayBuffer => {
        const bytesPerChannel = Float32Array.BYTES_PER_ELEMENT
        const sampleRate = audio.sampleRate
        let numberOfFrames: number
        let numberOfChannels: number
        let frames: ReadonlyArray<Float32Array>
        if ("getChannelData" in audio) {
            frames = Arrays.create(index => audio.getChannelData(index), audio.numberOfChannels)
            numberOfFrames = audio.length
            numberOfChannels = audio.numberOfChannels
        } else {
            frames = audio.frames
            numberOfFrames = audio.numberOfFrames
            numberOfChannels = audio.frames.length
        }
        numberOfFrames = Math.min(maxLength, numberOfFrames)
        const size = 44 + numberOfFrames * numberOfChannels * bytesPerChannel
        const buf = new ArrayBuffer(size)
        const view = new DataView(buf)
        view.setUint32(0, MAGIC_RIFF, true)
        view.setUint32(4, size - 8, true)
        view.setUint32(8, MAGIC_WAVE, true)
        view.setUint32(12, MAGIC_FMT, true)
        view.setUint32(16, 16, true)
        view.setUint16(20, 3, true)
        view.setUint16(22, numberOfChannels, true)
        view.setUint32(24, sampleRate, true)
        view.setUint32(28, sampleRate * numberOfChannels * bytesPerChannel, true)
        view.setUint16(32, numberOfChannels * bytesPerChannel, true)
        view.setUint16(34, 8 * bytesPerChannel, true)
        view.setUint32(36, MAGIC_DATA, true)
        view.setUint32(40, numberOfChannels * numberOfFrames * bytesPerChannel, true)
        let w = 44
        for (let i = 0; i < numberOfFrames; ++i) {
            for (let j = 0; j < numberOfChannels; ++j) {
                view.setFloat32(w, frames[j][i], true)
                w += bytesPerChannel
            }
        }
        return view.buffer
    }
}
