import {afterEach, describe, expect, it, vi} from "vitest"
import * as Y from "yjs"
import {BoxGraph} from "@opendaw/lib-box"
import {asInstanceOf, isDefined, Option, Terminable, UUID} from "@opendaw/lib-std"
import {AudioUnitFactory, ProjectSkeleton, TrackType, PluginDevices} from "@opendaw/studio-adapters"
import {
    AudioUnitBox,
    BoxIO,
    CaptureMidiBox,
    NoteEventCollectionBox,
    NoteRegionBox,
    RootBox,
    TrackBox
} from "@opendaw/studio-boxes"
import {AudioUnitType} from "@opendaw/studio-enums"
import type {ProjectEnv} from "../project/ProjectEnv"
import type {Project} from "../project/Project"
import {CaptureMidi} from "../capture/CaptureMidi"
import {YSync} from "./YSync"

// Error 1198: can two peers editing a room reach a note region whose unit NoteEditor cannot resolve to a CaptureMidi?
// Runs the real Project + CaptureDevices + BoxEditing on both peers, with deliveries interleaved at random.

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

const createEnv = (): ProjectEnv => ({
    audioContext: {currentTime: 0, sampleRate: 48000}, audioWorklets: undefined,
    sampleManager: {
        getOrCreate: (uuid: UUID.Bytes) => ({
            get data() {return Option.None}, get peaks() {return Option.None}, get uuid() {return uuid},
            get state() {return {type: "idle"} as const}, invalidate() {}, subscribe: () => Terminable.Empty
        }),
        record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
    },
    soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
}) as unknown as ProjectEnv

type Peer = { doc: Y.Doc, project: Project, room: Terminable }

const createPeers = async (): Promise<[Peer, Peer]> => {
    const {Project: ProjectClass} = await import("../project/Project")
    // Yjs breaks ties by client id, fixed so every run merges alike (this pair reaches a failed undo in seed 103)
    const docA = new Y.Doc()
    docA.clientID = 1889925988
    const project = ProjectClass.fromSkeleton(createEnv(),
        ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}))
    const roomA = await YSync.populateRoom<BoxIO.TypeMap>({boxGraph: project.boxGraph, boxes: docA.getMap("boxes")})
    const docB = new Y.Doc()
    docB.clientID = 94357706
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA))
    const boxGraph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
    const roomB = await YSync.joinRoom<BoxIO.TypeMap>({boxGraph, boxes: docB.getMap("boxes")})
    const mandatoryBoxes = ProjectSkeleton.findMandatoryBoxes(boxGraph)
    const joined = ProjectClass.fromSkeleton(createEnv(), {boxGraph, mandatoryBoxes}, false)
    return [{doc: docA, project, room: roomA}, {doc: docB, project: joined, room: roomB}]
}

// a fuzz creates two peers per seed, kept alive they fill the worker's heap
const dispose = (...peers: ReadonlyArray<Peer>): void => peers.forEach(({doc, project, room}) => {
    room.terminate()
    project.terminate()
    doc.destroy()
})

const deliver = (from: Peer, to: Peer): void =>
    Y.applyUpdate(to.doc, Y.encodeStateAsUpdate(from.doc, Y.encodeStateVector(to.doc)), from)

const converge = (a: Peer, b: Peer): void => {
    for (let round = 0; round < 8; round++) {
        deliver(a, b)
        deliver(b, a)
    }
}

const units = ({project}: Peer): ReadonlyArray<AudioUnitBox> => project.boxGraph.boxes()
    .filter((box): box is AudioUnitBox => box instanceof AudioUnitBox && box.type.getValue() === AudioUnitType.Instrument)
const noteTracks = ({project}: Peer): ReadonlyArray<TrackBox> => project.boxGraph.boxes()
    .filter((box): box is TrackBox => box instanceof TrackBox && box.type.getValue() === TrackType.Notes)
const regions = ({project}: Peer): ReadonlyArray<NoteRegionBox> => project.boxGraph.boxes()
    .filter((box): box is NoteRegionBox => box instanceof NoteRegionBox)

