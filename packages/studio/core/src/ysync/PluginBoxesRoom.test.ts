// @vitest-environment node
// Two people edit a plugin with boxes of its own at once: the rooms converge and one whole preset survives
import {describe, expect, it} from "vitest"
import * as Y from "yjs"
import {asInstanceOf, Option, Procedure, UUID} from "@opendaw/lib-std"
import {BoxGraph, PointerField, SchemaBox, SchemaRegistry} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {AudioUnitBox, BoxIO, CaptureMidiBox} from "@opendaw/studio-boxes"
import {PluginBoxes, PluginDevices, PluginPreset, PluginPresets, ProjectSkeleton} from "@opendaw/studio-adapters"
import {YSync} from "./YSync"

type Peer = { doc: Y.Doc, graph: BoxGraph }

const [DEVICE, PATCH, MODULE, CABLE] = ["DeviceBox", "PatchBox", "ModuleBox", "CableBox"].map(name => `acme.patches:${name}`)
const hub = (name: string, mandatory: boolean = false) =>
    ({type: "field", name, pointerRules: {accepts: [Pointers.ModuleCollection], mandatory}}) as const
const member = (name: string, pointerType: Pointers = Pointers.ModuleCollection) => ({type: "pointer", name, pointerType, mandatory: true}) as const
const index = {type: "int32", name: "index", constraints: "index", unit: ""} as const
SchemaRegistry.register({
    type: "box", tags: {type: "device", "device-type": "instrument"},
    class: {name: DEVICE, fields: {
        1: {type: "pointer", name: "host", pointerType: Pointers.InstrumentHost, mandatory: true},
        2: {type: "string", name: "label"}, 3: {type: "string", name: "icon"},
        4: {type: "boolean", name: "enabled", value: true}, 5: {type: "boolean", name: "minimized", value: false},
        10: hub("modules"), 11: hub("cables"), 12: hub("patches"),
        13: {type: "pointer", name: "patch", pointerType: Pointers.ModuleCollection, mandatory: false}
    }}
})
// the device points at the patch it plays, a live room drops the one it does not
SchemaRegistry.register({type: "box", class: {name: PATCH, fields: {1: member("device"), 2: index, 3: hub("members"), 4: hub("owner", true)}}})
SchemaRegistry.register({type: "box", class: {name: MODULE, fields: {
    1: member("device"), 2: index, 3: member("patch"), 4: {type: "float32", name: "level", value: 0.5, constraints: "unipolar", unit: ""},
    10: {type: "field", name: "slot", pointerRules: {accepts: [Pointers.VoltageConnection], mandatory: false}}
}}})
SchemaRegistry.register({type: "box", class: {name: CABLE, fields: {
    1: member("device"), 2: index, 3: member("patch"), 4: member("source", Pointers.VoltageConnection), 5: member("target", Pointers.VoltageConnection)
}}})

const preset = (name: string, level: number, count: number): PluginPreset => {
    const [device, patch] = [UUID.toString(UUID.generate()), UUID.toString(UUID.generate())]
    const modules = Array.from({length: count}, () => UUID.toString(UUID.generate()))
    return {name, values: {}, pointers: {patch: `${patch}/4`}, boxes: {
        [patch]: {name: PATCH, fields: {1: `${device}/12`, 2: 0}},
        ...Object.fromEntries(modules.map((uuid, index) => [uuid, {name: MODULE, fields: {1: `${device}/10`, 2: index, 3: `${patch}/3`, 4: level}}])),
        ...Object.fromEntries(modules.slice(1).map((uuid, index) => [UUID.toString(UUID.generate()), {name: CABLE, fields: {
            1: `${device}/11`, 2: index, 3: `${patch}/3`, 4: `${modules[index]}/10`, 5: `${uuid}/10`
        }}]))
    }}
}
const file = {presets: [preset("Three", 0.25, 3), preset("Five", 0.75, 5)]}
const [three, five] = file.presets

