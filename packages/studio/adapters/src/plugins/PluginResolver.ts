import {Func, isDefined, Option, panic, UUID} from "@opendaw/lib-std"
import {Address, BoxGraph, BoxSchema, GraphBytes, PointerTypes, SchemaRegistry} from "@opendaw/lib-box"
import {BoxIO, DeviceBaseSchemas, ParameterPointerRules} from "@opendaw/studio-boxes"
import {Pointers} from "@opendaw/studio-enums"
import {PluginCatalogue} from "./PluginCatalogue"

// Before a serialized graph is decoded, every box type it holds must be known: a generated class, a registered schema
// or a placeholder. A box type name says which plugin it belongs to: a stock name through the catalogue, every other
// name carries its plugin id (`<plugin id>:<box name>`). The kind of a device comes from the slot its host pointer sits
// in. A plugin that loads registers its schemas, a missing one becomes a placeholder of its kind
// (plans/opendaw-plugins.md, decision 13).
export namespace PluginResolver {
    export type Kind = "instrument" | "audio-effect" | "midi-effect"
    // a plugin box type: the plugin it belongs to ("" when its name does not say) and the kind of device it is
    export type Ref = { readonly boxType: string, readonly pluginId: string, readonly kind: Kind }
    // the plugin's box schemas, None when it cannot be loaded
    export type Load = (ref: Ref) => Promise<Option<ReadonlyArray<BoxSchema<PointerTypes>>>>

    // no plugin loads: every plugin box type becomes a placeholder
    export const NoPlugins: Load = async () => Option.None

    let installed: Load = NoPlugins
    const resolved: Map<string, Ref> = new Map()

    // the realm's plugin loader
    export const install = (load: Load): void => {installed = load}

    // the plugin a box type belongs to: a stock plugin from the catalogue, any other from the id in the name
    export const pluginIdOf = (boxType: string): string => PluginCatalogue.byBoxType(boxType).mapOr(({id}) => id,
        boxType.includes(":") ? boxType.substring(0, boxType.indexOf(":")) : "")

    // the plugin of a resolved or stock box type
    export const refOf = (boxType: string): Option<Ref> => {
        const ref = resolved.get(boxType)
        return isDefined(ref) ? Option.wrap(ref)
            : PluginCatalogue.byBoxType(boxType).map(({id, kind}) => ({boxType, pluginId: id, kind}))
    }

    // the base fields of the kind under the missing box type's name
    export const placeholderSchema = (ref: Ref): BoxSchema<Pointers> => {
        const base: BoxSchema<Pointers> = DeviceBaseSchemas[ref.kind]
        return {...base, class: {...base.class, name: ref.boxType}}
    }

    const isGenerated = (name: string): name is keyof BoxIO.TypeMap => BoxIO.names.some(generated => generated === name)

    // the kind of a device whose host pointer targets `address` inside a box of type `hostType`
    export const kindOfHost = (hostType: string, address: Address): Option<Kind> => {
        if (!isGenerated(hostType)) {return Option.None}
        const scratch = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        scratch.beginTransaction()
        BoxIO.create(hostType, scratch, address.uuid)
        return scratch.findVertex(address).flatMap(vertex => {
            const accepts = vertex.pointerRules.accepts
            return accepts.includes(Pointers.InstrumentHost) ? Option.wrap<Kind>("instrument")
                : accepts.includes(Pointers.MIDIEffectHost) ? Option.wrap<Kind>("midi-effect")
                    : accepts.includes(Pointers.AudioEffectHost) ? Option.wrap<Kind>("audio-effect")
                        : Option.None
        })
    }

    // the kind a device box has, read from the slot its host pointer (key 1) sits in
    const kindFromHost = (entries: ReadonlyArray<GraphBytes.Entry>, entry: GraphBytes.Entry): Option<Kind> =>
        GraphBytes.pointerTarget(entry, 1).flatMap(address => {
            const target = entries.find(({uuid}) => UUID.equals(uuid, address.uuid))
            return isDefined(target) ? kindOfHost(target.name, address) : Option.None
        })

    // the box types no class and no schema knows yet (a placeholder does not stop a plugin from loading)
    export const unknownTypes = (names: Iterable<string>): ReadonlyArray<string> =>
        Array.from(new Set(names)).filter(name => !isGenerated(name) && SchemaRegistry.find(name).isEmpty())

    // the plugin and the kind of each unknown box type: a stock type from the catalogue, any other from its name and
    // the kind its host slot gives
    const refsFor = (unknown: ReadonlyArray<string>, kindOf: Func<string, Option<Kind>>): ReadonlyArray<Ref> =>
        unknown.map(boxType => {
            const stock = refOf(boxType)
            if (stock.nonEmpty()) {return stock.unwrap()}
            const kind = kindOf(boxType)
            return kind.nonEmpty()
                ? {boxType, pluginId: pluginIdOf(boxType), kind: kind.unwrap()}
                : panic(`No plugin is known for box type '${boxType}'`)
        })

    const unknownRefs = (arrayBuffer: ArrayBufferLike): ReadonlyArray<Ref> => {
        const entries = GraphBytes.entries(arrayBuffer)
        const unknown = unknownTypes(entries.map(({name}) => name))
        if (unknown.length === 0) {return []}
        return refsFor(unknown, name => {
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

    // resolves box types known by name, their kinds from where their boxes are hosted (a live room document)
    export const resolveNamed = async (names: Iterable<string>, kindOf: Func<string, Option<Kind>>,
                                       load: Load = installed): Promise<ReadonlyArray<Ref>> => {
        const unknown = unknownTypes(names)
        return unknown.length === 0 ? [] : loadRefs(refsFor(unknown, kindOf), load)
    }

    const loadRefs = async (needed: ReadonlyArray<Ref>, load: Load): Promise<ReadonlyArray<Ref>> => {
        const missing: Array<Ref> = []
        for (const pluginId of new Set(needed.map(({pluginId}) => pluginId))) {
            const pluginTypes = needed.filter(ref => ref.pluginId === pluginId)
            const schemas = pluginId === "" ? Option.None : await load(pluginTypes[0])
            if (schemas.nonEmpty()) {
                schemas.unwrap().forEach(schema => SchemaRegistry.register(schema))
                pluginTypes.forEach(ref => resolved.set(ref.boxType, ref))
            } else {
                pluginTypes.forEach(ref => {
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
