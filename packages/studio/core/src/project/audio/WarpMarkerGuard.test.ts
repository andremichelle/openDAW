import {describe, expect, it} from "vitest"
import {asDefined, asInstanceOf, isDefined, Option, Terminable, tryCatch, UUID} from "@opendaw/lib-std"
import {PPQN, TimeBase} from "@opendaw/lib-dsp"
import {AudioRegionBoxAdapter, ProjectSkeleton, TrackType} from "@opendaw/studio-adapters"
import {
    AudioFileBox, AudioPitchStretchBox, AudioRegionBox, AudioSignalsmithBox, AudioTimeStretchBox, BoxIO, TrackBox,
    ValueEventCollectionBox, WarpMarkerBox
} from "@opendaw/studio-boxes"
import {BoxGraph, SyncSource} from "@opendaw/lib-box"
import {Messenger} from "@opendaw/lib-runtime"
import {AudioContentHelpers} from "./AudioContentHelpers"
import {migrateWarpMarkers} from "../migration/MigrateWarpMarkers"
import type {ProjectEnv} from "../ProjectEnv"

// live error 1221: two warp markers at position 0 only crashed on a later sort, far from the edit that made them

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

const createEnv = (): ProjectEnv => ({
    audioContext: undefined, audioWorklets: undefined, soundfontManager: undefined,
    sampleService: undefined, soundfontService: undefined,
    sampleManager: {
        getOrCreate: (uuid: UUID.Bytes) => ({
            get data() {return Option.None},
            get peaks() {return Option.None},
            get meta() {return Option.None},
            get uuid() {return uuid},
            get state() {return {type: "idle"} as const},
            invalidate() {},
            subscribe: () => Terminable.Empty
        }),
        record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
    }
}) as unknown as ProjectEnv

const setup = async () => {
    const {Project} = await import("../Project")
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = skeleton
    boxGraph.beginTransaction()
    const trackBox = TrackBox.create(boxGraph, UUID.generate(), box => {
        box.type.setValue(TrackType.Audio)
        box.tracks.refer(primaryAudioUnitBox.tracks)
        box.target.refer(primaryAudioUnitBox)
    })
    const audioFileBox = AudioFileBox.create(boxGraph, UUID.generate(), box => {
        box.fileName.setValue("loop.wav")
        box.endInSeconds.setValue(4.0)
    })
    const playMode = AudioSignalsmithBox.create(boxGraph, UUID.generate())
    AudioContentHelpers.addWarpMarkers(boxGraph, playMode, [
        {position: 0, seconds: 0.0}, {position: PPQN.Bar, seconds: 2.0}, {position: PPQN.Bar * 2, seconds: 4.0}
    ])
    const events = ValueEventCollectionBox.create(boxGraph, UUID.generate())
    const regionBox = AudioRegionBox.create(boxGraph, UUID.generate(), box => {
        box.position.setValue(PPQN.Bar * 4)
        box.duration.setValue(PPQN.Bar * 2)
        box.loopDuration.setValue(PPQN.Bar * 2)
        box.timeBase.setValue(TimeBase.Musical)
        box.regions.refer(trackBox.regions)
        box.file.refer(audioFileBox)
        box.events.refer(events.owners)
        box.playMode.refer(playMode)
    })
    boxGraph.endTransaction()
    const project = Project.fromSkeleton(createEnv(), skeleton)
    const adapter = project.boxAdapters.adapterFor(regionBox, AudioRegionBoxAdapter)
    return {project, adapter, playMode}
}

const positions = (playMode: AudioSignalsmithBox): Array<number> => playMode.warpMarkers.pointerHub.incoming()
    .map(({box}) => asInstanceOf(box, WarpMarkerBox).position.getValue()).sort((a, b) => a - b)

