import {ByteArrayInput, ByteArrayOutput, Func, isDefined, Option, panic, UUID} from "@opendaw/lib-std"
import {Address, BoxGraph, BoxSchema, GraphBytes, PointerTypes, SchemaRegistry} from "@opendaw/lib-box"
import {BoxIO, DeviceBaseSchemas, ParameterPointerRules} from "@opendaw/studio-boxes"
import {Pointers} from "@opendaw/studio-enums"
import {PluginCatalogue} from "./PluginCatalogue"
import {PluginBindings} from "./PluginBindings"
import {PluginBoxNames} from "./PluginBoxNames"

// a box type name says its plugin: a stock name through the catalogue, any other as `<plugin id>:<box name>`
export namespace PluginResolver {
    export type Kind = "instrument" | "audio-effect" | "midi-effect"
    // "" as pluginId when the name does not say, kind "box" for one of the plugin's other boxes
    export type Ref = { readonly boxType: string, readonly pluginId: string, readonly kind: Kind | "box" }
    // the plugin's box schemas, None when it cannot be loaded
    export type Load = (ref: Ref) => Promise<Option<ReadonlyArray<BoxSchema<PointerTypes>>>>

    // no plugin loads: every plugin box type becomes a placeholder
    export const NoPlugins: Load = async () => Option.None

    const installed: { load: Load, exactVersions: boolean } = {load: NoPlugins, exactVersions: true}
    const resolved: Map<string, Ref> = new Map()

    // the realm's plugin loader. Unless it wants `exactVersions`, a project opens with the installed version of a plugin whose own is missing
    export const install = (load: Load, exactVersions: boolean = false): void => {
        installed.load = load
        installed.exactVersions = exactVersions
    }

    // the loader of a realm that installs none
    export const installDefault = (load: Load): void => {if (installed.load === NoPlugins) {install(load)}}

    export const wantsExactVersions = (): boolean => installed.exactVersions

    // the name a stored box name is read as here: with the build it is bound to, or the installed one in place of a missing one
    export const nameHere = (name: string, exactVersions: boolean = installed.exactVersions): string => {
        const versioned = PluginBindings.versioned(name)
        if (exactVersions || PluginBoxNames.buildOf(versioned).isEmpty() || SchemaRegistry.find(versioned).nonEmpty()) {return versioned}
        return PluginCatalogue.byId(PluginBoxNames.pluginIdOf(versioned)).mapOr(({build}) => {
            const present = isDefined(build) ? PluginBoxNames.join(PluginBoxNames.plainOf(versioned), build) : versioned
            return SchemaRegistry.find(present).nonEmpty() ? present : versioned
        }, versioned)
    }

    // the plugin a box type belongs to: a stock plugin from the catalogue, any other from the id in the name
    export const pluginIdOf = (boxType: string): string =>
        PluginCatalogue.byBoxType(boxType).mapOr(({id}) => id, PluginBoxNames.pluginIdOf(boxType))

    // a serialized graph with the bound builds in its box names, the same bytes when there is nothing to bind
    export const versioned = <B extends ArrayBufferLike>(arrayBuffer: B, builds: PluginBindings.Bindings = PluginBindings.all()): B | ArrayBufferLike =>
        renamed(arrayBuffer, name => PluginBindings.versioned(name, builds))

    const renamed = <B extends ArrayBufferLike>(arrayBuffer: B, rename: Func<string, string>): B | ArrayBufferLike => {
        const names = Array.from(GraphBytes.names(arrayBuffer))
        if (names.every(name => rename(name) === name)) {return arrayBuffer}
        const input = new ByteArrayInput(arrayBuffer)
        const output = ByteArrayOutput.create()
        const numBoxes = input.readInt()
        output.writeInt(numBoxes)
        GraphBytes.entries(arrayBuffer).forEach(({creationIndex, name, uuid, fieldBytes}) => {
            const box = ByteArrayOutput.create()
            box.writeInt(creationIndex)
            box.writeString(rename(name))
            UUID.toDataOutput(box, uuid)
            box.writeBytes(fieldBytes)
            const bytes = new Int8Array(box.toArrayBuffer())
            output.writeInt(bytes.byteLength)
            output.writeBytes(bytes)
        })
        return output.toArrayBuffer()
    }

    // the plugin of a resolved or stock box type
    export const refOf = (boxType: string): Option<Ref> => {
        const ref = resolved.get(boxType)
        return isDefined(ref) ? Option.wrap(ref)
            : PluginCatalogue.byBoxType(boxType).map(({id, kind}) => ({boxType, pluginId: id, kind}))
    }

