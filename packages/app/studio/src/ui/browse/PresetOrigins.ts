import {isDefined, Optional, Provider, UUID} from "@opendaw/lib-std"
import {Box, BoxGraph, DeviceSchemaBox} from "@opendaw/lib-box"
import {PluginDeviceKey} from "@opendaw/studio-adapters"
import {PresetEntry, PresetMeta} from "@opendaw/studio-core"
import {DeviceStates} from "@/ui/browse/DeviceStates"
import {PluginPresetChoice} from "@/ui/plugins/PluginPresetChoice"

// The presets of the user a device came from or was saved as, until the studio closes: sharing it on the Community starts with
// their name, description and tags. After an undo it has those from before
export namespace PresetOrigins {
    type Identity = Pick<PresetEntry, "uuid" | "source">

    const origins: DeviceStates<ReadonlyArray<UUID.String>> = new DeviceStates()

    const originsOf = (box: Box): ReadonlyArray<UUID.String> => origins.nearest(box)?.state ?? []

    // a preset is about to be loaded into the device, which keeps its box
    export const begin = (box: Box): void => origins.begin(box, [])

    // the device has the preset now, one that is not the user's own leaves it without
    export const load = (box: Box, {uuid, source}: Identity): void => origins.put(box, source === "user" ? [uuid] : [])

    // saved as a preset of its own and as a rack a device has both
    export const save = (box: Box, {uuid}: PresetMeta): void =>
        origins.put(box, [...originsOf(box).filter(other => other !== uuid), uuid])

    // the device got a new box with another version of its plugin
    export const move = (from: Box, to: Box): void => origins.put(to, originsOf(from))

    export const clear = (box: Box): void => origins.put(box, [])

    // `place` puts the preset into the project: the boxes it brings are the preset's
    export const placing = <T>(graph: BoxGraph, preset: Identity, place: Provider<T>): T => {
        const before = new Set(graph.boxes())
        const result = place()
        graph.boxes().forEach(box => {
            if (before.has(box) || !isDefined(box.tags.deviceType)) {return}
            load(box, preset)
            if (box instanceof DeviceSchemaBox && PluginDeviceKey.ofBox(box).nonEmpty()) {PluginPresetChoice.choose(box, preset)}
        })
        return result
    }

    // the newest one that fits what is about to be saved, as the user has it now: renamed since, or deleted
    export const find = (box: Box, presets: ReadonlyArray<PresetMeta>, fits: (preset: PresetMeta) => boolean): Optional<PresetMeta> =>
        originsOf(box).toReversed()
            .map(origin => presets.find(({uuid}) => uuid === origin))
            .filter(isDefined).find(fits)
}