const deliver = (from: Peer, to: Peer): void => Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc)), from)
const edit = (peer: Peer, procedure: Procedure<BoxGraph>): void => {
    peer.graph.beginTransaction()
    procedure(peer.graph)
    peer.graph.endTransaction()
}
const room = async () => {
    const {boxGraph, mandatoryBoxes: {rootBox, primaryAudioBusBox}} = ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    boxGraph.beginTransaction()
    const unit = AudioUnitBox.create(boxGraph, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    unit.capture.refer(CaptureMidiBox.create(boxGraph, UUID.generate()))
    const created = PluginDevices.createInstrument(boxGraph, DEVICE, UUID.generate(), box => box.host.refer(unit.input))
    PluginPresets.apply(created, file, three)
    boxGraph.endTransaction()
    const hostDoc = new Y.Doc()
    await YSync.populateRoom<BoxIO.TypeMap>({boxGraph, boxes: hostDoc.getMap("boxes")})
    const guestDoc = new Y.Doc()
    Y.applyUpdate(guestDoc, Y.encodeStateAsUpdate(hostDoc))
    const guestGraph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
    await YSync.joinRoom<BoxIO.TypeMap>({boxGraph: guestGraph, boxes: guestDoc.getMap("boxes")})
    const [host, guest]: ReadonlyArray<Peer> = [{doc: hostDoc, graph: boxGraph}, {doc: guestDoc, graph: guestGraph}]
    const device = ({graph}: Peer) => asInstanceOf(graph.findBox(created.address.uuid).unwrap("device"), SchemaBox)
    const list = (peer: Peer, field: string) => PluginBoxes.collect(PluginBoxes.fieldAt(device(peer), field))
    const point = (box: SchemaBox, path: string, target: SchemaBox, field: string) =>
        asInstanceOf(PluginBoxes.fieldAt(box, path), PointerField).refer(PluginBoxes.fieldAt(target, field))
    const add = (peer: Peer, name: string, field: string): SchemaBox => {
        const box = PluginBoxes.append(peer.graph, [PATCH, MODULE, CABLE], name, PluginBoxes.fieldAt(device(peer), field))
        point(box, "patch", list(peer, "patches")[0], "members")
        return box
    }
    const now = (peer: Peer) => PluginPresets.current(device(peer), file, undefined)
        .mapOr(({preset: {name}, changed}) => changed ? `${name} *` : name, "none")
    const sync = () => {
        for (let turn = 0; turn < 3; turn++) {
            deliver(host, guest)
            deliver(guest, host)
        }
        expect(Array.from(host.graph.checksum())).toEqual(Array.from(guest.graph.checksum()))
        ;[host, guest].forEach(({graph}) => graph.boxes().forEach(box => box.outgoingEdges().forEach(([pointer, address]) =>
            expect(graph.findVertex(address).nonEmpty(), pointer.toString()).toBe(true))))
    }
    return {host, guest, device, list, point, add, now, sync}
}

// every edit travels alone, in the order it was made, but at any time
const shuffled = async (count: number, edits: number) => {
    const {host, guest, device, list, now} = await room()
    const peers = [host, guest]
    while (peers.length < count) {
        const doc = new Y.Doc()
        Y.applyUpdate(doc, Y.encodeStateAsUpdate(host.doc))
        const graph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        await YSync.joinRoom<BoxIO.TypeMap>({boxGraph: graph, boxes: doc.getMap("boxes")})
        peers.push({doc, graph})
    }
    const links = peers.flatMap(from => peers.filter(to => to !== from).map(to => ({to, from, queue: new Array<Uint8Array>()})))
    peers.forEach(peer => peer.doc.on("update", (update: Uint8Array, origin: unknown) => {
        if (origin !== "network") {links.filter(({from}) => from === peer).forEach(({queue}) => queue.push(update))}
    }))
    const pick = <T>(list: ReadonlyArray<T>): T => list[Math.floor(Math.random() * list.length)]
    const open = peers.flatMap(peer => Array.from({length: edits}, () => peer))
    while (true) {
        const waiting = links.filter(({queue}) => queue.length > 0)
        if (open.length === 0 && waiting.length === 0) {break}
        if (open.length > 0 && (waiting.length === 0 || Math.random() < 0.4)) {
            const peer = open.splice(Math.floor(Math.random() * open.length), 1)[0]
            edit(peer, () => PluginPresets.apply(device(peer), file, pick(file.presets)))
        } else {
            const {to, queue} = pick(waiting)
            queue.splice(0, 1).forEach(update => Y.applyUpdate(to.doc, update, "network"))
        }
    }
    peers.forEach(({graph}) => expect(Array.from(graph.checksum())).toEqual(Array.from(host.graph.checksum())))
    return {patches: list(host, "patches").length, now: now(host)}
}

describe("A plugin with boxes of its own in a Live Room", () => {
    it("shows a preset one of them loads to the other", async () => {
        const {host, guest, device, now, sync} = await room()
        expect(now(guest)).toBe("Three")
        edit(host, () => PluginPresets.apply(device(host), file, five))
        sync()
        expect(now(guest)).toBe("Five")
    })
    it("drops a cable to a module the other one deletes at the same time", async () => {
        const {host, guest, list, point, add, sync} = await room()
        edit(host, () => PluginBoxes.remove(list(host, "modules")[2]))
        edit(guest, () => {
            const [first, , third] = list(guest, "modules")
            const cable = add(guest, CABLE, "cables")
            point(cable, "source", first, "slot")
            point(cable, "target", third, "slot")
        })
        sync()
        expect([list(guest, "modules").length, list(guest, "cables").length]).toEqual([2, 1])
    })
    it("drops what one adds to a patch the other one replaces at the same time", async () => {
        const {host, guest, device, add, now, sync} = await room()
        edit(host, () => PluginPresets.apply(device(host), file, five))
        edit(guest, () => add(guest, MODULE, "modules"))
        sync()
        expect(now(guest)).toBe("Five")
    })
    // which one survives depends on random ids
    it.each(Array.from({length: 12}, (_, index) => index))("keeps one whole preset of two loaded at the same time, %i", async () => {
        const {host, guest, device, list, now, sync} = await room()
        edit(host, () => PluginPresets.apply(device(host), file, three))
        edit(guest, () => PluginPresets.apply(device(guest), file, five))
        sync()
        expect(["Three", "Five"]).toContain(now(host))
        expect([now(guest), list(host, "patches").length]).toEqual([now(host), 1])
    })
    it.each([[2, 1], [2, 4], [3, 1], [3, 3]])("keeps one whole preset when %i people load %i each, whatever arrives first", async (count, edits) => {
        for (let turn = 0; turn < 25; turn++) {
            const {patches, now} = await shuffled(count, edits)
            expect(patches).toBe(1)
            expect(["Three", "Five"]).toContain(now)
        }
    })
})
