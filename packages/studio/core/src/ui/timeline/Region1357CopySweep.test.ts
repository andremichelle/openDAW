import {describe, expect, it, vi} from "vitest"
import {isDefined, Option, Terminable, tryCatch, UUID} from "@opendaw/lib-std"
import {PPQN, ppqn, TimeBase} from "@opendaw/lib-dsp"
import {
    AnyLoopableRegionBoxAdapter,
    AnyRegionBoxAdapter,
    ProjectSkeleton,
    TrackBoxAdapter,
    TrackType
} from "@opendaw/studio-adapters"
import {
    AudioFileBox,
    AudioRegionBox,
    NoteEventCollectionBox,
    NoteRegionBox,
    TrackBox,
    ValueEventCollectionBox
} from "@opendaw/studio-boxes"
import {RegionModifyStrategies, RegionModifyStrategy} from "./RegionModifyStrategies"
import {RegionClipResolver} from "./RegionClipResolver"
import type {ProjectEnv} from "../../project/ProjectEnv"

// Live errors 1357 to 1359: "duration(0) must be positive" / "duration(-57600) must be positive" after a
// Ctrl-drag copy of selected regions (RegionMoveModifier copy: true) in clip mode. This sweeps layouts of several
// regions, selections and copy deltas, mirroring RegionMoveModifier.approve with copy = true.

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

const createSampleManager = () => ({
    getOrCreate: (uuid: UUID.Bytes) => ({
        get data() {return Option.None},
        get peaks() {return Option.None},
        get uuid() {return uuid},
        get state() {return {type: "idle"} as const},
        invalidate() {},
        subscribe: () => Terminable.Empty
    }),
    record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
})

const createEnv = (): ProjectEnv => ({
    audioContext: undefined, audioWorklets: undefined, sampleManager: createSampleManager(),
    soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
}) as unknown as ProjectEnv

const makeCopyStrategy = (deltaPosition: ppqn): RegionModifyStrategies => ({
    showOrigin: () => true,
    selectedModifyStrategy: (): RegionModifyStrategy => ({
        translateTrackIndex: (index) => index,
        readPosition: (region) => region.position + deltaPosition,
        readComplete: (region) => region.resolveComplete(region.position + deltaPosition),
        readMirror: () => false,
        readLoopOffset: (region) => (region as AnyLoopableRegionBoxAdapter).loopOffset,
        readLoopDuration: (region) => (region as AnyLoopableRegionBoxAdapter).resolveLoopDuration(region.position + deltaPosition),
        iterateRange: (regions, from, to) => regions.iterateRange(from - deltaPosition, to - deltaPosition)
    }),
    unselectedModifyStrategy: () => RegionModifyStrategy.Identity
})

type Kind = "note" | "musical" | "seconds"
type Span = { kind: Kind, position: number, duration: number, loopDuration: number, loopOffset: number }

const buildProject = async (layout: ReadonlyArray<Span>, bpm: number = 120) => {
    const {Project} = await import("../../project/Project")
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox, timelineBox}} = skeleton
    boxGraph.beginTransaction()
    timelineBox.bpm.setValue(bpm)
    const audio = layout.some(({kind}) => kind !== "note")
    const trackBox = TrackBox.create(boxGraph, UUID.generate(), box => {
        box.type.setValue(audio ? TrackType.Audio : TrackType.Notes)
        box.tracks.refer(primaryAudioUnitBox.tracks)
        box.target.refer(primaryAudioUnitBox)
    })
    const fileBox = audio ? AudioFileBox.create(boxGraph, UUID.generate(), box => box.endInSeconds.setValue(600)) : null
    layout.forEach(({kind, position, duration, loopDuration, loopOffset}) => {
        if (kind === "note") {
            const events = NoteEventCollectionBox.create(boxGraph, UUID.generate())
            NoteRegionBox.create(boxGraph, UUID.generate(), box => {
                box.position.setValue(position)
                box.duration.setValue(duration)
                box.loopDuration.setValue(loopDuration)
                box.loopOffset.setValue(loopOffset)
                box.regions.refer(trackBox.regions)
                box.events.refer(events.owners)
            })
        } else {
            const toBase = (pulses: number) => kind === "seconds" ? PPQN.pulsesToSeconds(pulses, bpm) : pulses
            const events = ValueEventCollectionBox.create(boxGraph, UUID.generate())
            AudioRegionBox.create(boxGraph, UUID.generate(), box => {
                box.timeBase.setValue(kind === "seconds" ? TimeBase.Seconds : TimeBase.Musical)
                box.position.setValue(position)
                box.duration.setValue(toBase(duration))
                box.loopDuration.setValue(toBase(loopDuration))
                box.loopOffset.setValue(toBase(loopOffset))
                box.regions.refer(trackBox.regions)
                if (isDefined(fileBox)) {box.file.refer(fileBox)}
                box.events.refer(events.owners)
            })
        }
    })
    boxGraph.endTransaction()
    const project = Project.fromSkeleton(createEnv(), skeleton)
    const trackAdapter = project.boxAdapters.adapterFor(trackBox, TrackBoxAdapter)
    return {project, trackAdapter}
}

