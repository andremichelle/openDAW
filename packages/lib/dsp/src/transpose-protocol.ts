import {AudioData} from "./audio-data"

export interface TransposeProtocol {
    // Signalsmith pitch shift by `cents` at unchanged length. The module url travels with the call as in `BpmProtocol`.
    transpose(audioData: AudioData, cents: number, moduleUrl: string): Promise<AudioData>
}
