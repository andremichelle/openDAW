// A Live Room with Euclid as a plugin: a peer on this build builds Euclid's device and lanes from the catalogue's
// schemas, a peer on the previous build from its generated classes. That class was generated from the same fields as schema.json without
// the parameter entries and the string field's values and description, which never reach the bytes; a box built from
// that schema is indistinguishable from the class (SchemaBoxParity.test.ts), so it stands in for the previous build
// here. Edits from either side reach the other, the rooms converge to the same checksum.
import {describe, expect, it} from "vitest"
import * as Y from "yjs"
import {asInstanceOf, Option, Procedure, UUID} from "@opendaw/lib-std"
import {BooleanField, Box, BoxGraph, BoxSchema, DeviceFields, Int32Field, PointerField, PointerTypes, SchemaBox, SchemaRegistry} from "@opendaw/lib-box"
import {BoxIO} from "@opendaw/studio-boxes"
import {PluginCatalogue, PluginDevices, ProjectSkeleton} from "@opendaw/studio-adapters"
import {YSync} from "./YSync"

const euclid = PluginCatalogue.byBoxType("EuclidDeviceBox").unwrap("euclid")
const currentDevice = euclid.schema ?? (() => {throw new Error("no schema")})()
const currentLane = euclid.boxes?.[0] ?? (() => {throw new Error("no lane schema")})()

// the schema without the parameter entries, values and descriptions, as forge-boxes held it when it generated the class
const PLUGIN_ONLY = ["parameter", "values", "description"]
const withoutParameters = (value: unknown): unknown => Array.isArray(value) ? value.map(withoutParameters)
    : value !== null && typeof value === "object"
        ? Object.fromEntries(Object.entries(value).filter(([key]) => !PLUGIN_ONLY.includes(key))
            .map(([key, entry]) => [key, withoutParameters(entry)]))
        : value
const previousDevice: BoxSchema<PointerTypes> = JSON.parse(JSON.stringify(withoutParameters(currentDevice)))
const previousLane: BoxSchema<PointerTypes> = JSON.parse(JSON.stringify(withoutParameters(currentLane)))

const previousBuild = (name: keyof BoxIO.TypeMap, graph: BoxGraph, uuid: UUID.Bytes, constructor?: Procedure<Box>): Box =>
    String(name) === "EuclidDeviceBox" ? SchemaBox.create(graph, uuid, previousDevice, constructor)
        : String(name) === "EuclidLaneBox" ? SchemaBox.create(graph, uuid, previousLane, constructor)
            : BoxIO.create(name, graph, uuid, constructor)

type Peer = { doc: Y.Doc, graph: BoxGraph }

const deliver = (from: Peer, to: Peer): void =>
    Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc)), from)

const edit = (peer: Peer, procedure: Procedure<BoxGraph>): void => {
    peer.graph.beginTransaction()
    procedure(peer.graph)
    peer.graph.endTransaction()
}

const field = (graph: BoxGraph, uuid: UUID.Bytes, name: string) =>
    asInstanceOf(graph.findBox(uuid).unwrap("box"), SchemaBox).field(name).unwrap(name)

const checksum = (graph: BoxGraph): string => Array.from(graph.checksum()).join(",")

describe("Euclid as a plugin in a Live Room", () => {
    it("converges with a peer on the previous build, lanes included", async () => {
        PLUGIN_ONLY.forEach(key => expect(JSON.stringify([previousDevice, previousLane])).not.toContain(`"${key}"`))
        const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        const hostDoc = new Y.Doc()
        await YSync.populateRoom<BoxIO.TypeMap>({boxGraph, boxes: hostDoc.getMap("boxes")})
        const host: Peer = {doc: hostDoc, graph: boxGraph}
        const guestDoc = new Y.Doc()
        Y.applyUpdate(guestDoc, Y.encodeStateAsUpdate(hostDoc))
        const guestGraph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(previousBuild))
        await YSync.joinRoom<BoxIO.TypeMap>({boxGraph: guestGraph, boxes: guestDoc.getMap("boxes")})
        const guest: Peer = {doc: guestDoc, graph: guestGraph}
        const device = UUID.generate()
        const lane = UUID.generate()
        edit(host, graph => {
            const box = PluginDevices.createEffect(graph, "EuclidDeviceBox", device, box => {
                box.host.refer(primaryAudioUnitBox.midiEffects)
                box.index.setValue(0)
                DeviceFields.typed(box, "pattern", Int32Field).setValue(2)
            })
            SchemaRegistry.create(graph, "EuclidLaneBox", lane, created => {
                const each = asInstanceOf(created, SchemaBox)
                DeviceFields.typed(each, "device", PointerField).refer(box.field("lanes").unwrap("lanes"))
                DeviceFields.typed(each, "note", Int32Field).setValue(38)
            })
        })
        deliver(host, guest)
        expect(asInstanceOf(field(guest.graph, device, "pattern"), Int32Field).getValue()).toBe(2)
        expect(asInstanceOf(field(guest.graph, lane, "note"), Int32Field).getValue()).toBe(38)
        edit(guest, graph => {
            asInstanceOf(field(graph, lane, "pulsesC"), Int32Field).setValue(7)
            asInstanceOf(field(graph, lane, "muteC"), BooleanField).setValue(true)
            asInstanceOf(field(graph, device, "length"), Int32Field).setValue(64)
        })
        deliver(guest, host)
        expect(asInstanceOf(field(host.graph, lane, "pulsesC"), Int32Field).getValue()).toBe(7)
        expect(asInstanceOf(field(host.graph, lane, "muteC"), BooleanField).getValue()).toBe(true)
        expect(asInstanceOf(field(host.graph, device, "length"), Int32Field).getValue()).toBe(64)
        expect(checksum(host.graph)).toBe(checksum(guest.graph))
    })
})