const createUnit = ({project}: Peer): void => {
    const {boxGraph, skeleton} = project
    const capture = CaptureMidiBox.create(boxGraph, UUID.generate())
    const unit = AudioUnitFactory.create(skeleton, AudioUnitType.Instrument, Option.wrap(capture))
    PluginDevices.createInstrument(boxGraph, "VaporisateurDeviceBox", UUID.generate(), box => box.host.refer(unit.input))
    TrackBox.create(boxGraph, UUID.generate(), box => {
        box.type.setValue(TrackType.Notes)
        box.tracks.refer(unit.tracks)
        box.target.refer(unit)
    })
}

const createRegion = ({project: {boxGraph}}: Peer, track: TrackBox): void => {
    const events = NoteEventCollectionBox.create(boxGraph, UUID.generate())
    NoteRegionBox.create(boxGraph, UUID.generate(), box => {
        box.position.setValue(0)
        box.duration.setValue(960)
        box.regions.refer(track.regions)
        box.events.refer(events.owners)
    })
}

const describeBroken = (peer: Peer): ReadonlyArray<string> => regions(peer).flatMap(region => {
    const track = region.regions.targetVertex.map(({box}) => box).unwrapOrNull()
    if (!(track instanceof TrackBox)) {return ["region without track"]}
    const unit = track.tracks.targetVertex.map(({box}) => box).unwrapOrNull()
    if (!(unit instanceof AudioUnitBox)) {return ["track without unit"]}
    const capture = peer.project.captureDevices.get(unit.address.uuid)
    if (capture.isEmpty()) {
        return [`no capture (pointer set: ${unit.capture.nonEmpty()}, enrolled: ${unit.collection.nonEmpty()})`]
    }
    return capture.unwrap() instanceof CaptureMidi ? [] : ["capture is not midi"]
})

const seededRandom = (seed: number) => () => {
    seed = (seed * 1664525 + 1013904223) >>> 0
    return seed / 0x100000000
}

const pick = <T>(random: () => number, list: ReadonlyArray<T>): Option<T> =>
    list.length === 0 ? Option.None : Option.wrap(list[Math.floor(random() * list.length)])

const seedUUIDs = (random: () => number): void => {
    vi.spyOn(UUID, "generate").mockImplementation(() => {
        const bytes = new Uint8Array(16)
        for (let index = 0; index < 16; index++) {bytes[index] = Math.floor(random() * 256)}
        bytes[6] = (bytes[6] & 0x0f) | 0x40
        bytes[8] = (bytes[8] & 0x3f) | 0x80
        return bytes as UUID.Bytes
    })
}

const step = (peer: Peer, random: () => number, allowHistory: boolean = true): void => {
    const {project} = peer
    const {api, editing} = project
    const roll = allowHistory ? random() : random() * 0.8
    if (roll < 0.15) {
        editing.modify(() => createUnit(peer))
    } else if (roll < 0.35) {
        pick(random, noteTracks(peer)).ifSome(track => editing.modify(() => createRegion(peer, track)))
    } else if (roll < 0.55) {
        pick(random, units(peer)).ifSome(unit => editing.modify(() => api.deleteAudioUnit(unit)))
    } else if (roll < 0.7) {
        pick(random, regions(peer)).ifSome(region => pick(random, noteTracks(peer))
            .ifSome(track => editing.modify(() => region.regions.refer(track.regions))))
    } else if (roll < 0.8) {
        pick(random, regions(peer)).ifSome(region => editing.modify(() => region.delete()))
    } else if (roll < 0.9) {
        editing.undo()
    } else {
        editing.redo()
    }
}

