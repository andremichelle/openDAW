// A box whose plugin is missing loads as a placeholder: the project saves back byte identical, pointers into the box
// stay (resolved for top-level fields, kept unresolved for nested ones), and the checksum covers only the known fields,
// as the engine reads only those. With the plugin back, every pointer resolves again.
import {describe, expect, it} from "vitest"
import {asInstanceOf, Option, panic, Procedure, UUID} from "@opendaw/lib-std"
import {Box} from "./box"
import {BoxGraph} from "./graph"
import {Address} from "./address"
import {PointerField} from "./pointer"
import {BoxSchema} from "./schema"
import {SchemaBox} from "./schema-box"
import {Placeholder, PlaceholderBox, RawField} from "./placeholder-box"

enum Pointer {Host = "Host", Param = "Param", Device = "Device"}

const HostSchema: BoxSchema<Pointer> = {
    type: "box", class: {name: "HostBox", fields: {1: {type: "field", name: "devices", pointerRules: {accepts: [Pointer.Host], mandatory: false}}}}
}
const ParamRules = {accepts: [Pointer.Param], mandatory: false}
const PluginSchema: BoxSchema<Pointer> = {
    type: "box", pointerRules: {accepts: [Pointer.Device], mandatory: false},
    class: {
        name: "PluginBox", fields: {
            1: {type: "pointer", name: "host", pointerType: Pointer.Host, mandatory: true},
            2: {type: "int32", name: "index", constraints: "index", unit: "", value: 0},
            10: {type: "float32", name: "gain", pointerRules: ParamRules, constraints: "any", unit: "dB", value: 0},
            11: {
                type: "object", name: "band", class: {
                    name: "Band", fields: {1: {type: "float32", name: "frequency", pointerRules: ParamRules, constraints: "any", unit: "Hz", value: 440}}
                }
            }
        }
    }
}
const AutomationSchema: BoxSchema<Pointer> = {
    type: "box", class: {name: "AutomationBox", fields: {1: {type: "pointer", name: "target", pointerType: Pointer.Param, mandatory: true}}}
}
const KnownPluginSchema: BoxSchema<Pointer> = {
    type: "box", pointerRules: PluginSchema.pointerRules,
    class: {name: "PluginBox", fields: {1: PluginSchema.class.fields[1], 2: PluginSchema.class.fields[2]}}
}
const placeholder: Placeholder = {schema: KnownPluginSchema, fieldRules: ParamRules}

type Factory = (name: string, graph: BoxGraph, uuid: UUID.Bytes, constructor?: Procedure<Box>) => Box
const factoryOf = (plugin: (graph: BoxGraph, uuid: UUID.Bytes, constructor?: Procedure<Box>) => Box): Factory =>
    (name, graph, uuid, constructor) => {
        switch (name) {
            case "HostBox": return SchemaBox.create(graph, uuid, HostSchema, constructor)
            case "AutomationBox": return SchemaBox.create(graph, uuid, AutomationSchema, constructor)
            case "PluginBox": return plugin(graph, uuid, constructor)
            default: return panic(`unknown ${name}`)
        }
    }
const withPlugin = factoryOf((graph, uuid, constructor) => SchemaBox.create(graph, uuid, PluginSchema, constructor))
const withPlaceholder = factoryOf((graph, uuid, constructor) => PlaceholderBox.create(graph, uuid, placeholder, constructor))
const engineView = factoryOf((graph, uuid, constructor) => SchemaBox.create(graph, uuid, KnownPluginSchema, constructor))

// the field bytes of every box: a graph's own bytes carry the process wide creation index of each box
const fieldBytes = (graph: BoxGraph): Record<string, ReadonlyArray<number>> => Object.fromEntries(graph.boxes()
    .map(box => [UUID.toString(box.address.uuid), Array.from(new Int8Array(box.toArrayBuffer()))]))

const load = (factory: Factory, bytes: ArrayBufferLike): BoxGraph => {
    const graph = new BoxGraph(Option.wrap(factory))
    graph.fromArrayBuffer(bytes, false)
    return graph
}

