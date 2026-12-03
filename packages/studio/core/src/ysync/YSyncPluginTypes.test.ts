// A Live Room peer meets a box type it cannot build yet, a plugin it has not loaded (plans/opendaw-plugins.md, step 4):
// the mirror holds that batch and every later one, resolves the type once, then applies them in order. Local edits
// go on meanwhile and the room converges. A joiner resolves the document's types before it builds the graph.
import {describe, expect, it} from "vitest"
import * as Y from "yjs"
import {asInstanceOf, Option, panic, Procedure, UUID} from "@opendaw/lib-std"
import {Box, BoxGraph, BoxSchema, Float32Field, Int32Field, PlaceholderBox, PointerTypes, SchemaBox} from "@opendaw/lib-box"
import {BoxTypes, YSync} from "./YSync"

const schemaOf = (name: string): BoxSchema<PointerTypes> => ({
    type: "box", class: {name, fields: {1: {type: "int32", name: "count", constraints: "any", unit: ""}}}
})

type Peer = { doc: Y.Doc, boxes: Y.Map<unknown>, graph: BoxGraph, sync: YSync<any>, known: Set<string> }

const factoryOf = (known: ReadonlySet<string>) =>
    (name: PropertyKey, graph: BoxGraph, uuid: UUID.Bytes, constructor?: Procedure<Box>): Box =>
        known.has(String(name)) ? SchemaBox.create(graph, uuid, schemaOf(String(name)), constructor)
            : panic(`Unknown box class '${String(name)}'`)

// resolves by making the types known after a tick, as a plugin download would, and records what it was asked
const typesOf = (known: Set<string>, asked: Array<ReadonlyArray<string>>, loads: ReadonlySet<string>): BoxTypes => ({
    unknown: name => !known.has(name),
    resolve: async names => {
        asked.push(names)
        await new Promise(resolve => setTimeout(resolve, 5))
        names.filter(name => loads.has(name)).forEach(name => known.add(name))
    }
})

const makePeer = async (known: Set<string>, types?: BoxTypes): Promise<Peer> => {
    const doc = new Y.Doc()
    const boxes = doc.getMap("boxes")
    const graph = new BoxGraph<any>(Option.wrap(factoryOf(known)))
    const sync = await YSync.populateRoom<any>({boxGraph: graph, boxes, types})
    return {doc, boxes, graph, sync, known}
}

const deliver = (from: Peer, to: Peer): void =>
    Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc)), from)

const edit = (peer: Peer, procedure: Procedure<BoxGraph>): void => {
    peer.graph.beginTransaction()
    procedure(peer.graph)
    peer.graph.endTransaction()
}

const count = (peer: Peer, uuid: UUID.Bytes): number =>
    asInstanceOf(asInstanceOf(peer.graph.findBox(uuid).unwrap("box"), SchemaBox).field("count").unwrap("count"), Int32Field).getValue()

const settle = (): Promise<void> => new Promise(resolve => setTimeout(resolve, 30))

const checksum = (graph: BoxGraph): string => Array.from(graph.checksum()).join(",")

