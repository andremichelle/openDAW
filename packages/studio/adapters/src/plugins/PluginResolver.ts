import {isDefined, Option, panic} from "@opendaw/lib-std"
import {BoxGraph, BoxSchema, GraphBytes, PointerTypes, SchemaRegistry} from "@opendaw/lib-box"
import {BoxIO, DeviceBaseSchemas, ParameterPointerRules, PluginRefBox} from "@opendaw/studio-boxes"
import {Pointers} from "@opendaw/studio-enums"

// Before a serialized graph is decoded, every box type it holds must be known: a generated class, a registered schema
// or a placeholder. Box types of plugins are resolved through the graph's PluginRefBoxes: a plugin that loads registers
// its schemas, a missing one becomes a placeholder of its kind (plans/opendaw-plugins.md, step 4).
export namespace PluginResolver {
    export type Kind = "instrument" | "audio-effect" | "midi-effect"
    export type Ref = { readonly boxType: string, readonly pluginId: string, readonly version: string, readonly kind: Kind }
    // the plugin's box schemas, None when it cannot be loaded
    export type Load = (ref: Ref) => Promise<Option<ReadonlyArray<BoxSchema<PointerTypes>>>>

    // no plugin loads: every plugin box type becomes a placeholder
    export const NoPlugins: Load = async () => Option.None

    const isKind = (value: string): value is Kind =>
        value === "instrument" || value === "audio-effect" || value === "midi-effect"

    export const refsOf = (arrayBuffer: ArrayBufferLike): ReadonlyArray<Ref> => {
        const scratch = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        scratch.beginTransaction()
        return GraphBytes.entries(arrayBuffer)
            .filter(({name}) => name === "PluginRefBox")
            .map(({uuid, fields}) => {
                const box = PluginRefBox.create(scratch, uuid, box => box.read(fields))
                const kind = box.kind.getValue()
                if (!isKind(kind)) {return panic(`PluginRefBox of '${box.boxType.getValue()}' has no kind ('${kind}')`)}
                return {boxType: box.boxType.getValue(), pluginId: box.pluginId.getValue(), version: box.version.getValue(), kind}
            })
    }

    // the base fields of the kind under the missing box type's name
    export const placeholderSchema = (ref: Ref): BoxSchema<Pointers> => {
        const base: BoxSchema<Pointers> = DeviceBaseSchemas[ref.kind]
        return {...base, class: {...base.class, name: ref.boxType}}
    }

    // resolves the unknown box types of a serialized graph, returns the refs of the plugins that are missing
    export const resolve = async (arrayBuffer: ArrayBufferLike, load: Load): Promise<ReadonlyArray<Ref>> => {
        const generated: ReadonlySet<string> = new Set(BoxIO.names)
        const unknown = Array.from(GraphBytes.names(arrayBuffer))
            .filter(name => !generated.has(name) && !SchemaRegistry.knows(name))
        if (unknown.length === 0) {return []}
        const refs = refsOf(arrayBuffer)
        const needed = unknown.map(name => {
            const ref = refs.find(({boxType}) => boxType === name)
            return isDefined(ref) ? ref : panic(`No plugin is known for box type '${name}'`)
        })
        const plugins = Array.from(new Set(needed.map(({pluginId}) => pluginId)))
        const missing: Array<Ref> = []
        for (const pluginId of plugins) {
            const pluginRefs = needed.filter(ref => ref.pluginId === pluginId)
            const schemas = await load(pluginRefs[0])
            if (schemas.nonEmpty()) {
                schemas.unwrap().forEach(schema => SchemaRegistry.register(schema))
            } else {
                pluginRefs.forEach(ref => {
                    SchemaRegistry.registerPlaceholder({schema: placeholderSchema(ref), fieldRules: ParameterPointerRules})
                    missing.push(ref)
                })
            }
        }
        return missing
    }
}
