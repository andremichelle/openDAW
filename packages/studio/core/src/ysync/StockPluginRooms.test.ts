// Every stock effect moved to a plugin in a Live Room: a peer on this build builds the device from the catalogue's
// schema, a peer on the previous build from its generated class. That class was generated from the same fields without
// the parameter entries, values and descriptions, which never reach the bytes, so a box built from that schema stands in
// for it (SchemaBoxParity.test.ts). Every parameter edited on either side reaches the other, the rooms converge.
import {describe, expect, it} from "vitest"
import * as Y from "yjs"
import {isDefined, isNotNull, Option, Procedure, UUID} from "@opendaw/lib-std"
import {Box, BoxGraph, BoxSchema, EffectDeviceSchemaBox, PointerTypes, SchemaBox} from "@opendaw/lib-box"
import {BoxIO} from "@opendaw/studio-boxes"
import {PluginCatalogue, PluginDevices, ProjectSkeleton, SchemaParameters} from "@opendaw/studio-adapters"
import {YSync} from "./YSync"

const PLUGIN_ONLY = ["parameter", "values", "description"]
const withoutParameters = (value: unknown): unknown => Array.isArray(value) ? value.map(withoutParameters)
    : typeof value === "object" && isNotNull(value)
        ? Object.fromEntries(Object.entries(value).filter(([key]) => !PLUGIN_ONLY.includes(key))
            .map(([key, entry]) => [key, withoutParameters(entry)]))
        : value

const effects = PluginCatalogue.stock.filter(({schema, kind, boxes}) =>
    isDefined(schema) && (kind === "audio-effect" || kind === "midi-effect") && (boxes ?? []).length === 0)

type Peer = { doc: Y.Doc, graph: BoxGraph }
const deliver = (from: Peer, to: Peer): void =>
    Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc)), from)
const edit = (peer: Peer, procedure: Procedure<BoxGraph>): void => {
    peer.graph.beginTransaction()
    procedure(peer.graph)
    peer.graph.endTransaction()
}
const checksum = (graph: BoxGraph): string => Array.from(graph.checksum()).join(",")

// sets every parameter the peer sees to the value at `unit` of its range (booleans to `unit` > 0.5)
const setAll = (graph: BoxGraph, uuid: UUID.Bytes, unit: number): void => {
    const box = graph.findBox(uuid).unwrap("device")
    if (!(box instanceof SchemaBox)) {return}
    SchemaParameters.describe(box).forEach(description => description.type === "number"
        ? description.field.setValue(description.valueMapping.y(unit))
        : description.field.setValue(unit > 0.5))
}
const bytesOf = (graph: BoxGraph, uuid: UUID.Bytes): ReadonlyArray<number> =>
    Array.from(new Int8Array(graph.findBox(uuid).unwrap("device").toArrayBuffer()))

describe("stock effects as plugins in a Live Room", () => {
    it("has effects to check", () => expect(effects.length).toBeGreaterThan(0))

    it.each(effects.map(({boxType}) => boxType))("%s converges with a peer on the previous build", async boxType => {
        const current = PluginCatalogue.byBoxType(boxType).unwrap(boxType)
        const previous: BoxSchema<PointerTypes> = JSON.parse(JSON.stringify(withoutParameters(current.schema)))
        const previousBuild = (name: keyof BoxIO.TypeMap, graph: BoxGraph, uuid: UUID.Bytes, constructor?: Procedure<Box>): Box =>
            String(name) === boxType ? EffectDeviceSchemaBox.create(graph, uuid, previous, constructor) : BoxIO.create(name, graph, uuid, constructor)
        const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        const hostDoc = new Y.Doc()
        await YSync.populateRoom<BoxIO.TypeMap>({boxGraph, boxes: hostDoc.getMap("boxes")})
        const host: Peer = {doc: hostDoc, graph: boxGraph}
        const guestDoc = new Y.Doc()
        Y.applyUpdate(guestDoc, Y.encodeStateAsUpdate(hostDoc))
        const guestGraph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(previousBuild))
        await YSync.joinRoom<BoxIO.TypeMap>({boxGraph: guestGraph, boxes: guestDoc.getMap("boxes")})
        const guest: Peer = {doc: guestDoc, graph: guestGraph}
        const uuid = UUID.generate()
        edit(host, graph => PluginDevices.createEffect(graph, boxType, uuid, box => {
            box.host.refer(current.kind === "midi-effect" ? primaryAudioUnitBox.midiEffects : primaryAudioUnitBox.audioEffects)
            box.index.setValue(0)
        }))
        const created = bytesOf(host.graph, uuid)
        // a plugin without parameters (Zeitgeist plays a groove) converges once created
        const device = host.graph.findBox(uuid).unwrap("device")
        if (device instanceof SchemaBox && SchemaParameters.describe(device).length === 0) {
            deliver(host, guest)
            expect(bytesOf(guest.graph, uuid)).toEqual(created)
            return
        }
        edit(host, graph => setAll(graph, uuid, 0.37))
        expect(bytesOf(host.graph, uuid)).not.toEqual(created)
        deliver(host, guest)
        expect(bytesOf(guest.graph, uuid)).toEqual(bytesOf(host.graph, uuid))
        const before = bytesOf(guest.graph, uuid)
        edit(guest, graph => setAll(graph, uuid, 0.81))
        expect(bytesOf(guest.graph, uuid)).not.toEqual(before)
        deliver(guest, host)
        expect(bytesOf(host.graph, uuid)).toEqual(bytesOf(guest.graph, uuid))
        expect(checksum(host.graph)).toBe(checksum(guest.graph))
    })
})