const describeTrack = (track: TrackBoxAdapter): string => track.regions.collection.asArray()
    .map(region => `[${region.position}..${region.complete}]`).join(" ")

const runCopy = async (layout: ReadonlyArray<Span>, selected: ReadonlyArray<number>, delta: ppqn,
                       bpm: number = 120): Promise<Option<string>> => {
    const {project, trackAdapter} = await buildProject(layout, bpm)
    const regions: ReadonlyArray<AnyRegionBoxAdapter> = trackAdapter.regions.collection.asArray()
    const originals = selected.map(index => regions[index]).filter(isDefined)
    originals.forEach(region => region.onSelected())
    const attempt = tryCatch(() =>
        project.overlapResolver.apply([trackAdapter], originals, makeCopyStrategy(delta), 0, () => {
            originals.forEach(original => original.copyTo({
                position: original.position + delta,
                target: trackAdapter.box.regions,
                consolidate: true
            }))
        }))
    const after = describeTrack(trackAdapter)
    project.terminate()
    return attempt.status === "failure"
        ? Option.wrap(`${String((attempt.error as Error)?.message ?? attempt.error)} -> ${after}`)
        : Option.None
}

// deterministic pseudo random numbers, so a failure names a reproducible layout
const createRandom = (seed: number) => {
    let state = seed >>> 0
    return (): number => {
        state = (Math.imul(state, 1664525) + 1013904223) >>> 0
        return state / 0x100000000
    }
}

const generateLayout = (random: () => number): ReadonlyArray<Span> => {
    const audio = random() < 0.6
    const count = 2 + Math.floor(random() * 5)
    const spans: Array<Span> = []
    let position = Math.floor(random() * 4) * 960
    for (let i = 0; i < count; i++) {
        const kind: Kind = !audio ? "note" : random() < 0.5 ? "seconds" : "musical"
        const duration = kind === "seconds"
            ? 100 + Math.floor(random() * 7680)
            : (1 + Math.floor(random() * 16)) * 960
        const looped = kind !== "seconds" && random() < 0.4
        const loopDuration = looped ? (1 + Math.floor(random() * 4)) * 960 : duration
        const loopOffset = looped && random() < 0.5 ? Math.floor(random() * (loopDuration / 480)) * 480 : 0
        spans.push({kind, position, duration, loopDuration, loopOffset})
        position += Math.ceil(duration / 960) * 960 + (random() < 0.5 ? 0 : Math.floor(random() * 8) * 960)
    }
    return spans
}

// the trials are drawn up front from one random stream and run in chunks, a test that runs long without a break
// makes vitest's worker time out under load
const chunk = <T>(items: ReadonlyArray<T>, size: number): Array<{from: number, to: number, items: ReadonlyArray<T>}> =>
    Array.from({length: Math.ceil(items.length / size)}, (_, index) =>
        ({from: index * size + 1, to: Math.min(items.length, (index + 1) * size), items: items.slice(index * size, (index + 1) * size)}))

describe("clip resolver keeps every region valid when selected regions are copied (1357 sweep)", () => {
    const random = createRandom(1357)
    const trials = Array.from({length: 1500}, () => {
        const layout = generateLayout(random)
        const selected = layout.map((_, index) => index).filter(() => random() < 0.6)
        return {layout, selected}
    })
    const deltas: ReadonlyArray<ppqn> = [-30720, -15360, -3840, -1920, 960, 1920, 2880, 3840, 7680, 15360, 30720]
    it.each(chunk(trials, 150))("sweeps layouts, selections and copy deltas (trials $from to $to)", async ({items}) => {
        const failures: Array<string> = []
        for (const {layout, selected} of items) {
            if (failures.length >= 10) {break}
            if (selected.length === 0) {continue}
            for (const delta of deltas) {
                if (layout[selected[0]].position + delta < 0) {continue}
                const result = await runCopy(layout, selected, delta)
                result.ifSome(message => failures.push(
                    `layout ${JSON.stringify(layout)} selected ${JSON.stringify(selected)} delta ${delta}: ${message}`))
            }
        }
        expect(failures, failures.join("\n")).toEqual([])
    }, 120_000)
})

