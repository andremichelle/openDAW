// A Live Room with Fold as a plugin (plans/opendaw-plugins.md, step 7): a peer on this build builds Fold from the
// catalogue's schema, a peer on the previous build from its generated class. That class was generated from the same
// fields as schema.json without the parameter entries, which never reach the bytes; a box built from that schema is
// indistinguishable from the class (SchemaBoxParity.test.ts), so it stands in for the previous build here. Edits from
// either side reach the other, the rooms converge to the same checksum.
import {describe, expect, it} from "vitest"
import * as Y from "yjs"
import {asInstanceOf, Option, Procedure, UUID} from "@opendaw/lib-std"
import {Box, BoxGraph, BoxSchema, DeviceFields, Float32Field, Int32Field, PointerTypes, SchemaBox} from "@opendaw/lib-box"
import {BoxIO} from "@opendaw/studio-boxes"
import {PluginCatalogue, PluginDevices, ProjectSkeleton} from "@opendaw/studio-adapters"
import {YSync} from "./YSync"

const current = PluginCatalogue.byBoxType("FoldDeviceBox").unwrap("fold").schema ?? (() => {throw new Error("no schema")})()

// the schema without the parameter entries, as forge-boxes held it when it generated the class
const withoutParameters = (value: unknown): unknown => Array.isArray(value) ? value.map(withoutParameters)
    : value !== null && typeof value === "object"
        ? Object.fromEntries(Object.entries(value).filter(([key]) => key !== "parameter")
            .map(([key, entry]) => [key, withoutParameters(entry)]))
        : value
const previous: BoxSchema<PointerTypes> = JSON.parse(JSON.stringify(withoutParameters(current)))

const previousBuild = (name: keyof BoxIO.TypeMap, graph: BoxGraph, uuid: UUID.Bytes, constructor?: Procedure<Box>): Box =>
    String(name) === "FoldDeviceBox" ? SchemaBox.create(graph, uuid, previous, constructor) : BoxIO.create(name, graph, uuid, constructor)

type Peer = { doc: Y.Doc, graph: BoxGraph }

const deliver = (from: Peer, to: Peer): void =>
    Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc)), from)

const edit = (peer: Peer, procedure: Procedure<BoxGraph>): void => {
    peer.graph.beginTransaction()
    procedure(peer.graph)
    peer.graph.endTransaction()
}

const field = (graph: BoxGraph, uuid: UUID.Bytes, name: string) =>
    asInstanceOf(graph.findBox(uuid).unwrap("fold"), SchemaBox).field(name).unwrap(name)

const checksum = (graph: BoxGraph): string => Array.from(graph.checksum()).join(",")

describe("Fold as a plugin in a Live Room", () => {
    it("converges with a peer on the previous build", async () => {
        expect(JSON.stringify(previous)).not.toContain("parameter")
        const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        const hostDoc = new Y.Doc()
        await YSync.populateRoom<BoxIO.TypeMap>({boxGraph, boxes: hostDoc.getMap("boxes")})
        const host: Peer = {doc: hostDoc, graph: boxGraph}
        const guestDoc = new Y.Doc()
        Y.applyUpdate(guestDoc, Y.encodeStateAsUpdate(hostDoc))
        const guestGraph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(previousBuild))
        await YSync.joinRoom<BoxIO.TypeMap>({boxGraph: guestGraph, boxes: guestDoc.getMap("boxes")})
        const guest: Peer = {doc: guestDoc, graph: guestGraph}
        const fold = UUID.generate()
        edit(host, graph => PluginDevices.createEffect(graph, "FoldDeviceBox", fold, box => {
            box.host.refer(primaryAudioUnitBox.audioEffects)
            box.index.setValue(0)
            DeviceFields.typed(box, "drive", Float32Field).setValue(18.0)
        }))
        deliver(host, guest)
        expect(guest.graph.findBox(fold).nonEmpty()).toBe(true)
        expect(asInstanceOf(field(guest.graph, fold, "drive"), Float32Field).getValue()).toBe(18.0)
        edit(guest, graph => {
            asInstanceOf(field(graph, fold, "volume"), Float32Field).setValue(-9.0)
            asInstanceOf(field(graph, fold, "overSampling"), Int32Field).setValue(2)
        })
        deliver(guest, host)
        expect(asInstanceOf(field(host.graph, fold, "volume"), Float32Field).getValue()).toBe(-9.0)
        expect(asInstanceOf(field(host.graph, fold, "overSampling"), Int32Field).getValue()).toBe(2)
        expect(checksum(host.graph)).toBe(checksum(guest.graph))
    })
})