describe("YSync and box types a peer cannot build yet", () => {
    it("holds the batches until the type resolves, then applies them in order", async () => {
        const asked: Array<ReadonlyArray<string>> = []
        const A = await makePeer(new Set(["LocalBox", "PluginBox"]))
        const bKnown = new Set(["LocalBox"])
        const B = await makePeer(bKnown, typesOf(bKnown, asked, new Set(["PluginBox"])))
        const plugin = UUID.generate(), local = UUID.generate()
        edit(A, graph => SchemaBox.create(graph, plugin, schemaOf("PluginBox"),
            box => asInstanceOf(box.field("count").unwrap("count"), Int32Field).setValue(1)))
        deliver(A, B)
        expect(B.graph.findBox(plugin).isEmpty()).toBe(true)
        edit(A, () => asInstanceOf(asInstanceOf(A.graph.findBox(plugin).unwrap("plugin"), SchemaBox)
            .field("count").unwrap("count"), Int32Field).setValue(2))
        deliver(A, B)
        edit(B, graph => SchemaBox.create(graph, local, schemaOf("LocalBox")))
        expect(B.graph.findBox(plugin).isEmpty()).toBe(true)
        await settle()
        expect(asked).toEqual([["PluginBox"]])
        expect(count(B, plugin)).toBe(2)
        expect(B.graph.findBox(local).nonEmpty()).toBe(true)
        deliver(B, A)
        deliver(A, B)
        expect(A.graph.findBox(local).nonEmpty()).toBe(true)
        expect(checksum(A.graph)).toBe(checksum(B.graph))
    })

    it("lets a joiner resolve the document's types before it builds the graph", async () => {
        const A = await makePeer(new Set(["PluginBox"]))
        const plugin = UUID.generate()
        edit(A, graph => SchemaBox.create(graph, plugin, schemaOf("PluginBox")))
        const asked: Array<ReadonlyArray<string>> = []
        const known = new Set<string>()
        const doc = new Y.Doc()
        Y.applyUpdate(doc, Y.encodeStateAsUpdate(A.doc))
        const graph = new BoxGraph<any>(Option.wrap(factoryOf(known)))
        await YSync.joinRoom<any>({boxGraph: graph, boxes: doc.getMap("boxes"), types: typesOf(known, asked, new Set(["PluginBox"]))})
        expect(asked).toEqual([["PluginBox"]])
        expect(graph.findBox(plugin).nonEmpty()).toBe(true)
        expect(checksum(graph)).toBe(checksum(A.graph))
    })

    it("does not stop the mirror when a type never resolves", async () => {
        const asked: Array<ReadonlyArray<string>> = []
        const A = await makePeer(new Set(["LocalBox", "PluginBox"]))
        const bKnown = new Set(["LocalBox"])
        const B = await makePeer(bKnown, typesOf(bKnown, asked, new Set()))
        edit(A, graph => SchemaBox.create(graph, UUID.generate(), schemaOf("PluginBox")))
        deliver(A, B)
        await settle()
        const later = UUID.generate()
        edit(A, graph => SchemaBox.create(graph, later, schemaOf("LocalBox")))
        deliver(A, B)
        await settle()
        expect(asked).toEqual([["PluginBox"]])
        expect(B.graph.findBox(later).nonEmpty()).toBe(true)
    })

    // a device: index (known to a placeholder) and gain (only the plugin can read it)
    const DeviceSchema: BoxSchema<PointerTypes> = {
        type: "box", class: {
            name: "GainBox", fields: {
                1: {type: "int32", name: "index", constraints: "any", unit: ""},
                10: {type: "float32", name: "gain", constraints: "any", unit: "dB"}
            }
        }
    }
    const KnownSchema: BoxSchema<PointerTypes> = {
        type: "box", class: {name: "GainBox", fields: {1: DeviceSchema.class.fields[1]}}
    }
    const deviceFactory = (plugin: boolean) =>
        (name: PropertyKey, graph: BoxGraph, uuid: UUID.Bytes, constructor?: Procedure<Box>): Box =>
            String(name) !== "GainBox" ? panic(`Unknown box class '${String(name)}'`)
                : plugin ? SchemaBox.create(graph, uuid, DeviceSchema, constructor)
                    : PlaceholderBox.create(graph, uuid, {schema: KnownSchema, fieldRules: {accepts: [], mandatory: false}}, constructor)
    const gainOf = (graph: BoxGraph, uuid: UUID.Bytes): number =>
        asInstanceOf(asInstanceOf(graph.findBox(uuid).unwrap("gain box"), SchemaBox).field("gain").unwrap("gain"), Float32Field).getValue()

    it("carries a placeholder's fields through the room to a peer with the plugin", async () => {
        const device = UUID.generate()
        const original = new BoxGraph<any>(Option.wrap(deviceFactory(true)))
        original.beginTransaction()
        SchemaBox.create(original, device, DeviceSchema,
            box => asInstanceOf(box.field("gain").unwrap("gain"), Float32Field).setValue(-6.0))
        original.endTransaction()
        const missing = new BoxGraph<any>(Option.wrap(deviceFactory(false)))
        missing.fromArrayBuffer(original.toArrayBuffer(), false)
        expect(missing.findBox(device).unwrap("placeholder")).toBeInstanceOf(PlaceholderBox)
        const doc = new Y.Doc()
        const P = {doc, boxes: doc.getMap("boxes"), graph: missing, known: new Set<string>(),
            sync: await YSync.populateRoom<any>({boxGraph: missing, boxes: doc.getMap("boxes")})}
        const joinDoc = new Y.Doc()
        Y.applyUpdate(joinDoc, Y.encodeStateAsUpdate(doc))
        const joined = new BoxGraph<any>(Option.wrap(deviceFactory(true)))
        const Q = {doc: joinDoc, boxes: joinDoc.getMap("boxes"), graph: joined, known: new Set<string>(),
            sync: await YSync.joinRoom<any>({boxGraph: joined, boxes: joinDoc.getMap("boxes")})}
        expect(gainOf(joined, device)).toBe(-6.0)
        edit(Q, () => asInstanceOf(asInstanceOf(joined.findBox(device).unwrap("q"), SchemaBox)
            .field("gain").unwrap("gain"), Float32Field).setValue(-12.0))
        deliver(Q, P)
        expect(missing.findBox(device).unwrap("still a placeholder")).toBeInstanceOf(PlaceholderBox)
        edit(P, () => asInstanceOf(asInstanceOf(missing.findBox(device).unwrap("p"), PlaceholderBox)
            .field("index").unwrap("index"), Int32Field).setValue(3))
        deliver(P, Q)
        expect(asInstanceOf(asInstanceOf(joined.findBox(device).unwrap("q"), SchemaBox)
            .field("index").unwrap("index"), Int32Field).getValue()).toBe(3)
        expect(gainOf(joined, device)).toBe(-12.0)
    })
})
