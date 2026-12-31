// @vitest-environment node
// plans/plugin-versions.md section 3: a device moves to another version of its plugin with everything that points to it, or nothing changes
import {afterAll, beforeAll, describe, expect, it, vi} from "vitest"
import * as Y from "yjs"
import {asInstanceOf, EmptyProcedure, isDefined, Option, panic, Procedure, Terminable, UUID} from "@opendaw/lib-std"
import {Box, BoxGraph, Float32Field, GraphBytes, PlaceholderBox, PointerField, SchemaBox} from "@opendaw/lib-box"
import {
    AudioFileBox, BoxIO, MetaDataBox, ModulationBox, SelectionBox, TrackBox, ValueEventBox, ValueEventCollectionBox, ValueRegionBox
} from "@opendaw/studio-boxes"
import {
    PluginBoxes, PluginBoxNames, PluginCatalogue, PluginDevices, PluginManifest, PluginMigrations, PluginReplacement, PluginResolver, PluginSandboxMigrations,
    ProjectSkeleton, TrackType
} from "@opendaw/studio-adapters"

vi.hoisted(() => Reflect.set(globalThis, "AudioWorkletNode", class {}))

const files = vi.hoisted(() => new Map<string, Uint8Array>())

vi.mock("../Workers", () => ({
    Workers: {
        Opfs: {
            exists: async (path: string) => files.has(path),
            read: async (path: string) => files.get(path) ?? Promise.reject(new Error(`NotFound ${path}`)),
            write: async (path: string, bytes: Uint8Array) => {files.set(path, bytes.slice())},
            delete: async (path: string) => {files.delete(path)},
            list: async () => []
        }
    }
}))

import {Project} from "./Project"
import {YSync} from "../ysync/YSync"
import {PluginPackages} from "../plugins/PluginPackages"
import {PluginUpdates} from "../plugins/PluginUpdates"
import {PluginTravel} from "../plugins/PluginTravel"
import {effectPlugin, withBuild} from "../plugins/PluginArchives.test-helper"

const Id = "acme.updates"
const Device = `${Id}:DeviceBox`
const Lane = `${Id}:LaneBox`
const Fields = {
    10: {type: "float32", name: "width", value: 0.5, constraints: "unipolar", unit: "%", pointerRules: {accepts: ["Automation", "Modulation", "MIDIControl"], mandatory: false}},
    11: {type: "pointer", name: "side", pointerType: "SideChain", mandatory: false},
    12: {type: "field", name: "lanes", pointerRules: {accepts: ["EuclidLane"], mandatory: false}},
    16: {type: "pointer", name: "sample", pointerType: "AudioFile", mandatory: false}
}
const LaneBox = {type: "box", class: {name: Lane, fields: {
    1: {type: "pointer", name: "device", pointerType: "EuclidLane", mandatory: true},
    2: {type: "int32", name: "index", constraints: "index", unit: ""},
    3: {type: "float32", name: "level", value: 0.5, constraints: "unipolar", unit: "%"}
}}}
const Depth = {13: {type: "float32", name: "depth", value: 0.25, constraints: "unipolar", unit: "%"}}

const env = {
    audioContext: undefined, audioWorklets: undefined, soundfontManager: undefined, soundfontService: undefined, sampleService: undefined,
    sampleManager: {
        getOrCreate: (uuid: UUID.Bytes) => ({
            data: Option.None, peaks: Option.None, uuid, state: {type: "idle"}, invalidate: () => {}, subscribe: () => Terminable.Empty
        }), record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
    }
} as unknown as Parameters<typeof Project.fromSkeleton>[0]

const install = async (archive: ArrayBuffer): Promise<PluginManifest> => (await PluginPackages.install(archive)).manifest

// edits made while a migration is asked
const meanwhile: Array<() => void> = []

const versions: Map<string, PluginManifest> = new Map()
const version = (name: string): PluginManifest => versions.get(name) ?? panic(name)
const width = (box: Box): Float32Field => asInstanceOf(asInstanceOf(box, SchemaBox).field("width").unwrap("width"), Float32Field)
const sum = (graph: BoxGraph) => Array.from(graph.checksum()).join()

