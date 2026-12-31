import {isDefined, Optional, UUID} from "@opendaw/lib-std"
import {Box, DeviceSchemaBox, PrimitiveValues} from "@opendaw/lib-box"
import {PluginDeviceKey, PluginPresets} from "@opendaw/studio-adapters"
import {PluginPresetFiles} from "@opendaw/studio-core"

type Values = ReadonlyMap<string, PrimitiveValues>
type Entry<S> = { readonly values: Values, readonly state: S }

// What a device was with the values it had then, until the studio closes, by the id of its box. A preset loaded into an installed
// plugin's device keeps the box, an undo brings back the values alone: the entry closest to them says what the device is now. Other
// devices get a new box with a preset, they have one entry
export class DeviceStates<S> {
    static readonly #Limit = 32

    static #valuesOf(box: Box): Values {
        return box instanceof DeviceSchemaBox && PluginDeviceKey.ofBox(box).nonEmpty()
            ? PluginPresets.valuesOf(box, PluginPresetFiles.of(box.name).unwrapOrUndefined()) : new Map()
    }

    static #differing(values: Values, other: Values): number {
        return Array.from(values).filter(([path, value]) => other.get(path) !== value).length
            + Array.from(other.keys()).filter(path => !values.has(path)).length
    }

    readonly #entries: Map<UUID.String, ReadonlyArray<Entry<S>>> = new Map()

    // the device is this with the values it has now
    put(box: Box, state: S): void {
        const key = UUID.toString(box.address.uuid)
        const values = DeviceStates.#valuesOf(box)
        const others = (this.#entries.get(key) ?? []).filter(entry => DeviceStates.#differing(entry.values, values) > 0)
        this.#entries.set(key, [...others, {values, state}].slice(-DeviceStates.#Limit))
    }

    // before the first preset is loaded into the device, an undo leads back to `state`
    begin(box: Box, state: S): void {
        if (!this.#entries.has(UUID.toString(box.address.uuid))) {this.put(box, state)}
    }

    // the newest of the closest ones, `changed` when a value differs from it
    nearest(box: Box): Optional<{ readonly state: S, readonly changed: boolean }> {
        const entries = this.#entries.get(UUID.toString(box.address.uuid))
        if (!isDefined(entries)) {return undefined}
        const values = DeviceStates.#valuesOf(box)
        const distances = entries.map(entry => DeviceStates.#differing(entry.values, values))
        const distance = Math.min(...distances)
        return {state: entries[distances.lastIndexOf(distance)].state, changed: distance > 0}
    }
}