describe("PlaceholderBox", () => {
    const HOST = UUID.generate(), PLUGIN = UUID.generate(), TOP = UUID.generate(), NESTED = UUID.generate()
    const original = (): BoxGraph => {
        const graph = new BoxGraph(Option.wrap(withPlugin))
        graph.beginTransaction()
        const host = SchemaBox.create(graph, HOST, HostSchema)
        const plugin = SchemaBox.create(graph, PLUGIN, PluginSchema)
        asInstanceOf(plugin.field("host").unwrap("host"), PointerField).refer(host.field("devices").unwrap("devices"))
        const automate = (uuid: UUID.Bytes, address: Address): void => {
            const automation = SchemaBox.create(graph, uuid, AutomationSchema)
            asInstanceOf(automation.field("target").unwrap("target"), PointerField).refer(graph.findVertex(address).unwrap("target"))
        }
        automate(TOP, plugin.address.append(10))
        automate(NESTED, plugin.address.append(11).append(1))
        graph.endTransaction()
        return graph
    }

    it("keeps the missing plugin's data and the pointers into it", () => {
        const source = original()
        const saved = source.toArrayBuffer()
        const graph = load(withPlaceholder, saved)
        const box = graph.findBox(PLUGIN).unwrap("placeholder")
        expect(box).toBeInstanceOf(PlaceholderBox)
        expect(box.isPlaceholder()).toBe(true)
        expect(fieldBytes(graph)).toEqual(fieldBytes(source))
        expect(asInstanceOf(box.getField(1), PointerField).targetAddress.nonEmpty()).toBe(true)
        expect(graph.findVertex(box.address.append(10)).unwrap("top")).toBeInstanceOf(RawField)
        expect(graph.findVertex(box.address.append(11).append(1)).isEmpty()).toBe(true)
        expect(graph.unresolvablePointers()).toEqual([])
        expect(graph.clearUnresolvablePointers()).toBe(0)
        expect(fieldBytes(graph)).toEqual(fieldBytes(source))
    })

    it("counts only the known fields in the checksum, as the engine does", () => {
        const saved = original().toArrayBuffer()
        expect(load(withPlaceholder, saved).checksum()).toEqual(load(engineView, saved).checksum())
    })

    it("resolves every pointer again when the plugin returns", () => {
        const saved = original().toArrayBuffer()
        const resaved = load(withPlaceholder, saved).toArrayBuffer()
        const graph = load(withPlugin, resaved)
        expect(graph.findBox(PLUGIN).unwrap("plugin")).toBeInstanceOf(SchemaBox)
        expect(graph.unresolvablePointers()).toEqual([])
        expect(graph.findVertex(graph.findBox(PLUGIN).unwrap("plugin").address.append(11).append(1)).nonEmpty()).toBe(true)
        expect(graph.checksum()).toEqual(original().checksum())
    })

    it("keeps a box alive that only an unreadable pointer names, and lets go of any other", () => {
        const ResourceSchema: BoxSchema<Pointer> = {
            type: "box", pointerRules: {accepts: [Pointer.Device], mandatory: true}, class: {name: "ResourceBox", fields: {}}
        }
        const UserSchema: BoxSchema<Pointer> = {
            type: "box", class: {name: "UserBox", fields: {1: {type: "pointer", name: "resource", pointerType: Pointer.Device, mandatory: true}}}
        }
        const graph = new BoxGraph(Option.None)
        graph.beginTransaction()
        const [named, other] = [0, 1].map(() => SchemaBox.create(graph, UUID.generate(), ResourceSchema))
        const users = [named, other].map(resource => SchemaBox.create(graph, UUID.generate(), UserSchema, box =>
            asInstanceOf(asInstanceOf(box, SchemaBox).field("resource").unwrap("resource"), PointerField).refer(resource)))
        const missing = PlaceholderBox.create(graph, UUID.generate(), {
            schema: {type: "box", class: {name: "MissingBox", fields: {}}}, fieldRules: ParamRules
        }, box => box.setRaw(7, new Int8Array([1, ...named.address.uuid, 0, 0])))
        graph.endTransaction()
        expect([missing.refersUnseen(named.address.uuid), missing.refersUnseen(other.address.uuid)]).toEqual([true, false])
        graph.beginTransaction()
        users.forEach(user => user.delete())
        graph.endTransaction()
        expect([named.isAttached(), other.isAttached()]).toEqual([true, false])
    })
})