// Live errors 1360 and 1361: tempo 75, a track of one-shot seconds regions (351.89 ppqn, 0.2932 s) and a musical
// float32 copy of one of them (351.89117431640625), copied 720 to the right at 120000, then 720 to the left at 120720.
// The logged track ends at 108960 (the log line is cut), so the neighbours of the copy are swept.
describe("clip resolver keeps every region valid for the 1360/1361 layout", () => {
    const bpm = 75
    const seconds = (position: number, duration: number): Span =>
        ({kind: "seconds", position, duration, loopDuration: duration, loopOffset: 0})
    const shot = 351.89116001130606
    const musicalShot = 351.89117431640625
    const logged: ReadonlyArray<Span> = [
        seconds(91680, 479.99993562701275), seconds(92160, shot), seconds(93600, shot), seconds(95040, shot),
        seconds(96960, shot), seconds(98400, shot), seconds(100800, 319.9999809265282), seconds(101120, 319.9999809265282),
        seconds(101440, shot), seconds(102720, shot), seconds(104640, shot), seconds(106080, shot),
        seconds(107040, 479.99993562701275), seconds(107520, shot), seconds(108960, shot)
    ]
    const musical = (position: number): Span =>
        ({kind: "musical", position, duration: musicalShot, loopDuration: musicalShot, loopOffset: 0})
    const random = createRandom(1361)
    const durations: ReadonlyArray<number> = [shot, 480.0000071525865, 479.99993562701275, 319.9999809265282]
    const trials = Array.from({length: 400}, () => {
        const sources: ReadonlyArray<number> = random() < 0.5 ? [120000] : [120000, 120720]
        const positions = new Set<number>(sources)
        const count = Math.floor(random() * 6)
        for (let i = 0; i < count; i++) {positions.add(119040 + Math.floor(random() * 14) * 240)}
        const neighbours: ReadonlyArray<Span> = Array.from(positions)
            .filter(position => !sources.includes(position))
            .map(position => random() < 0.8
                ? seconds(position, durations[Math.floor(random() * durations.length)])
                : musical(position))
        const layout = [...logged, ...sources.map(musical), ...neighbours]
            .toSorted((left, right) => left.position - right.position)
        return {sources, layout}
    })
    it.each(chunk(trials, 50))("sweeps the neighbours of the copied region (trials $from to $to)", async ({items}) => {
        const failures: Array<string> = []
        for (const {sources, layout} of items) {
            if (failures.length >= 10) {break}
            const {project, trackAdapter} = await buildProject(layout, bpm)
            const valid = tryCatch(() => RegionClipResolver.validateTrack(trackAdapter)).status === "success"
            project.terminate()
            if (!valid) {continue}
            for (const source of sources) {
                const selected = [layout.findIndex(span => span.position === source)]
                for (const delta of [-960, -720, -480, -240, 240, 480, 720, 960]) {
                    const result = await runCopy(layout, selected, delta, bpm)
                    result.ifSome(message => failures.push(
                        `layout ${JSON.stringify(layout.slice(logged.length))} source ${source} delta ${delta}: ${message}`))
                }
            }
        }
        expect(failures, failures.join("\n")).toEqual([])
    }, 120_000)
})

describe("an invalid track after a clip edit logs the layout before and after (1357 diagnostics)", () => {
    it("logs regions-duration and regions-before, then rethrows", async () => {
        const debug = vi.spyOn(console, "debug").mockImplementation(() => {})
        const layout: ReadonlyArray<Span> = [
            {kind: "note", position: 0, duration: 1920, loopDuration: 1920, loopOffset: 0},
            {kind: "note", position: 3840, duration: 1920, loopDuration: 1920, loopOffset: 0}
        ]
        const {project, trackAdapter} = await buildProject(layout)
        const [first, second] = trackAdapter.regions.collection.asArray()
        first.onSelected()
        const attempt = tryCatch(() => project.overlapResolver.apply([trackAdapter], [first], makeCopyStrategy(960), 0,
            () => {second.box.duration.setValue(0)}))
        expect(attempt.status).toBe("failure")
        const labels = debug.mock.calls.map(([label]) => label)
        expect(labels).toContain("regions-duration")
        const tempo = debug.mock.calls.find(([label]) => label === "regions-duration-tempo")?.[1]
        expect(tempo).toMatchObject({bpm: project.timelineBox.bpm.getValue(), tempoEvents: 0})
        expect(tempo?.secondsOfBar).toBeGreaterThan(0)
        expect(labels).toContain("regions-before")
        expect(labels).toContain("regions-before-track")
        project.terminate()
        debug.mockRestore()
    })
})
