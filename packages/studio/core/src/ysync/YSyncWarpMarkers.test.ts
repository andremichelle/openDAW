import {afterEach, beforeEach, describe, expect, it, vi} from "vitest"
import * as Y from "yjs"
import {asDefined, asInstanceOf, Option, panic, Terminable, UUID} from "@opendaw/lib-std"
import {BoxGraph} from "@opendaw/lib-box"
import {AudioSignalsmithBox, BoxIO, WarpMarkerBox} from "@opendaw/studio-boxes"
import {WarpMarkerGuard} from "../project/audio/WarpMarkerGuard"
import {deterministicReconcile} from "./Reconcile"
import {YSync} from "./YSync"

// #642: the guard rejects two warp markers on one position. Two peers that move different markers onto the
// same position at the same moment each make a valid edit, the merge is not: every peer must repair it the
// same way instead of reverting it locally, or the room forks.

interface Peer {
    doc: Y.Doc
    graph: BoxGraph<BoxIO.TypeMap>
    sync: YSync<BoxIO.TypeMap>
    guard: Terminable
}

const makePeer = async (): Promise<Peer> => {
    const doc = new Y.Doc()
    const graph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
    const sync = await YSync.populateRoom<BoxIO.TypeMap>({boxGraph: graph, boxes: doc.getMap("boxes")})
    return {doc, graph, sync, guard: WarpMarkerGuard.install(graph)}
}

const edit = (peer: Peer, procedure: (graph: BoxGraph<BoxIO.TypeMap>) => void): void => {
    peer.graph.beginTransaction()
    procedure(peer.graph)
    peer.graph.endTransaction()
}

const deliver = (from: Peer, to: Peer): void => {
    Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc)), from)
}

const gossip = (peers: ReadonlyArray<Peer>): void => {
    for (let round = 0; round < 40; round++) {
        peers.forEach(from => peers.forEach(to => {if (from !== to) {deliver(from, to)}}))
        const vectors = peers.map(peer => Array.from(Y.encodeStateVector(peer.doc)).join(","))
        if (vectors.every(vector => vector === vectors[0])) {return}
    }
    panic("no convergence")
}

const checksumHex = (graph: BoxGraph): string =>
    Array.from(graph.checksum(), byte => (byte & 0xff).toString(16).padStart(2, "0")).join("")

const playModeOf = (peer: Peer, uuid: UUID.Bytes) => asInstanceOf(peer.graph.findBox(uuid).unwrap("play mode"), AudioSignalsmithBox)

const markersOf = (playMode: AudioSignalsmithBox) => playMode.warpMarkers.pointerHub.incoming()
    .map(({box}) => asInstanceOf(box, WarpMarkerBox))

const positionsOf = (playMode: AudioSignalsmithBox) => markersOf(playMode).map(marker => marker.position.getValue()).sort((a, b) => a - b)

const markerAt = (peer: Peer, playMode: UUID.Bytes, position: number) =>
    markersOf(playModeOf(peer, playMode)).find(marker => marker.position.getValue() === position) ?? panic(`no marker at ${position}`)

