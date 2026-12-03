import {isDefined, Option, panic, UUID} from "@opendaw/lib-std"
import {BoxGraph, BoxSchema, GraphBytes, PointerTypes, SchemaRegistry} from "@opendaw/lib-box"
import {BoxIO, DeviceBaseSchemas, ParameterPointerRules, PluginRefBox} from "@opendaw/studio-boxes"
import {Pointers} from "@opendaw/studio-enums"
import {PluginCatalogue} from "./PluginCatalogue"

// Before a serialized graph is decoded, every box type it holds must be known: a generated class, a registered schema
// or a placeholder. A plugin box type is found through the graph's PluginRefBoxes, then the catalogue, then the slot
// its host pointer sits in (presets and clipboard copies carry no refs). A plugin that loads registers its schemas, a
// missing one becomes a placeholder of its kind (plans/opendaw-plugins.md, step 4).
export namespace PluginResolver {
    export type Kind = "instrument" | "audio-effect" | "midi-effect"
    export type Ref = { readonly boxType: string, readonly pluginId: string, readonly version: string, readonly kind: Kind }
    // the plugin's box schemas, None when it cannot be loaded
    export type Load = (ref: Ref) => Promise<Option<ReadonlyArray<BoxSchema<PointerTypes>>>>

    // no plugin loads: every plugin box type becomes a placeholder
    export const NoPlugins: Load = async () => Option.None

    let installed: Load = NoPlugins
    const resolved: Map<string, Ref> = new Map()

    // the realm's plugin loader
    export const install = (load: Load): void => {installed = load}

    // the plugin a resolved box type belongs to, for the target project's PluginRefBox
    export const refOf = (boxType: string): Option<Ref> => Option.wrap(resolved.get(boxType))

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

    // the kind a device box has, read from the slot its host pointer (key 1) sits in
    const kindFromHost = (entries: ReadonlyArray<GraphBytes.Entry>, entry: GraphBytes.Entry): Option<Kind> =>
        GraphBytes.pointerTarget(entry, 1).flatMap(address => {
            const target = entries.find(({uuid}) => UUID.equals(uuid, address.uuid))
            if (!isDefined(target) || !BoxIO.names.includes(target.name as keyof BoxIO.TypeMap)) {return Option.None}
            const scratch = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
            scratch.beginTransaction()
            BoxIO.create(target.name as keyof BoxIO.TypeMap, scratch, target.uuid)
            return scratch.findVertex(address).flatMap(vertex => {
                const accepts = vertex.pointerRules.accepts
                return accepts.includes(Pointers.InstrumentHost) ? Option.wrap<Kind>("instrument")
                    : accepts.includes(Pointers.MIDIEffectHost) ? Option.wrap<Kind>("midi-effect")
                        : accepts.includes(Pointers.AudioEffectHost) ? Option.wrap<Kind>("audio-effect")
                            : Option.None
            })
        })

    // the box types no class and no schema knows yet (a placeholder does not stop a plugin from loading)
    export const unknownTypes = (names: Iterable<string>): ReadonlyArray<string> => {
        const generated: ReadonlySet<string> = new Set(BoxIO.names)
        return Array.from(new Set(names)).filter(name => !generated.has(name) && SchemaRegistry.find(name).isEmpty())
    }

    // the plugin of each unknown box type: its ref, else the catalogue, else the kind its host slot gives
    const refsFor = (unknown: ReadonlyArray<string>, refs: ReadonlyArray<Ref>, kindOf: (name: string) => Option<Kind>): ReadonlyArray<Ref> =>
        unknown.map(name => {
            const ref = refs.find(({boxType}) => boxType === name)
            if (isDefined(ref)) {return ref}
            const manifest = PluginCatalogue.byBoxType(name)
            if (manifest.nonEmpty()) {
                const {id, kind} = manifest.unwrap()
                return {boxType: name, pluginId: id, version: "", kind}
            }
            const kind = kindOf(name)
            return kind.nonEmpty()
                ? {boxType: name, pluginId: "", version: "", kind: kind.unwrap()}
                : panic(`No plugin is known for box type '${name}'`)
        })

    const unknownRefs = (arrayBuffer: ArrayBufferLike): ReadonlyArray<Ref> => {
        const entries = GraphBytes.entries(arrayBuffer)
        const unknown = unknownTypes(entries.map(({name}) => name))
        if (unknown.length === 0) {return []}
        return refsFor(unknown, refsOf(arrayBuffer), name => {
            const entry = entries.find(candidate => candidate.name === name)
            return isDefined(entry) ? kindFromHost(entries, entry) : Option.None
        })
    }

    const registerPlaceholder = (ref: Ref): void => {
        resolved.set(ref.boxType, ref)
        SchemaRegistry.registerPlaceholder({schema: placeholderSchema(ref), fieldRules: ParameterPointerRules})
    }

    // resolves the unknown box types of a serialized graph, loading their plugins, returns the refs of those missing
    export const resolve = async (arrayBuffer: ArrayBufferLike, load: Load = installed): Promise<ReadonlyArray<Ref>> =>
        loadRefs(unknownRefs(arrayBuffer), load)

    // resolves box types known by name and by the refs that came with them (a live room document)
    export const resolveNamed = async (names: Iterable<string>, refs: ReadonlyArray<Ref>,
                                       load: Load = installed): Promise<ReadonlyArray<Ref>> => {
        const unknown = unknownTypes(names)
        return unknown.length === 0 ? [] : loadRefs(refsFor(unknown, refs, () => Option.None), load)
    }

    const loadRefs = async (needed: ReadonlyArray<Ref>, load: Load): Promise<ReadonlyArray<Ref>> => {
        const missing: Array<Ref> = []
        for (const pluginId of new Set(needed.map(({pluginId}) => pluginId))) {
            const pluginRefs = needed.filter(ref => ref.pluginId === pluginId)
            const schemas = pluginId === "" ? Option.None : await load(pluginRefs[0])
            if (schemas.nonEmpty()) {
                schemas.unwrap().forEach(schema => SchemaRegistry.register(schema))
                pluginRefs.forEach(ref => resolved.set(ref.boxType, ref))
            } else {
                pluginRefs.forEach(ref => {
                    registerPlaceholder(ref)
                    missing.push(ref)
                })
            }
        }
        return missing
    }

    // for a decode that cannot wait: unknown box types become placeholders, nothing loads
    export const resolveOffline = (arrayBuffer: ArrayBufferLike): void => unknownRefs(arrayBuffer).forEach(registerPlaceholder)
}