describe("YSync note regions keep a CaptureMidi", () => {
    afterEach(() => {vi.restoreAllMocks()})

    it("the fixture sees a remote unit's capture on the joined peer", async () => {
        const [A, B] = await createPeers()
        A.project.editing.modify(() => createUnit(A))
        converge(A, B)
        const unit = units(B)[0]
        expect(B.project.captureDevices.get(unit.address.uuid).unwrap()).toBeInstanceOf(CaptureMidi)
        expect(B.project.boxGraph.boxes().filter(box => box instanceof RootBox).length).toBe(1)
    })

    it("deleting a unit while the peer adds a region to it leaves no broken region", async () => {
        const [A, B] = await createPeers()
        A.project.editing.modify(() => {
            createUnit(A)
            createUnit(A)
        })
        converge(A, B)
        const [unit] = units(A)
        const trackUuid = unit.tracks.pointerHub.incoming()[0].box.address.uuid
        const track = asInstanceOf(B.project.boxGraph.findBox(trackUuid).unwrap("track"), TrackBox)
        A.project.editing.modify(() => A.project.api.deleteAudioUnit(unit))
        B.project.editing.modify(() => createRegion(B, track))
        converge(A, B)
        expect(describeBroken(A)).toEqual([])
        expect(describeBroken(B)).toEqual([])
        expect(regions(A).length).toBe(regions(B).length)
    })

    // The undo deletes the new unit first, then fails on a unit the peer deleted and is rolled back. The rollback
    // restores the unit as a new box, and the capture pointer notification of the old box must not remove its capture.
    it("a failed undo keeps the capture of the unit it restores", async () => {
        const [A, B] = await createPeers()
        A.project.editing.modify(() => createUnit(A))
        converge(A, B)
        const [existing] = units(A)
        A.project.editing.modify(() => {
            existing.index.setValue(existing.index.getValue() + 10)
            createUnit(A)
        })
        const created = Option.wrap(units(A).find(unit => unit !== existing)).unwrap("created")
        converge(A, B)
        const existingOnB = Option.wrap(units(B).find(unit => UUID.equals(unit.address.uuid, existing.address.uuid)))
        B.project.editing.modify(() => B.project.api.deleteAudioUnit(existingOnB.unwrap("existing on B")))
        converge(A, B)
        const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
        expect(A.project.editing.undo()).toBe(false)
        warn.mockRestore()
        const restored = Option.wrap(units(A).find(unit => UUID.equals(unit.address.uuid, created.address.uuid)))
        expect(restored.nonEmpty()).toBe(true)
        expect(A.project.captureDevices.get(created.address.uuid).unwrap("capture")).toBeInstanceOf(CaptureMidi)
        expect(describeBroken(A)).toEqual([])
    })

    const fuzz = async (allowHistory: boolean, from: number, to: number): Promise<ReadonlyArray<string>> => {
        const failures: Array<string> = []
        for (let seed = from; seed <= to; seed++) {
            const random = seededRandom(seed)
            seedUUIDs(seededRandom(seed * 7919))
            const [A, B] = await createPeers()
            A.project.editing.modify(() => createUnit(A))
            converge(A, B)
            for (let index = 0; index < 60; index++) {
                step(random() < 0.5 ? A : B, random, allowHistory)
                if (random() < 0.3) {converge(A, B)}
                const broken = [...describeBroken(A), ...describeBroken(B)]
                if (broken.length > 0) {
                    failures.push(`seed ${seed} step ${index}: ${broken.join(", ")}`)
                    break
                }
            }
            dispose(A, B)
        }
        return failures
    }

    // seeds 1 to 200 in ranges of 25, a test that runs long without a break makes vitest's worker time out under load
    const seedRanges = Array.from({length: 8}, (_, index) => ({from: index * 25 + 1, to: index * 25 + 25}))

    it.each(seedRanges)("random concurrent edits never strand a note region (seeds $from to $to)", async ({from, to}) => {
        expect(await fuzz(false, from, to)).toEqual([])
    }, 120_000)

    // A peer's undo restores a track and moves a region onto it in one batch, the region must resolve the track.
    it.each(seedRanges)("random concurrent edits with undo and redo never strand a note region (seeds $from to $to)",
        async ({from, to}) => {
            expect(await fuzz(true, from, to)).toEqual([])
        }, 120_000)
})