const build = () => {
    const project = Project.fromSkeleton(env, ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false}))
    const {boxGraph: graph, editing, primaryAudioUnitBox: unit} = project
    const names = version("1")
    return editing.modify(() => {
        const [first, second] = [0, 1].map(index =>
            PluginDevices.createStockEffect(graph, names.boxType, unit.audioEffects, index, `Device ${index}`, {}))
        const laneType = names.boxes?.at(0)?.class.name ?? panic("lane")
        const lanes = [0, 1].map(() => PluginBoxes.append(graph, [laneType], Lane, first.field("lanes").unwrap("lanes")))
        asInstanceOf(second.field("side").unwrap("side"), PointerField).refer(first)
        const collection = ValueEventCollectionBox.create(graph, UUID.generate())
        const event = ValueEventBox.create(graph, UUID.generate(), box => {
            box.events.refer(collection.events)
            box.value.setValue(0.75)
        })
        const track = TrackBox.create(graph, UUID.generate(), box => {
            box.tracks.refer(unit.tracks)
            box.target.refer(first.field("width").unwrap("width"))
            box.type.setValue(TrackType.Value)
        })
        ValueRegionBox.create(graph, UUID.generate(), box => {
            box.regions.refer(track.regions)
            box.events.refer(collection.owners)
            box.duration.setValue(960)
            box.loopDuration.setValue(960)
        })
        const meta = MetaDataBox.create(graph, UUID.generate(), box => box.target.refer(first))
        width(first).setValue(0.125)
        return {project, graph, first, second, lanes, track, meta, event}
    }).unwrap("project")
}