describe("concurrent warp marker edits in a live room", () => {
    const warnings: Array<string> = []
    beforeEach(() => {
        warnings.length = 0
        vi.spyOn(console, "warn").mockImplementation((...args: Array<unknown>) => {warnings.push(args.map(String).join(" "))})
        vi.spyOn(console, "debug").mockImplementation(() => {})
    })
    afterEach(() => vi.restoreAllMocks())

    const room = async (count: number, positions: ReadonlyArray<number>) => {
        const peers = await Promise.all(Array.from({length: count}, () => makePeer()))
        const playMode = UUID.generate()
        const markers = positions.map(() => UUID.generate())
        edit(peers[0], graph => {
            const box = AudioSignalsmithBox.create(graph, playMode)
            positions.forEach((position, index) => WarpMarkerBox.create(graph, markers[index], marker => {
                marker.owner.refer(box.warpMarkers)
                marker.position.setValue(position)
                marker.seconds.setValue(position / 960)
            }))
        })
        gossip(peers)
        return {peers, playMode, markers}
    }

    const expectConverged = (peers: ReadonlyArray<Peer>, playMode: UUID.Bytes) => {
        const reference = checksumHex(peers[0].graph)
        peers.forEach(peer => expect(checksumHex(peer.graph)).toBe(reference))
        peers.forEach(peer => {
            const positions = positionsOf(playModeOf(peer, playMode))
            expect(new Set(positions).size).toBe(positions.length)
        })
        expect(warnings.filter(warning => warning.includes("reverted locally"))).toEqual([])
    }

    it("two peers moving two markers onto one position converge on one marker there", async () => {
        const {peers: [a, b], playMode} = await room(2, [0, 960, 1920, 3840])
        edit(a, () => markerAt(a, playMode, 960).position.setValue(480))
        edit(b, () => markerAt(b, playMode, 1920).position.setValue(480))
        gossip([a, b])
        expectConverged([a, b], playMode)
        expect(positionsOf(playModeOf(a, playMode))).toEqual([0, 480, 3840])
    })

    it("keeps the marker with the lowest uuid, whoever moved it", async () => {
        const {peers: [a, b], playMode, markers} = await room(2, [0, 960, 1920, 3840])
        edit(b, () => markerAt(b, playMode, 1920).position.setValue(480))
        edit(a, () => markerAt(a, playMode, 960).position.setValue(480))
        gossip([b, a])
        expectConverged([a, b], playMode)
        const lowest = [markers[1], markers[2]].map(UUID.toString).sort()[0]
        expect(UUID.toString(markerAt(a, playMode, 480).address.uuid)).toBe(lowest)
    })

    it("two peers creating a marker on the same free position converge", async () => {
        const {peers: [a, b], playMode} = await room(2, [0, 3840])
        edit(a, graph => WarpMarkerBox.create(graph, UUID.generate(), marker => {
            marker.owner.refer(playModeOf(a, playMode).warpMarkers)
            marker.position.setValue(1920)
        }))
        edit(b, graph => WarpMarkerBox.create(graph, UUID.generate(), marker => {
            marker.owner.refer(playModeOf(b, playMode).warpMarkers)
            marker.position.setValue(1920)
        }))
        gossip([a, b])
        expectConverged([a, b], playMode)
        expect(positionsOf(playModeOf(b, playMode))).toEqual([0, 1920, 3840])
    })

    it("four peers racing onto one position converge on a single marker", async () => {
        const {peers, playMode} = await room(4, [0, 480, 960, 1440, 1920, 3840])
        ;[480, 960, 1440, 1920].forEach((position, index) =>
            edit(peers[index], () => markerAt(peers[index], playMode, position).position.setValue(3000)))
        gossip(peers)
        expectConverged(peers, playMode)
        expect(positionsOf(playModeOf(peers[0], playMode))).toEqual([0, 3000, 3840])
    })

    it("a merge without a collision changes nothing", async () => {
        const {peers: [a, b], playMode} = await room(2, [0, 960, 1920, 3840])
        edit(a, () => markerAt(a, playMode, 960).position.setValue(480))
        edit(b, () => markerAt(b, playMode, 1920).position.setValue(2400))
        gossip([a, b])
        expectConverged([a, b], playMode)
        expect(positionsOf(playModeOf(a, playMode))).toEqual([0, 480, 2400, 3840])
    })

    it("a local edit onto an occupied position is still rejected in a room, and sent nowhere", async () => {
        const {peers: [a, b], playMode} = await room(2, [0, 960, 1920, 3840])
        expect(() => edit(a, () => markerAt(a, playMode, 960).position.setValue(1920))).toThrow(/same position 1920/)
        gossip([a, b])
        expect(positionsOf(playModeOf(a, playMode))).toEqual([0, 960, 1920, 3840])
        expect(positionsOf(playModeOf(b, playMode))).toEqual([0, 960, 1920, 3840])
    })

    it("deterministicReconcile drops the duplicates of a play mode by uuid order", () => {
        const graph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        const uuids = [0, 1, 2].map(() => UUID.generate())
        graph.beginTransaction()
        const box = AudioSignalsmithBox.create(graph, UUID.generate())
        uuids.forEach(uuid => WarpMarkerBox.create(graph, uuid, marker => {
            marker.owner.refer(box.warpMarkers)
            marker.position.setValue(960)
        }))
        WarpMarkerBox.create(graph, UUID.generate(), marker => {
            marker.owner.refer(box.warpMarkers)
            marker.position.setValue(0)
        })
        expect(deterministicReconcile(graph)).true
        graph.endTransaction()
        expect(positionsOf(box)).toEqual([0, 960])
        const kept = asDefined(markersOf(box).find(marker => marker.position.getValue() === 960), "kept")
        expect(UUID.toString(kept.address.uuid)).toBe(uuids.map(UUID.toString).sort()[0])
    })
})
