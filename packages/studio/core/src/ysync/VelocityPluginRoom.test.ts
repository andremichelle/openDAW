// A Live Room with Velocity as a plugin: a peer on this build builds Velocity from the catalogue's schema, a peer on
// the previous build from its generated class. That class was generated from the same fields as schema.json without
// the parameter entries, which never reach the bytes; a box built from
// that schema is indistinguishable from the class (SchemaBoxParity.test.ts), so it stands in for the previous build
// here. Edits from either side reach the other, the rooms converge to the same checksum.
import {describe, expect, it} from "vitest"
import * as Y from "yjs"
import {asInstanceOf, Option, Procedure, UUID} from "@opendaw/lib-std"
import {Box, BoxGraph, BoxSchema, DeviceFields, Float32Field, Int32Field, PointerTypes, SchemaBox} from "@opendaw/lib-box"
import {BoxIO} from "@opendaw/studio-boxes"
import {PluginCatalogue, PluginDevices, ProjectSkeleton} from "@opendaw/studio-adapters"
import {YSync} from "./YSync"

const current = PluginCatalogue.byBoxType("VelocityDeviceBox").unwrap("velocity").schema ?? (() => {throw new Error("no schema")})()

// the schema without the parameter entries, values and descriptions, as forge-boxes held it when it generated the class
const PLUGIN_ONLY = ["parameter", "values", "description"]
const withoutParameters = (value: unknown): unknown => Array.isArray(value) ? value.map(withoutParameters)
    : value !== null && typeof value === "object"
        ? Object.fromEntries(Object.entries(value).filter(([key]) => !PLUGIN_ONLY.includes(key))
            .map(([key, entry]) => [key, withoutParameters(entry)]))
        : value
const previous: BoxSchema<PointerTypes> = JSON.parse(JSON.stringify(withoutParameters(current)))

const previousBuild = (name: keyof BoxIO.TypeMap, graph: BoxGraph, uuid: UUID.Bytes, constructor?: Procedure<Box>): Box =>
    String(name) === "VelocityDeviceBox" ? SchemaBox.create(graph, uuid, previous, constructor) : BoxIO.create(name, graph, uuid, constructor)

type Peer = { doc: Y.Doc, graph: BoxGraph }

const deliver = (from: Peer, to: Peer): void =>
    Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc)), from)

const edit = (peer: Peer, procedure: Procedure<BoxGraph>): void => {
    peer.graph.beginTransaction()
    procedure(peer.graph)
    peer.graph.endTransaction()
}

const field = (graph: BoxGraph, uuid: UUID.Bytes, name: string) =>
    asInstanceOf(graph.findBox(uuid).unwrap("velocity"), SchemaBox).field(name).unwrap(name)

const checksum = (graph: BoxGraph): string => Array.from(graph.checksum()).join(",")

describe("Velocity as a plugin in a Live Room", () => {
    it("converges with a peer on the previous build", async () => {
        PLUGIN_ONLY.forEach(key => expect(JSON.stringify(previous)).not.toContain(`"${key}"`))
        const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        const hostDoc = new Y.Doc()
        await YSync.populateRoom<BoxIO.TypeMap>({boxGraph, boxes: hostDoc.getMap("boxes")})
        const host: Peer = {doc: hostDoc, graph: boxGraph}
        const guestDoc = new Y.Doc()
        Y.applyUpdate(guestDoc, Y.encodeStateAsUpdate(hostDoc))
        const guestGraph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(previousBuild))
        await YSync.joinRoom<BoxIO.TypeMap>({boxGraph: guestGraph, boxes: guestDoc.getMap("boxes")})
        const guest: Peer = {doc: guestDoc, graph: guestGraph}
        const velocity = UUID.generate()
        edit(host, graph => PluginDevices.createEffect(graph, "VelocityDeviceBox", velocity, box => {
            box.host.refer(primaryAudioUnitBox.midiEffects)
            box.index.setValue(0)
            DeviceFields.typed(box, "magnetStrength", Float32Field).setValue(0.75)
            DeviceFields.typed(box, "randomSeed", Int32Field).setValue(99999)
        }))
        deliver(host, guest)
        expect(guest.graph.findBox(velocity).nonEmpty()).toBe(true)
        expect(asInstanceOf(field(guest.graph, velocity, "magnetStrength"), Float32Field).getValue()).toBe(0.75)
        expect(asInstanceOf(field(guest.graph, velocity, "randomSeed"), Int32Field).getValue()).toBe(99999)
        edit(guest, graph => {
            asInstanceOf(field(graph, velocity, "mix"), Float32Field).setValue(0.5)
            asInstanceOf(field(graph, velocity, "offset"), Float32Field).setValue(-0.25)
        })
        deliver(guest, host)
        expect(asInstanceOf(field(host.graph, velocity, "mix"), Float32Field).getValue()).toBe(0.5)
        expect(asInstanceOf(field(host.graph, velocity, "offset"), Float32Field).getValue()).toBe(-0.25)
        expect(checksum(host.graph)).toBe(checksum(guest.graph))
    })
})
