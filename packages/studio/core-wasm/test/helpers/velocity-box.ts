import {isDefined, UUID} from "@opendaw/lib-std"
import {BoxGraph, DeviceFields, EffectDeviceSchemaBox, Field, Float32Field, Int32Field} from "@opendaw/lib-box"
import {PluginDevices} from "@opendaw/studio-adapters"

export type VelocityValues = {
    magnetPosition?: number, magnetStrength?: number, randomSeed?: number, randomAmount?: number, offset?: number, mix?: number
}

// a Velocity device built from its plugin schema, the values left out keep their defaults
export const createVelocity = (graph: BoxGraph, host: Field, values: VelocityValues = {}, index: number = 0): EffectDeviceSchemaBox =>
    PluginDevices.createEffect(graph, "VelocityDeviceBox", UUID.generate(), box => {
        box.host.refer(host)
        box.index.setValue(index)
        const {magnetPosition, magnetStrength, randomSeed, randomAmount, offset, mix} = values
        const float = (name: string, value?: number): void => {
            if (isDefined(value)) {DeviceFields.typed(box, name, Float32Field).setValue(value)}
        }
        float("magnetPosition", magnetPosition)
        float("magnetStrength", magnetStrength)
        float("randomAmount", randomAmount)
        float("offset", offset)
        float("mix", mix)
        if (isDefined(randomSeed)) {DeviceFields.typed(box, "randomSeed", Int32Field).setValue(randomSeed)}
    })