describe("an update inside a project", () => {
    beforeAll(async () => {
        versions.set("1", await install(effectPlugin(Id, "1.0.0", Fields, [LaneBox])))
        versions.set("no lanes", await install(effectPlugin(Id, "2.0.0", Fields)))
        const {10: _width, ...withoutWidth} = Fields
        versions.set("no width", await install(effectPlugin(Id, "3.0.0", withoutWidth, [LaneBox])))
        versions.set("broken", await install(effectPlugin(Id, "4.0.0", {...Fields, 14: Depth[13]}, [LaneBox])))
        versions.set("migrating", await install(effectPlugin(Id, "5.0.0", {...Fields, 15: Depth[13]}, [LaneBox])))
        versions.set("2", await install(effectPlugin(Id, "6.0.0", {...Fields, ...Depth}, [LaneBox])))
        PluginMigrations.installSandboxed([version("broken").boxType], () => Promise.resolve(["it went wrong", "it went wrong"]))
        PluginMigrations.installSandboxed([version("migrating").boxType], snapshots => Promise.resolve(meanwhile.splice(0).forEach(edit => edit())).then(() => snapshots
            .map(snapshot => PluginSandboxMigrations.runIn((context, box) => {
                if (box.name !== Device) {throw new Error(`the migration sees ${box.name}`)}
                const field = context.field(box, "width")
                const done = context.field(box, "depth")
                if (done.getValue() === 1.0) {return}
                done.setValue(1.0)
                field.setValue(Number(field.getValue()) * 0.5)
                context.remapAutomation(field, value => value * 0.5)
            }, snapshot))))
    })

    it("offers the newest installed version to devices of an older one", () => {
        const {first, graph, track} = build()
        expect(PluginUpdates.newerOf(first).unwrap("newer")).toBe(version("2"))
        expect(PluginUpdates.newerOf(track).isEmpty()).toBe(true)
        expect(PluginUpdates.devicesOf(graph, version("2"))).toHaveLength(2)
        expect(PluginUpdates.devicesOf(graph, version("1"))).toHaveLength(0)
    })

    it("moves the device with its boxes and everything that points to it, as one undo step", async () => {
        const {project, graph, first, second, lanes, track, meta} = build()
        project.selection.select(first)
        project.editing.mark()
        const before = sum(graph)
        const [{source, target}] = await PluginUpdates.run(project, [first], version("2"))
        expect(source).toBe(first)
        expect(target.name).toBe(version("2").boxType)
        expect(width(target).getValue()).toBe(0.125)
        expect(track.target.targetVertex.unwrap("target")).toBe(width(target))
        expect(meta.target.targetVertex.unwrap("target").box).toBe(target)
        expect(asInstanceOf(second.field("side").unwrap("side"), PointerField).targetVertex.unwrap("side").box).toBe(target)
        expect(second.name).toBe(version("1").boxType)
        const moved = PluginReplacement.membersOf(target)
        expect(moved.map(({name}) => PluginBoxNames.plainOf(name))).toEqual([Device, Lane, Lane])
        expect(lanes.some(lane => lane.isAttached())).toBe(false)
        expect(first.isAttached()).toBe(false)
        expect(project.selection.selected().map(({box}) => box)).toEqual([target])
        expect(graph.boxes().filter(box => box instanceof SelectionBox)).toHaveLength(1)
        expect(graph.unresolvablePointers()).toEqual([])
        const after = sum(graph)
        project.editing.undo()
        expect(sum(graph)).toBe(before)
        project.editing.redo()
        expect(sum(graph)).toBe(after)
        const loaded = ProjectSkeleton.decode(ProjectSkeleton.encode(graph)).boxGraph
        expect(sum(loaded)).toBe(after)
    })

    it("moves all devices of the project, a side chain between them stays", async () => {
        const {project, graph, first, second} = build()
        const replaced = await PluginUpdates.run(project, PluginUpdates.devicesOf(graph, version("2")), version("2"))
        const targetOf = (box: Box): Box => replaced.find(({source}) => source === box)?.target ?? panic("not replaced")
        expect(asInstanceOf(asInstanceOf(targetOf(second), SchemaBox).field("side").unwrap("side"), PointerField)
            .targetVertex.unwrap("side").box).toBe(targetOf(first))
        expect(graph.boxes().some(({name}) => name === version("1").boxType)).toBe(false)
    })

    it("migrates values and automation in the same undo step", async () => {
        const {project, graph, first, event} = build()
        const before = sum(graph)
        const [{target}] = await PluginUpdates.run(project, [first], version("migrating"))
        expect(width(target).getValue()).toBe(0.0625)
        expect(event.value.getValue()).toBe(0.375)
        project.editing.undo()
        expect(sum(graph)).toBe(before)
        expect(event.value.getValue()).toBe(0.75)
    })

    it("finds its migration although the regions were connected in another order than they were created", async () => {
        const {project, graph, first, track} = build()
        const regionOf = (value: number, position: number) => {
            const collection = ValueEventCollectionBox.create(graph, UUID.generate())
            const event = ValueEventBox.create(graph, UUID.generate(), box => {
                box.events.refer(collection.events)
                box.value.setValue(value)
            })
            const region = ValueRegionBox.create(graph, UUID.generate(), box => {
                box.regions.refer(track.regions)
                box.events.refer(collection.owners)
                box.position.setValue(position)
                box.duration.setValue(960)
                box.loopDuration.setValue(960)
            })
            return {region, event}
        }
        const other = project.editing.modify(() => TrackBox.create(graph, UUID.generate(), box => {
            box.tracks.refer(project.primaryAudioUnitBox.tracks)
            box.target.refer(project.primaryAudioUnitBox.volume)
            box.type.setValue(TrackType.Value)
        })).unwrap("track")
        const [moved, stays] = project.editing.modify(() => [regionOf(0.25, 960), regionOf(0.5, 1920)]).unwrap("regions")
        project.editing.modify(() => moved.region.regions.refer(other.regions))
        project.editing.modify(() => moved.region.regions.refer(track.regions))
        await PluginUpdates.run(project, [first], version("migrating"))
        expect([moved, stays].map(({event}) => event.value.getValue())).toEqual([0.125, 0.25])
    })

    it.each([["no lanes", /LaneBox/], ["no width", /no place for TrackBox/], ["broken", /went wrong/]])(
        "changes nothing when the version cannot take it: %s", async (name, reason) => {
            const {project, graph, first} = build()
            const before = sum(graph)
            await expect(PluginUpdates.run(project, [first], version(name))).rejects.toThrow(reason)
            expect(sum(graph)).toBe(before)
            expect(graph.inTransaction()).toBe(false)
            expect(first.isAttached()).toBe(true)
        })

    it("starts over when the project was edited meanwhile", async () => {
        const {project, first} = build()
        meanwhile.push(() => project.editing.modify(() => width(first).setValue(0.5)))
        const [{target}] = await PluginUpdates.run(project, [first], version("migrating"))
        expect(width(target).getValue()).toBe(0.25)
    })

    it("gives up with a reason when the project never rests, and leaves it as it was", async () => {
        const {project, first} = build()
        // a new value each time, a migration is not asked about the same state twice
        const edit = () => {
            meanwhile.push(edit)
            project.editing.modify(() => width(first).setValue(width(first).getValue() * 0.9))
        }
        meanwhile.push(edit)
        await expect(PluginUpdates.run(project, [first], version("migrating"))).rejects.toThrow(/keeps changing/)
        meanwhile.length = 0
        expect(first.isAttached()).toBe(true)
    }, 5000)

    it("goes back to the older version", async () => {
        const {project, first} = build()
        const [{target}] = await PluginUpdates.run(project, [first], version("2"))
        const [{target: back}] = await PluginUpdates.run(project, [target], version("1"))
        expect(back.name).toBe(version("1").boxType)
        expect(width(back).getValue()).toBe(0.125)
    })

    it("gives two people who update at once one device", async () => {
        const {project, graph, first} = build()
        const mine = new Y.Doc()
        await YSync.populateRoom({boxGraph: graph, boxes: mine.getMap("boxes")})
        const theirs = new Y.Doc()
        Y.applyUpdate(theirs, Y.encodeStateAsUpdate(mine))
        const other = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        await YSync.joinRoom({boxGraph: other, boxes: theirs.getMap("boxes")})
        const guest = Project.fromSkeleton(env, {boxGraph: other, mandatoryBoxes: ProjectSkeleton.findMandatoryBoxes(other)}, false)
        await PluginUpdates.run(project, [first], version("2"))
        await PluginUpdates.run(guest, [other.findBox(first.address.uuid).unwrap("device")], version("2"))
        const [toMe, toThem] = [Y.encodeStateAsUpdate(theirs, Y.encodeStateVector(mine)), Y.encodeStateAsUpdate(mine, Y.encodeStateVector(theirs))]
        Y.applyUpdate(mine, toMe, "remote")
        Y.applyUpdate(theirs, toThem, "remote")
        ;[0, 1].forEach(() => {
            Y.applyUpdate(theirs, Y.encodeStateAsUpdate(mine, Y.encodeStateVector(theirs)), "remote")
            Y.applyUpdate(mine, Y.encodeStateAsUpdate(theirs, Y.encodeStateVector(mine)), "remote")
        })
        expect(graph.boxes().filter(({name}) => name === version("2").boxType)).toHaveLength(1)
        expect(sum(other)).toBe(sum(graph))
        expect(graph.unresolvablePointers()).toEqual([])
    })

    it("offers no version the device is ahead of, one with the same number stays an offer", () => {
        const at = (version: string) => ({version})
        expect(PluginUpdates.isAhead(at("1.10.0"), at("1.9.0"))).toBe(true)
        expect(PluginUpdates.isAhead(at("1.9.0"), at("1.10.0"))).toBe(false)
        expect(PluginUpdates.isAhead(at("1.0.0"), at("1.0.0"))).toBe(false)
        expect([PluginUpdates.isAhead(at("1.0.0"), at("1.0.0-beta")), PluginUpdates.isAhead(at("1.0.0-beta"), at("1.0.0"))]).toEqual([true, false])
    })

    it("reads a device of its own graph as another version and leaves the graph", async () => {
        const {graph, first} = build()
        const source = asInstanceOf(first, SchemaBox)
        const before = sum(graph)
        const converted = await PluginUpdates.convert(source, version("2").boxType)
        expect(converted.name).toBe(version("2").boxType)
        expect(converted.graph).not.toBe(graph)
        expect(sum(graph)).toBe(before)
        expect(await PluginUpdates.convert(source, source.name)).toBe(source)
        await expect(PluginUpdates.convert(converted, version("1").boxType)).rejects.toThrow(/ahead/)
    })

    it("updates a graph nobody has open, or leaves it", async () => {
        const {graph, first} = build()
        const bytes = ProjectSkeleton.encode(graph)
        const closed = ProjectSkeleton.decode(bytes).boxGraph
        const device = () => closed.findBox(first.address.uuid).unwrap("device")
        await expect(PluginUpdates.runOffline(closed, [device()], version("no lanes"))).rejects.toThrow(/LaneBox/)
        expect(sum(closed)).toBe(sum(graph))
        await PluginUpdates.runOffline(closed, [device()], version("2"))
        expect(closed.boxes().filter(({name}) => name === version("2").boxType)).toHaveLength(1)
        expect(closed.boxes().filter(box => box instanceof ModulationBox)).toHaveLength(0)
        expect(isDefined(version("2").build)).toBe(true)
    })

    describe("whose version is missing", () => {
        const open = async (missing: UUID.String, prepare: Procedure<ReturnType<typeof build>> = EmptyProcedure) => {
            const built = build()
            const {project: {editing}, graph, first, second, track} = built
            editing.modify(() => {
                const file = AudioFileBox.create(graph, UUID.generate(), box => {
                    box.fileName.setValue("kick")
                    box.endInSeconds.setValue(1.0)
                })
                asInstanceOf(asInstanceOf(second, SchemaBox).field("sample").unwrap("sample"), PointerField).refer(file)
            })
            prepare(built)
            const bytes = withBuild(ProjectSkeleton.encode(graph), version("1").build ?? panic("build"), missing)
            const project = await Project.loadAnyVersion(env, bytes)
            const find = ({address: {uuid}}: Box): Box => project.boxGraph.findBox(uuid).unwrap("box")
            return {project, first: find(first), second: find(second), track: asInstanceOf(find(track), TrackBox)}
        }
        beforeAll(() => PluginResolver.install(PluginTravel.load, true))
        afterAll(() => PluginResolver.install(PluginTravel.load, false))

        it("switches every device of it to the installed one with its settings, boxes and automation, as one undo step", async () => {
            const {project, first, second, track} = await open(UUID.toString(UUID.generate()))
            const graph = project.boxGraph
            expect([first.isPlaceholder(), PluginUpdates.newerOf(first).isEmpty()]).toEqual([true, true])
            expect(PluginUpdates.standInOf(first).unwrap("stand-in")).toBe(version("2"))
            expect(PluginUpdates.missingWith(second)).toHaveLength(2)
            expect(graph.boxes().filter(box => PluginBoxNames.plainOf(box.name) === Lane)).toHaveLength(2)
            const before = new Uint8Array(ProjectSkeleton.encode(graph))
            const replaced = await PluginUpdates.run(project, PluginUpdates.missingWith(first), version("2"))
            const targetOf = (box: Box): Box => replaced.find(({source}) => source === box)?.target ?? panic("not replaced")
            expect(width(targetOf(first)).getValue()).toBe(0.125)
            expect(track.target.targetVertex.unwrap("target")).toBe(width(targetOf(first)))
            expect(asInstanceOf(asInstanceOf(targetOf(second), SchemaBox).field("side").unwrap("side"), PointerField).targetVertex.unwrap("side").box)
                .toBe(targetOf(first))
            expect(asInstanceOf(asInstanceOf(targetOf(second), SchemaBox).field("sample").unwrap("sample"), PointerField).targetVertex.unwrap("sample").box)
                .toBeInstanceOf(AudioFileBox)
            expect(PluginReplacement.membersOf(targetOf(first)).map(({name}) => PluginBoxNames.plainOf(name))).toEqual([Device, Lane, Lane])
            expect(graph.boxes().some(box => box instanceof PlaceholderBox)).toBe(false)
            expect(graph.unresolvablePointers()).toEqual([])
            const after = sum(graph)
            project.editing.undo()
            expect(GraphBytes.entries(ProjectSkeleton.graphChunk(ProjectSkeleton.encode(graph))).map(({name, fieldBytes}) => `${name} ${fieldBytes.join()}`).sort())
                .toEqual(GraphBytes.entries(ProjectSkeleton.graphChunk(before.buffer)).map(({name, fieldBytes}) => `${name} ${fieldBytes.join()}`).sort())
            project.editing.redo()
            expect(sum(graph)).toBe(after)
        })

        it("keeps what the missing version refers to when the project is saved and opened again", async () => {
            const {project} = await open(UUID.toString(UUID.generate()))
            const again = await Project.loadAnyVersion(env, new Uint8Array(ProjectSkeleton.encode(project.boxGraph)).slice().buffer)
            const countOf = (name: string) => again.boxGraph.boxes().filter(box => PluginBoxNames.plainOf(box.name) === name).length
            expect([countOf(Device), countOf(Lane), countOf("AudioFileBox")]).toEqual([2, 2, 1])
        })

        it("drops the boxes of a device that was deleted while its version was missing", async () => {
            const {project, first, second} = await open(UUID.toString(UUID.generate()))
            project.editing.modify(() => first.delete())
            await PluginUpdates.run(project, PluginUpdates.missingWith(second), version("2"))
            const names = project.boxGraph.boxes().map(({name}) => name).filter(name => name.startsWith(Id))
            expect(names).toEqual([version("2").boxType])
            expect(project.boxGraph.unresolvablePointers()).toEqual([])
        })

        it("leaves the project as it was when the installed one has no place for something", async () => {
            const {project, first} = await open(UUID.toString(UUID.generate()))
            const before = sum(project.boxGraph)
            for (const name of ["no lanes", "no width"]) {
                await expect(PluginUpdates.run(project, PluginUpdates.missingWith(first), version(name))).rejects.toThrow(/no (LaneBox|place)|has no/)
            }
            expect(sum(project.boxGraph)).toBe(before)
            expect(project.editing.canUndo()).toBe(false)
        })

        it("has nothing to switch to without an installed version", async () => {
            const {project, first, track} = await open(UUID.toString(UUID.generate()))
            expect(PluginUpdates.standInOf(track).isEmpty()).toBe(true)
            const added = vi.spyOn(PluginCatalogue, "added", "get").mockReturnValue([])
            expect(PluginUpdates.standInOf(first).isEmpty()).toBe(true)
            added.mockRestore()
            expect(project.boxGraph.boxes().length).toBeGreaterThan(0)
        })
    })
})
