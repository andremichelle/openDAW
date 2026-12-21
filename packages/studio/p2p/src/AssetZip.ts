import {AudioData, WavFile} from "@opendaw/lib-dsp"
import {SampleMetaData, SoundfontMetaData} from "@opendaw/studio-adapters"

export namespace AssetZip {
    // jszip is a chunk of its own, loaded with the first transfer
    const library = () => import("jszip").then(({default: JSZip}) => JSZip)

    export const packSample = async (wavBytes: ArrayBuffer, meta: SampleMetaData): Promise<ArrayBuffer> => {
        const JSZip = await library()
        const zip = new JSZip()
        zip.file("audio.wav", wavBytes)
        zip.file("meta.json", JSON.stringify(meta))
        return zip.generateAsync({type: "arraybuffer"})
    }

    export const unpackSample = async (zipBytes: ArrayBuffer): Promise<[AudioData, SampleMetaData]> => {
        const JSZip = await library()
        const zip = await JSZip.loadAsync(zipBytes)
        const wavBytes = await zip.file("audio.wav")!.async("arraybuffer")
        const metaJson = await zip.file("meta.json")!.async("string")
        const audioData = WavFile.decodeFloats(wavBytes)
        const meta = SampleMetaData.parse(JSON.parse(metaJson))
        return [audioData, meta]
    }

    export const packSoundfont = async (sf2Bytes: ArrayBuffer, meta: SoundfontMetaData): Promise<ArrayBuffer> => {
        const JSZip = await library()
        const zip = new JSZip()
        zip.file("soundfont.sf2", sf2Bytes)
        zip.file("meta.json", JSON.stringify(meta))
        return zip.generateAsync({type: "arraybuffer"})
    }

    export const unpackSoundfont = async (zipBytes: ArrayBuffer): Promise<[ArrayBuffer, SoundfontMetaData]> => {
        const JSZip = await library()
        const zip = await JSZip.loadAsync(zipBytes)
        const sf2Bytes = await zip.file("soundfont.sf2")!.async("arraybuffer")
        const metaJson = await zip.file("meta.json")!.async("string")
        const meta = SoundfontMetaData.parse(JSON.parse(metaJson))
        return [sf2Bytes, meta]
    }
}
