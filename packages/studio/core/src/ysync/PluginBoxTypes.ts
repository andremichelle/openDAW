import {Option, UUID} from "@opendaw/lib-std"
import {BoxGraph} from "@opendaw/lib-box"
import {BoxIO, PluginRefBox} from "@opendaw/studio-boxes"
import {PluginResolver} from "@opendaw/studio-adapters"
import * as Y from "yjs"
import {YMapper} from "./YMapper"
import {BoxTypes} from "./YSync"

// The box types of plugins in a Live Room: a type no class and no schema knows is resolved through the plugin resolver,
// with the refs the room document holds (its PluginRefBoxes). A plugin that cannot load becomes a placeholder.
export const PluginBoxTypes: BoxTypes = {
    unknown: (name: string): boolean => PluginResolver.unknownTypes([name]).length > 0,
    resolve: async (names: ReadonlyArray<string>, boxes: Y.Map<unknown>): Promise<void> => {
        await PluginResolver.resolveNamed(names, refsIn(boxes))
    }
}

const isKind = (value: string): value is PluginResolver.Kind =>
    value === "instrument" || value === "audio-effect" || value === "midi-effect"

const refsIn = (boxes: Y.Map<unknown>): ReadonlyArray<PluginResolver.Ref> => {
    const scratch = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
    scratch.beginTransaction()
    return Array.from(boxes.entries()).flatMap(([key, value]) => {
        if (!(value instanceof Y.Map) || value.get("name") !== "PluginRefBox") {return []}
        const fields = value.get("fields")
        if (!(fields instanceof Y.Map)) {return []}
        const box = PluginRefBox.create(scratch, UUID.parse(key), box => YMapper.applyFromBoxMap(box, fields))
        const kind = box.kind.getValue()
        return isKind(kind)
            ? [{boxType: box.boxType.getValue(), pluginId: box.pluginId.getValue(), version: box.version.getValue(), kind}]
            : []
    })
}
