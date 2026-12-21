import {UUID} from "@opendaw/lib-std"
import {BoxGraph, DeviceFields, EffectDeviceSchemaBox, Field, Float32Field, Int32Field} from "@opendaw/lib-box"
import {PluginDevices} from "@opendaw/studio-adapters"

export type FoldValues = { drive: number, overSampling: number, volume: number }

// a Fold device built from its plugin schema (plans/opendaw-plugins.md, step 7): drive and volume in dB, the
// over-sampling index 0, 1 or 2
export const createFold = (graph: BoxGraph, host: Field, {drive, overSampling, volume}: FoldValues,
                           index: number = 0): EffectDeviceSchemaBox =>
    PluginDevices.createEffect(graph, "FoldDeviceBox", UUID.generate(), box => {
        box.host.refer(host)
        box.index.setValue(index)
        DeviceFields.typed(box, "drive", Float32Field).setValue(drive)
        DeviceFields.typed(box, "overSampling", Int32Field).setValue(overSampling)
        DeviceFields.typed(box, "volume", Float32Field).setValue(volume)
    })