describe("WarpMarkerGuard", () => {
    it("fails the edit that puts a second warp marker onto an occupied position", async () => {
        const {project, playMode} = await setup()
        expect(() => project.boxGraph.beginTransaction()).not.toThrow()
        WarpMarkerBox.create(project.boxGraph, UUID.generate(), box => {
            box.owner.refer(playMode.warpMarkers)
            box.position.setValue(0)
            box.seconds.setValue(0.5)
        })
        expect(() => project.boxGraph.endTransaction()).toThrow(/Warp markers at the same position 0/)
        project.terminate()
    })

    it("fails the edit that moves a warp marker onto another", async () => {
        const {project, playMode} = await setup()
        const marker = asDefined(playMode.warpMarkers.pointerHub.incoming()
            .map(({box}) => asInstanceOf(box, WarpMarkerBox)).find(box => box.position.getValue() === PPQN.Bar))
        project.boxGraph.beginTransaction()
        marker.position.setValue(0)
        expect(() => project.boxGraph.endTransaction()).toThrow(/Warp markers at the same position 0/)
        project.terminate()
    })

    it("lets edits through that keep the positions apart", async () => {
        const {project, playMode} = await setup()
        project.editing.modify(() => WarpMarkerBox.create(project.boxGraph, UUID.generate(), box => {
            box.owner.refer(playMode.warpMarkers)
            box.position.setValue(PPQN.Bar / 2)
            box.seconds.setValue(1.0)
        }))
        expect(positions(playMode)).toEqual([0, PPQN.Bar / 2, PPQN.Bar, PPQN.Bar * 2])
        project.terminate()
    })
})

describe("moving the content start of a stretched region", () => {
    const moveAndWatch = async (delta: number) => {
        const {project, adapter, playMode} = await setup()
        const collisions: Array<number> = []
        const subscriptions = playMode.warpMarkers.pointerHub.incoming().map(({box}) =>
            asInstanceOf(box, WarpMarkerBox).position.subscribe(() => {
                const current = positions(playMode)
                if (new Set(current).size !== current.length) {collisions.push(...current)}
            }))
        project.editing.modify(() => adapter.moveContentStart(delta))
        subscriptions.forEach(subscription => subscription.terminate())
        const result = positions(playMode)
        project.terminate()
        return {collisions, result}
    }

    it("never lets a marker land on its unmoved neighbour when shifting right", async () => {
        const {collisions, result} = await moveAndWatch(-PPQN.Bar)
        expect(collisions).toEqual([])
        expect(result).toEqual([PPQN.Bar, PPQN.Bar * 2, PPQN.Bar * 3])
    })

    it("never lets a marker land on its unmoved neighbour when shifting left", async () => {
        const {collisions, result} = await moveAndWatch(PPQN.Bar)
        expect(collisions).toEqual([])
        expect(result).toEqual([-PPQN.Bar, 0, PPQN.Bar])
    })
})

describe("migrateWarpMarkers", () => {
    it("drops duplicate warp markers on a Signalsmith play-mode too", () => {
        const boxGraph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        boxGraph.beginTransaction()
        const playMode = AudioSignalsmithBox.create(boxGraph, UUID.generate())
        ;[0, 0, PPQN.Bar].forEach(position => WarpMarkerBox.create(boxGraph, UUID.generate(), box => {
            box.owner.refer(playMode.warpMarkers)
            box.position.setValue(position)
        }))
        boxGraph.endTransaction()
        migrateWarpMarkers(boxGraph, playMode)
        expect(positions(playMode)).toEqual([0, PPQN.Bar])
    })
})