    // the base fields of the kind under the missing box type's name
    export const placeholderSchema = (ref: Ref): BoxSchema<Pointers> => {
        if (ref.kind === "box") {return {type: "box", class: {name: ref.boxType, fields: {}}}}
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

    // a box of a named plugin without a host slot is one of its other boxes, `strict` refuses a name of no plugin
    const refsFor = (unknown: ReadonlyArray<string>, kindOf: Func<string, Option<Kind>>, strict: boolean): ReadonlyArray<Ref> =>
        unknown.map(boxType => {
            const stock = refOf(boxType)
            if (stock.nonEmpty()) {return stock.unwrap()}
            const pluginId = pluginIdOf(boxType)
            return kindOf(boxType).match<Ref>({
                some: kind => ({boxType, pluginId, kind}),
                none: () => pluginId === "" && strict
                    ? panic(`No plugin is known for box type '${boxType}'`) : {boxType, pluginId, kind: "box"}
            })
        })

    const unknownRefs = (arrayBuffer: ArrayBufferLike): ReadonlyArray<Ref> => {
        const entries = GraphBytes.entries(arrayBuffer)
        const unknown = unknownTypes(entries.map(({name}) => name))
        if (unknown.length === 0) {return []}
        return refsFor(unknown, name => {
            const entry = entries.find(candidate => candidate.name === name)
            return isDefined(entry) ? kindFromHost(entries, entry) : Option.None
        }, true)
    }

    const registerPlaceholder = (ref: Ref): void => {
        resolved.set(ref.boxType, ref)
        SchemaRegistry.registerPlaceholder({schema: placeholderSchema(ref), fieldRules: ParameterPointerRules})
    }

    // resolves the unknown box types of a serialized graph, loading their plugins, returns the refs of those missing
    // a name without a build that no version is bound to loads its plugin first, which binds it
    export const resolve = async (arrayBuffer: ArrayBufferLike, load: Load = installed.load): Promise<ReadonlyArray<Ref>> => {
        const graph = versioned(arrayBuffer)
        const missing = await loadRefs(unknownRefs(graph), load)
        const bound = renamed(graph, name => nameHere(name))
        return bound === graph ? missing : loadRefs(unknownRefs(bound), load)
    }

    // resolves box types known by name, their kinds from where their boxes are hosted (a live room document)
    export const resolveNamed = async (names: Iterable<string>, kindOf: Func<string, Option<Kind>>,
                                       load: Load = installed.load): Promise<ReadonlyArray<Ref>> => {
        const unknown = unknownTypes(names)
        return unknown.length === 0 ? [] : loadRefs(refsFor(unknown, kindOf, false), load)
    }

    const loadRefs = async (needed: ReadonlyArray<Ref>, load: Load): Promise<ReadonlyArray<Ref>> => {
        const missing: Array<Ref> = []
        const versionOf = ({pluginId, boxType}: Ref): string => `${pluginId}:${PluginBoxNames.buildOf(boxType).mapOr(build => build, "")}`
        for (const version of new Set(needed.map(versionOf))) {
            const pluginTypes = needed.filter(ref => versionOf(ref) === version)
            const {pluginId} = pluginTypes[0]
            const schemas = pluginId === "" ? Option.None : await load(pluginTypes[0])
            if (schemas.nonEmpty()) {
                const loaded = schemas.unwrap()
                loaded.forEach(schema => SchemaRegistry.register(schema))
                // a live room of an older openDAW names no build, its boxes keep their names
                loaded.filter(({class: {name}}) => pluginTypes.some(({boxType}) => boxType === PluginBoxNames.plainOf(name)))
                    .map(schema => ({...schema, class: {...schema.class, name: PluginBoxNames.plainOf(schema.class.name)}}))
                    .filter(({class: {name}}) => SchemaRegistry.find(name).isEmpty())
                    .forEach(schema => SchemaRegistry.register(schema))
                pluginTypes.forEach(ref => {
                    if (SchemaRegistry.find(ref.boxType).nonEmpty()) {return resolved.set(ref.boxType, ref)}
                    registerPlaceholder(ref)
                    missing.push(ref)
                })
            } else {
                pluginTypes.forEach(ref => {
                    registerPlaceholder(ref)
                    missing.push(ref)
                })
            }
        }
        return missing
    }

    // the names without a build stay readable for a caller that decodes the bytes it passed
    const registerPlain = (names: Iterable<string>): void => Array.from(names)
        .filter(name => PluginBindings.versioned(name) !== name && SchemaRegistry.find(name).isEmpty())
        .forEach(name => SchemaRegistry.find(PluginBindings.versioned(name)).ifSome(schema =>
            SchemaRegistry.register({...schema, class: {...schema.class, name}})))

    // for a decode that cannot wait: unknown box types become placeholders, nothing loads. Returns the bytes to decode
    export const resolveOffline = (arrayBuffer: ArrayBufferLike, exactVersions: boolean = installed.exactVersions): ArrayBufferLike => {
        const graph = renamed(arrayBuffer, name => nameHere(name, exactVersions))
        unknownRefs(graph).forEach(registerPlaceholder)
        if (graph !== arrayBuffer) {
            registerPlain(GraphBytes.names(arrayBuffer))
            unknownRefs(arrayBuffer).forEach(registerPlaceholder)
        }
        return graph
    }
}
