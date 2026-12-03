import {Option, UUID} from "@opendaw/lib-std"
import {Address} from "@opendaw/lib-box"
import {PluginResolver} from "@opendaw/studio-adapters"
import * as Y from "yjs"
import {BoxTypes} from "./YSync"

// The box types of plugins in a Live Room: a type no class and no schema knows is resolved through the plugin resolver,
// its kind from the box its host pointer targets in the room document. A plugin that cannot load becomes a placeholder.
export const PluginBoxTypes: BoxTypes = {
    unknown: (name: string): boolean => PluginResolver.unknownTypes([name]).length > 0,
    resolve: async (names: ReadonlyArray<string>, boxes: Y.Map<unknown>): Promise<void> => {
        await PluginResolver.resolveNamed(names, kindIn(boxes))
    }
}

const mapOf = (value: unknown): Option<Y.Map<unknown>> => value instanceof Y.Map ? Option.wrap(value) : Option.None

// the kind of a box type, read from where its first box in the document is hosted (its host pointer, key 1)
const kindIn = (boxes: Y.Map<unknown>) => (name: string): Option<PluginResolver.Kind> =>
    Option.wrap(Array.from(boxes.values()).find(value => mapOf(value).mapOr(box => box.get("name") === name, false)))
        .flatMap(mapOf)
        .flatMap(box => mapOf(box.get("fields")))
        .flatMap(fields => {
            const host = fields.get("1")
            return typeof host === "string" ? Option.wrap(Address.decode(host)) : Option.None
        })
        .flatMap(address => mapOf(boxes.get(UUID.toString(address.uuid)))
            .flatMap(target => {
                const hostType = target.get("name")
                return typeof hostType === "string" ? PluginResolver.kindOfHost(hostType, address) : Option.None
            }))