// #642: a rejected edit rolls back whole, so it never stays in the project, the history or the sync stream
describe("an edit the WarpMarkerGuard rejects", () => {
    type PlayMode = AudioPitchStretchBox | AudioTimeStretchBox | AudioSignalsmithBox
    const PlayModes: ReadonlyArray<[string, (graph: BoxGraph) => PlayMode]> = [
        ["Signalsmith", graph => AudioSignalsmithBox.create(graph, UUID.generate())],
        ["pitch stretch", graph => AudioPitchStretchBox.create(graph, UUID.generate())],
        ["time stretch", graph => AudioTimeStretchBox.create(graph, UUID.generate())]
    ]
    const MARKERS = [0, 101, 102, 3840]

    const markersOf = (playMode: PlayMode): Array<WarpMarkerBox> => playMode.warpMarkers.pointerHub.incoming()
        .map(({box}) => asInstanceOf(box, WarpMarkerBox))
    const positionsOf = (playMode: PlayMode): Array<number> => markersOf(playMode).map(box => box.position.getValue()).sort((a, b) => a - b)
    const markerAt = (playMode: PlayMode, position: number): WarpMarkerBox =>
        asDefined(markersOf(playMode).find(box => box.position.getValue() === position), `marker at ${position}`)

    const build = async (create: (graph: BoxGraph) => PlayMode, positions: ReadonlyArray<number> = MARKERS, regions: number = 1) => {
        const {Project} = await import("../Project")
        const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
        const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = skeleton
        boxGraph.beginTransaction()
        const trackBox = TrackBox.create(boxGraph, UUID.generate(), box => {
            box.type.setValue(TrackType.Audio)
            box.tracks.refer(primaryAudioUnitBox.tracks)
            box.target.refer(primaryAudioUnitBox)
        })
        const audioFileBox = AudioFileBox.create(boxGraph, UUID.generate(), box => {
            box.fileName.setValue("loop.wav")
            box.endInSeconds.setValue(4.0)
        })
        const playModes = Array.from({length: regions}, (_, index) => {
            const playMode = create(boxGraph)
            positions.forEach(position => WarpMarkerBox.create(boxGraph, UUID.generate(), box => {
                box.owner.refer(playMode.warpMarkers)
                box.position.setValue(position)
                box.seconds.setValue(position / 1000)
            }))
            const events = ValueEventCollectionBox.create(boxGraph, UUID.generate())
            AudioRegionBox.create(boxGraph, UUID.generate(), box => {
                box.position.setValue(PPQN.Bar * 4 * index)
                box.duration.setValue(PPQN.Bar * 2)
                box.loopDuration.setValue(PPQN.Bar * 2)
                box.timeBase.setValue(TimeBase.Musical)
                box.regions.refer(trackBox.regions)
                box.file.refer(audioFileBox)
                box.events.refer(events.owners)
                box.playMode.refer(playMode)
            })
            return playMode
        })
        boxGraph.endTransaction()
        const project = Project.fromSkeleton(createEnv(), skeleton)
        return {project, playModes, playMode: playModes[0], editing: project.editing, boxGraph: project.boxGraph}
    }

    for (const [name, create] of PlayModes) {
        describe(`on a ${name} play mode`, () => {
            it("moving a marker onto another throws and leaves every marker where it was", async () => {
                const {project, editing, playMode} = await build(create)
                expect(() => editing.modify(() => markerAt(playMode, 101).position.setValue(102)))
                    .toThrow(/Warp markers at the same position 102/)
                expect(positionsOf(playMode)).toEqual(MARKERS)
                project.terminate()
            })

            it("creating a marker on an occupied position throws and creates nothing", async () => {
                const {project, editing, boxGraph, playMode} = await build(create)
                const count = boxGraph.boxes().length
                expect(() => editing.modify(() => WarpMarkerBox.create(boxGraph, UUID.generate(), box => {
                    box.owner.refer(playMode.warpMarkers)
                    box.position.setValue(3840)
                }))).toThrow(/same position 3840/)
                expect(boxGraph.boxes().length).toBe(count)
                expect(positionsOf(playMode)).toEqual(MARKERS)
                project.terminate()
            })

            it("adds no undo step, undo takes back the edit before it", async () => {
                const {project, editing, playMode} = await build(create)
                editing.modify(() => markerAt(playMode, 3840).position.setValue(3000))
                expect(() => editing.modify(() => markerAt(playMode, 101).position.setValue(102))).toThrow(/same position/)
                expect(editing.undo()).true
                expect(positionsOf(playMode)).toEqual(MARKERS)
                expect(editing.canUndo()).false
                project.terminate()
            })

            it("later marker edits in the same play mode work", async () => {
                const {project, editing, playMode} = await build(create)
                expect(() => editing.modify(() => markerAt(playMode, 101).position.setValue(102))).toThrow(/same position/)
                editing.modify(() => markerAt(playMode, 3840).position.setValue(3850))
                editing.modify(() => markerAt(playMode, 101).position.setValue(150))
                expect(positionsOf(playMode)).toEqual([0, 102, 150, 3850])
                project.terminate()
            })

            it("swapping two markers in one edit is fine", async () => {
                const {project, editing, playMode} = await build(create)
                editing.modify(() => {
                    const [low, high] = [markerAt(playMode, 101), markerAt(playMode, 102)]
                    low.position.setValue(102)
                    high.position.setValue(101)
                })
                expect(positionsOf(playMode)).toEqual(MARKERS)
                project.terminate()
            })

            it("a collision that the same edit moves apart again is fine", async () => {
                const {project, editing, playMode} = await build(create)
                editing.modify(() => {
                    const [low, high] = [markerAt(playMode, 101), markerAt(playMode, 102)]
                    low.position.setValue(102)
                    high.position.setValue(200)
                })
                expect(positionsOf(playMode)).toEqual([0, 102, 200, 3840])
                project.terminate()
            })

            it("deleting a marker is fine", async () => {
                const {project, editing, playMode} = await build(create)
                editing.modify(() => markerAt(playMode, 101).delete())
                expect(positionsOf(playMode)).toEqual([0, 102, 3840])
                project.terminate()
            })
        })
    }

    it("brings back a region deleted with its play mode and markers in a rejected edit, wired as before", async () => {
        const {project, editing, boxGraph, playModes: [first, second]} = await build(PlayModes[0][1], MARKERS, 2)
        const regionOf = (playMode: PlayMode) => asInstanceOf(asDefined(playMode.pointerHub.incoming()[0], "region").box, AudioRegionBox)
        const region = regionOf(second)
        const [regionUuid, playModeUuid] = [region.address.uuid, second.address.uuid]
        const before = boxGraph.boxes().length
        expect(() => editing.modify(() => {
            region.delete()
            markerAt(first, 101).position.setValue(102)
        })).toThrow(/same position/)
        expect(boxGraph.boxes().length).toBe(before)
        const restoredRegion = asInstanceOf(boxGraph.findBox(regionUuid).unwrap("region"), AudioRegionBox)
        const restoredPlayMode = asInstanceOf(boxGraph.findBox(playModeUuid).unwrap("play mode"), AudioSignalsmithBox)
        expect(restoredRegion.playMode.targetVertex.unwrap("playMode").box).toBe(restoredPlayMode)
        expect(positionsOf(restoredPlayMode)).toEqual(MARKERS)
        const adapter = project.boxAdapters.adapterFor(restoredRegion, AudioRegionBoxAdapter)
        expect(adapter.optWarpMarkers.mapOr(markers => markers.length(), 0)).toBe(MARKERS.length)
        editing.modify(() => markerAt(restoredPlayMode, 3840).position.setValue(3000))
        expect(positionsOf(restoredPlayMode)).toEqual([0, 101, 102, 3000])
        expect(editing.undo()).true
        expect(positionsOf(restoredPlayMode)).toEqual(MARKERS)
        project.terminate()
    })

    it("sends nothing to the sync stream", async () => {
        const {project, editing, boxGraph, playMode} = await build(PlayModes[0][1])
        const sent: Array<unknown> = []
        const port = {postMessage: (message: unknown) => sent.push(message), onmessage: null, onmessageerror: null}
        const source = new SyncSource(boxGraph, Messenger.for(port))
        expect(() => editing.modify(() => markerAt(playMode, 101).position.setValue(102))).toThrow(/same position/)
        expect(sent).toEqual([])
        editing.modify(() => markerAt(playMode, 101).position.setValue(110))
        expect(sent).toHaveLength(1)
        source.terminate()
        project.terminate()
    })

    it("only judges the play modes the edit touched", async () => {
        const {project, editing, playModes: [first, second]} = await build(PlayModes[0][1], MARKERS, 2)
        expect(() => editing.modify(() => {
            markerAt(second, 3840).position.setValue(3000)
            markerAt(first, 101).position.setValue(102)
        })).toThrow(/same position 102/)
        expect(positionsOf(second)).toEqual(MARKERS)
        editing.modify(() => markerAt(second, 3840).position.setValue(3000))
        expect(positionsOf(second)).toEqual([0, 101, 102, 3000])
        project.terminate()
    })

    it("lets two play modes hold markers on the same positions", async () => {
        const {project, editing, playModes: [first, second]} = await build(PlayModes[1][1], MARKERS, 2)
        editing.modify(() => markerAt(first, 3840).position.setValue(2000))
        editing.modify(() => markerAt(second, 3840).position.setValue(2000))
        expect(positionsOf(first)).toEqual(positionsOf(second))
        project.terminate()
    })

    describe("a play mode that already holds a pair from an older version", () => {
        // built before the project, so before its guard: the shape an old project loads with
        const legacy = () => build(PlayModes[0][1], [0, 102, 102, 3840])

        it("blocks no edit outside its markers", async () => {
            const {project, editing, boxGraph} = await legacy()
            const region = asDefined(boxGraph.boxes().find(box => box instanceof AudioRegionBox), "region")
            editing.modify(() => asInstanceOf(region, AudioRegionBox).position.setValue(PPQN.Bar * 8))
            expect(asInstanceOf(region, AudioRegionBox).position.getValue()).toBe(PPQN.Bar * 8)
            project.terminate()
        })

        it("rejects a move of another marker while the pair stands", async () => {
            const {project, editing, playMode} = await legacy()
            expect(() => editing.modify(() => markerAt(playMode, 3840).position.setValue(3850))).toThrow(/same position 102/)
            expect(positionsOf(playMode)).toEqual([0, 102, 102, 3840])
            project.terminate()
        })

        it("lets one of the pair move away, then every edit works again", async () => {
            const {project, editing, playMode} = await legacy()
            editing.modify(() => markerAt(playMode, 102).position.setValue(101))
            editing.modify(() => markerAt(playMode, 3840).position.setValue(3850))
            expect(positionsOf(playMode)).toEqual([0, 101, 102, 3850])
            project.terminate()
        })

        it("lets one of the pair be deleted", async () => {
            const {project, editing, playMode} = await legacy()
            editing.modify(() => markerAt(playMode, 102).delete())
            expect(positionsOf(playMode)).toEqual([0, 102, 3840])
            project.terminate()
        })

        it("forgets a rejected edit, the next edit elsewhere is not judged by it", async () => {
            const {project, editing, boxGraph, playMode} = await legacy()
            expect(() => editing.modify(() => markerAt(playMode, 0).position.setValue(10))).toThrow(/same position/)
            const region = asInstanceOf(asDefined(boxGraph.boxes().find(box => box instanceof AudioRegionBox), "region"), AudioRegionBox)
            editing.modify(() => region.mute.setValue(true))
            expect(region.mute.getValue()).true
            project.terminate()
        })
    })

    it("stays consistent through a long random sequence of edits, and undo walks all the way back", async () => {
        const {project, editing, boxGraph, playMode} = await build(PlayModes[0][1], [0, 960, 1920, 2880, 3840])
        const initial = positionsOf(playMode)
        const random = (() => {
            const state = {seed: 642}
            return () => {
                state.seed = (state.seed * 1664525 + 1013904223) >>> 0
                return state.seed / 4294967296
            }
        })()
        const slots = [0, 480, 960, 1440, 1920, 2400, 2880, 3360, 3840]
        const counts = {accepted: 0, rejected: 0}
        for (let step = 0; step < 400; step++) {
            const before = positionsOf(playMode)
            const markers = markersOf(playMode)
            const action = random()
            const result = tryCatch(() => editing.modify(() => {
                if (action < 0.6 && markers.length > 0) {
                    markers[Math.floor(random() * markers.length)].position.setValue(slots[Math.floor(random() * slots.length)])
                } else if (action < 0.8) {
                    WarpMarkerBox.create(boxGraph, UUID.generate(), box => {
                        box.owner.refer(playMode.warpMarkers)
                        box.position.setValue(slots[Math.floor(random() * slots.length)])
                    })
                } else if (markers.length > 2) {
                    markers[Math.floor(random() * markers.length)].delete()
                }
            }))
            const after = positionsOf(playMode)
            expect(new Set(after).size, `step ${step}`).toBe(after.length)
            if (result.status === "failure") {
                counts.rejected++
                expect(after, `step ${step} rolled back`).toEqual(before)
            } else {
                counts.accepted++
            }
            expect(boxGraph.inTransaction()).false
        }
        expect(counts.rejected).toBeGreaterThan(20)
        expect(counts.accepted).toBeGreaterThan(20)
        while (editing.canUndo()) {expect(editing.undo()).true}
        expect(positionsOf(playMode)).toEqual(initial)
        project.terminate()
    })
})
