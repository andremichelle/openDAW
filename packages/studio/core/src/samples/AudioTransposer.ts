import {Option} from "@opendaw/lib-std"
import {AudioData} from "@opendaw/lib-dsp"
import {Promises} from "@opendaw/lib-runtime"
import {Workers} from "../Workers"

// Renders the transposed frames the engine asks for (a Nano's transpose) in the core worker.
export namespace AudioTransposer {
    let moduleUrl: Option<string> = Option.None

    export const install = (url: string): void => {moduleUrl = Option.wrap(url)}

    // A sample must still sound when its transposition cannot be rendered, so a failure plays the source.
    export const transpose = async (audioData: AudioData, cents: number): Promise<AudioData> => {
        if (cents === 0) {return audioData}
        const {status, value, error} = await Promises.tryCatch(Promise.resolve().then(() => Workers.Transpose
            .transpose(audioData, cents, moduleUrl.unwrap("AudioTransposer is not installed"))))
        if (status === "rejected") {
            console.warn("transpose unavailable:", error)
            return audioData
        }
        return value
    }
}
