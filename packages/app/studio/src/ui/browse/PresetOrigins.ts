import {isDefined, Optional, Provider, UUID} from "@opendaw/lib-std"
import {Box, BoxGraph} from "@opendaw/lib-box"
import {PresetEntry, PresetMeta, PresetSource} from "@opendaw/studio-core"

// The presets of the user a device came from or was saved as, until the studio closes: sharing it on the Community starts with
// their name, description and tags. By the id of the device's box, so it stands after an undo
export namespace PresetOrigins {
    const origins: Map<UUID.String, ReadonlyArray<UUID.String>> = new Map()

    const keyOf = ({address: {uuid}}: Box): UUID.String => UUID.toString(uuid)

    // the device has the preset now, one that is not the user's own leaves it without
    export const load = (box: Box, {uuid, source}: Pick<PresetEntry, "uuid" | "source">): void => {
        if (source === "user") {origins.set(keyOf(box), [uuid])} else {clear(box)}
    }

    // saved as a preset of its own and as a rack a device has both
    export const save = (box: Box, {uuid}: PresetMeta): void => {
        origins.set(keyOf(box), [...(origins.get(keyOf(box)) ?? []).filter(other => other !== uuid), uuid])
    }

    export const clear = (box: Box): void => {origins.delete(keyOf(box))}

    // `place` puts the preset into the project: the boxes it brings are the preset's
    export const placing = <T>(graph: BoxGraph, preset: { uuid: UUID.String, source: PresetSource }, place: Provider<T>): T => {
        const before = new Set(graph.boxes())
        const result = place()
        graph.boxes().forEach(box => {if (!before.has(box) && isDefined(box.tags.deviceType)) {load(box, preset)}})
        return result
    }

    // the newest one that fits what is about to be saved, as the user has it now: renamed since, or deleted
    export const find = (box: Box, presets: ReadonlyArray<PresetMeta>, fits: (preset: PresetMeta) => boolean): Optional<PresetMeta> =>
        (origins.get(keyOf(box)) ?? []).toReversed()
            .map(origin => presets.find(({uuid}) => uuid === origin))
            .filter(isDefined).find(fits)
}
