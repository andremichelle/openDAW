import {UUID} from "@opendaw/lib-std"
import {BoxGraph, DeviceFields, EffectDeviceSchemaBox, Field, Float32Field, StringField} from "@opendaw/lib-box"
import {PluginDevices} from "@opendaw/studio-adapters"

export type WaveshaperValues = { equation: string, inputGain: number, outputGain: number, mix: number }

// a Waveshaper device built from its plugin schema: input and output gain in dB, mix 0 to 1
export const createWaveshaper = (graph: BoxGraph, host: Field, {equation, inputGain, outputGain, mix}: WaveshaperValues,
                                 index: number = 0): EffectDeviceSchemaBox =>
    PluginDevices.createEffect(graph, "WaveshaperDeviceBox", UUID.generate(), box => {
        box.host.refer(host)
        box.index.setValue(index)
        DeviceFields.typed(box, "equation", StringField).setValue(equation)
        DeviceFields.typed(box, "inputGain", Float32Field).setValue(inputGain)
        DeviceFields.typed(box, "outputGain", Float32Field).setValue(outputGain)
        DeviceFields.typed(box, "mix", Float32Field).setValue(mix)
    })
