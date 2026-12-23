import {afterEach, describe, expect, it, vi} from "vitest"
import {
    asInstanceOf,
    DefaultObservableValue,
    isDefined,
    MutableObservableOption,
    Notifier,
    Observer,
    Option,
    RuntimeNotifier,
    Terminable,
    UUID
} from "@opendaw/lib-std"
import {AudioData, ppqn, PPQN} from "@opendaw/lib-dsp"
import {AudioFileBox, NoteEventCollectionBox, NoteRegionBox, TrackBox} from "@opendaw/studio-boxes"
import {AudioRegionBoxAdapter, AudioUnitBoxAdapter, ProjectSkeleton, TrackType, TransportAnchor} from "@opendaw/studio-adapters"
import type {ProjectEnv} from "../project/ProjectEnv"
import type {EngineWorklet} from "../EngineWorklet"
import type {RecordingStart, RecordingStop} from "../Engine"
import type {RecordingSink} from "../io"
import {InputLatency} from "./InputLatency"
import type {Capture} from "./Capture"
import {RegionClipResolver} from "../ui/timeline/RegionClipResolver"

// An audio take is placed from two audio-thread reports: the engine's `recordingStart` (context time and
// playhead position at the end of the quantum recording began in) and the recording processor's
// `firstQuantumTime` (context time of the buffer's first frame). A loop wrap arrives as a transport anchor
// stamped in context time. The tests drive all of them by hand.

if (!isDefined(Reflect.get(globalThis, "AudioWorkletNode"))) {
    Reflect.set(globalThis, "AudioWorkletNode", class {})
}

const SAMPLE_RATE = 48_000

const sampleManager = () => ({
    getOrCreate: (uuid: UUID.Bytes) => ({
        get data() {return Option.None}, get peaks() {return Option.None}, get uuid() {return uuid},
        get state() {return {type: "idle"} as const}, invalidate() {}, subscribe: () => Terminable.Empty
    }), record: () => {}, invalidate: () => {}, remove: () => {}, register: () => Terminable.Empty
})

const createFakeWorklet = () => ({
    playbackTimestamp: new DefaultObservableValue(0),
    countInBeatsRemaining: new DefaultObservableValue(0),
    compensationLatency: new DefaultObservableValue(0),
    compensationExceeded: new DefaultObservableValue(false),
    position: new DefaultObservableValue<ppqn>(0),
    bpm: new DefaultObservableValue(120),
    isPlaying: new DefaultObservableValue(false),
    isRecording: new DefaultObservableValue(false),
    isCountingIn: new DefaultObservableValue(false),
    markerState: new DefaultObservableValue(null),
    cpuLoad: new DefaultObservableValue(0),
    recordingStart: new MutableObservableOption<RecordingStart>(),
    recordingStop: Option.None as Option<RecordingStop>,
    anchors: new Notifier<ReadonlyArray<TransportAnchor>>(),
    subscribeTransportAnchors(observer: Observer<ReadonlyArray<TransportAnchor>>) {return this.anchors.subscribe(observer)},
    preferences: {update: () => {}, subscribeAll: () => Terminable.Empty}
})

const createFakeRecordingWorklet = () => ({
    uuid: UUID.generate(),
    firstQuantumTime: Option.None as Option<number>,
    numberOfFrames: 0,
    limits: new Array<number>(),
    limit(count: number): void {this.limits.push(count)},
    terminate(): void {},
    setFillLength(): void {},
    saved: Option.None as Option<() => void>,
    set onSaved(callback: () => void) {this.saved = Option.wrap(callback)},
    failed: Option.None as Option<(failure: RecordingSink.Failure) => void>,
    set onFailed(callback: (failure: RecordingSink.Failure) => void) {this.failed = Option.wrap(callback)},
    get data() {return Option.None}
})

// `inputLatency` is the engine preference, not the resolved term: the provider resolves it the way
// CaptureAudio does, so `InputLatency.EqualsOutput` derives it from whichever output latency was read.
const setup = async ({outputLatency = 0.020, inputLatency = 0.010, existingTake}:
                     {outputLatency?: number, inputLatency?: number, existingTake?: string} = {}) => {
    const {Project} = await import("../project/Project")
    const {RecordAudio} = await import("./RecordAudio")
    const audioContext = {currentTime: 0, sampleRate: SAMPLE_RATE}
    let reportedOutputLatency = outputLatency
    const readLatency = () => ({
        outputLatency: reportedOutputLatency,
        inputLatency: InputLatency.resolve(InputLatency.Inherit, inputLatency, reportedOutputLatency)
    })
    const env = {
        audioContext, audioWorklets: undefined, sampleManager: sampleManager(),
        soundfontManager: undefined, sampleService: undefined, soundfontService: undefined
    } as unknown as ProjectEnv
    const skeleton = ProjectSkeleton.empty({createDefaultUser: true, createOutputMaximizer: false})
    const project = Project.fromSkeleton(env, skeleton)
    const {primaryAudioUnitBox} = skeleton.mandatoryBoxes
    const audioUnit = project.boxAdapters.adapterFor(primaryAudioUnitBox, AudioUnitBoxAdapter)
    const worklet = createFakeWorklet()
    project.engine.setWorklet(worklet as unknown as EngineWorklet)
    project.editing.modify(() => project.timelineBox.loopArea.enabled.setValue(false))
    if (isDefined(existingTake)) {
        project.editing.modify(() => {
            const {boxGraph} = project
            const trackBox = TrackBox.create(boxGraph, UUID.generate(), box => {
                box.type.setValue(TrackType.Notes)
                box.tracks.refer(primaryAudioUnitBox.tracks)
                box.target.refer(primaryAudioUnitBox)
            })
            const events = NoteEventCollectionBox.create(boxGraph, UUID.generate())
            NoteRegionBox.create(boxGraph, UUID.generate(), box => {
                box.duration.setValue(PPQN.Bar)
                box.loopDuration.setValue(PPQN.Bar)
                box.regions.refer(trackBox.regions)
                box.events.refer(events.owners)
                box.label.setValue(existingTake)
            })
        })
    }
    const recordingWorklet = createFakeRecordingWorklet()
    const sourceNode = {disconnects: 0, disconnect(): void {this.disconnects++}}
    const capture = {
        audioUnitBox: primaryAudioUnitBox,
        addRecordedRegion: () => {}
    } as unknown as Capture
    const recorder = RecordAudio.start({
        sink: Object.assign(recordingWorklet, {disconnect: () => sourceNode.disconnect()}) as unknown as RecordingSink,
        sampleManager: project.env.sampleManager,
        project,
        capture,
        readLatency
    })
    const regions = (): ReadonlyArray<AudioRegionBoxAdapter> => audioUnit.tracks.values()
        .flatMap(track => track.regions.collection.asArray())
        .filter(region => region.isAudioRegion())
    const validate = () => audioUnit.tracks.values().forEach(track => RegionClipResolver.validateTrack(track))
    const tick = (position: ppqn) => worklet.position.setValue(position)
    const record = () => worklet.isRecording.setValue(true)
    const startAt = (contextTime: number, position: ppqn) => worklet.recordingStart.wrap({contextTime, position})
    const firstQuantumAt = (contextTime: number) => recordingWorklet.firstQuantumTime = Option.wrap(contextTime)
    const deliver = (seconds: number) => recordingWorklet.numberOfFrames = Math.round(seconds * SAMPLE_RATE)
    const stop = (stopTime?: number) => {
        if (isDefined(stopTime)) {worklet.recordingStop = Option.wrap({contextTime: stopTime})}
        worklet.isRecording.setValue(false)
        project.editing.modify(() => recorder.terminate(), false)
    }
    const loop = (from: ppqn, to: ppqn) => project.editing.modify(() => {
        const {loopArea} = project.timelineBox
        loopArea.from.setValue(from)
        loopArea.to.setValue(to)
        loopArea.enabled.setValue(true)
    })
    const reportOutputLatency = (seconds: number) => reportedOutputLatency = seconds
    const terminate = () => project.editing.modify(() => recorder.terminate(), false)
    const reportStop = (stopTime: number) => worklet.recordingStop = Option.wrap({contextTime: stopTime})
    const wrapAt = (contextTime: number, position: ppqn, recording: boolean = true) =>
        worklet.anchors.notify([{kind: "jump", contextTime, position, recording}])
    return {
        project, audioContext, recordingWorklet, sourceNode, terminate, reportStop, regions, validate, tick, record, startAt, firstQuantumAt, deliver,
        stop, loop, reportOutputLatency, wrapAt
    }
}

const captureDebugLines = () => {
    const lines = new Array<string>()
    const spy = vi.spyOn(console, "debug")
        .mockImplementation((...args: ReadonlyArray<unknown>) => {lines.push(args.map(String).join(" "))})
    return {lines, restore: () => spy.mockRestore()}
}

describe("RecordAudio", () => {
    afterEach(() => {vi.useRealTimers()})

    describe("placing the first take", () => {
        it("anchors the take on the engine's recording start and the buffer's first frame", async () => {
            const {regions, tick, record, startAt, firstQuantumAt, deliver} = await setup()
            firstQuantumAt(1.0)
            startAt(1.5, PPQN.Bar)
            deliver(0.6)
            record()
            tick(PPQN.Bar + 40) // the main thread observes the transport further along
            expect(regions().length).toBe(1)
            const region = regions()[0]
            expect(region.position).toBe(PPQN.Bar)
            // half a second of buffer precedes the start, plus outputLatency and inputLatency
            expect(region.box.waveformOffset.getValue()).toBeCloseTo(0.5 + 0.020 + 0.010, 6)
        })

        it("moves a fractional start position into the offset", async () => {
            const {regions, tick, record, startAt, firstQuantumAt, deliver} = await setup()
            firstQuantumAt(1.0)
            startAt(1.5, PPQN.Bar + 0.5)
            deliver(0.6)
            record()
            tick(PPQN.Bar + 40)
            const region = regions()[0]
            expect(region.position).toBe(PPQN.Bar)
            expect(region.box.waveformOffset.getValue())
                .toBeCloseTo(0.530 - PPQN.pulsesToSeconds(0.5, 120), 6)
        })

        it("begins the take where the captured audio begins when the buffer's first frame postdates the start",
            async () => {
                const {regions, tick, record, startAt, firstQuantumAt, deliver} = await setup()
                firstQuantumAt(2.03) // 0.5 s after the start, net of the two latency terms
                startAt(1.5, PPQN.Bar)
                deliver(0.1)
                record()
                tick(PPQN.Bar + 40)
                const region = regions()[0]
                expect(region.position).toBe(PPQN.Bar + PPQN.secondsToPulses(0.5, 120))
                expect(region.box.waveformOffset.getValue()).toBeCloseTo(0.0, 6)
            })

        it("rounds a covered start that falls between pulses up to the next one and keeps the rest in the offset",
            async () => {
                const {regions, tick, record, startAt, firstQuantumAt, deliver} = await setup()
                // the first frame is 960.5 pulses late: the take cannot begin on the half pulse
                firstQuantumAt(1.5 + 0.020 + 0.010 + PPQN.pulsesToSeconds(960.5, 120))
                startAt(1.5, PPQN.Bar)
                deliver(0.1)
                record()
                tick(PPQN.Bar + 1000)
                const region = regions()[0]
                expect(region.position).toBe(PPQN.Bar + 961)
                // the audio covers the half pulse before the rounded position
                expect(region.box.waveformOffset.getValue()).toBeCloseTo(PPQN.pulsesToSeconds(0.5, 120), 8)
                expect(region.box.waveformOffset.getValue()).toBeGreaterThan(0)
            })

        it("waits for both anchors before placing the take", async () => {
            const {regions, tick, record, startAt, firstQuantumAt, deliver} = await setup()
            firstQuantumAt(1.0)
            deliver(0.6)
            record()
            tick(PPQN.Bar + 40)
            expect(regions().length).toBe(0)
            startAt(1.5, PPQN.Bar)
            tick(PPQN.Bar + 80)
            expect(regions().length).toBe(1)
            expect(regions()[0].position).toBe(PPQN.Bar)
        })

        it("reads the output latency again when the take is placed", async () => {
            const {lines, restore} = captureDebugLines()
            try {
                const {regions, tick, record, startAt, firstQuantumAt, deliver, reportOutputLatency} =
                    await setup({outputLatency: 0}) // no output has been rendered yet when recording starts
                reportOutputLatency(0.023)
                firstQuantumAt(1.0)
                startAt(1.5, PPQN.Bar)
                deliver(0.6)
                record()
                tick(PPQN.Bar + 40)
                expect(regions()[0].box.waveformOffset.getValue()).toBeCloseTo(0.5 + 0.023 + 0.010, 6)
                expect(lines.filter(line => line.includes("outputLatency=")))
                    .toEqual(["[RecordAudio] outputLatency=0.023 inputLatency=0.01"])
            } finally {
                restore()
            }
        })

        it("places with a zero output latency when the browser reports nothing better", async () => {
            const {lines, restore} = captureDebugLines()
            try {
                const {regions, tick, record, startAt, firstQuantumAt, deliver} = await setup({outputLatency: 0})
                firstQuantumAt(1.0)
                startAt(1.5, PPQN.Bar)
                deliver(0.6)
                record()
                tick(PPQN.Bar + 40)
                expect(regions()[0].box.waveformOffset.getValue()).toBeCloseTo(0.5 + 0.010, 6)
                expect(lines.filter(line => line.includes("outputLatency=")))
                    .toEqual(["[RecordAudio] outputLatency=0 inputLatency=0.01"])
            } finally {
                restore()
            }
        })

        it("resolves an input latency that equals the output latency from the read at placement", async () => {
            const {regions, tick, record, startAt, firstQuantumAt, deliver, reportOutputLatency} =
                await setup({outputLatency: 0, inputLatency: InputLatency.EqualsOutput})
            reportOutputLatency(0.023)
            firstQuantumAt(1.0)
            startAt(1.5, PPQN.Bar)
            deliver(0.6)
            record()
            tick(PPQN.Bar + 40)
            // both terms follow the placement read, not the 0 the context reported while starting
            expect(regions()[0].box.waveformOffset.getValue()).toBeCloseTo(0.5 + 0.023 + 0.023, 6)
        })

        it("carries the output latency read at placement into the takes a loop wrap opens", async () => {
            const {regions, tick, record, startAt, firstQuantumAt, deliver, loop, reportOutputLatency, wrapAt} =
                await setup({outputLatency: 0})
            loop(0, PPQN.Bar) // 2 s at 120 bpm
            reportOutputLatency(0.023)
            firstQuantumAt(1.0)
            startAt(1.5, 0)
            deliver(0.6)
            record()
            tick(40)
            deliver(2.4)
            tick(PPQN.Bar - 40)
            wrapAt(3.5, 0) // the wrap closes take 1 at the loop end and opens take 2
            tick(20)
            expect(regions().length).toBe(2)
            expect(regions().map(region => region.box.waveformOffset.getValue()))
                .toEqual([expect.closeTo(0.533, 6), expect.closeTo(2.533, 6)])
        })

        it("never places a take without the engine's start report and drops the file at the stop", async () => {
            const {project, regions, recordingWorklet, tick, record, firstQuantumAt, deliver, stop} = await setup()
            firstQuantumAt(1.0)
            deliver(0.6)
            record()
            tick(PPQN.Bar + 40)
            deliver(1.6)
            tick(PPQN.Bar * 2)
            expect(regions().length).toBe(0)
            stop()
            expect(recordingWorklet.limits).toEqual([])
            expect(project.boxGraph.findBox(recordingWorklet.uuid).isEmpty()).toBe(true)
        })

        it("places the take as soon as the start report arrives, without waiting for a position update", async () => {
            const {regions, record, startAt, firstQuantumAt, deliver} = await setup()
            firstQuantumAt(1.0)
            deliver(0.6)
            record()
            startAt(1.5, PPQN.Bar)
            expect(regions().map(region => region.position)).toEqual([PPQN.Bar])
        })
    })

    describe("loop takes", () => {
        it("ends every take at the engine's wrap even when no position update runs in between", async () => {
            const {regions, tick, record, startAt, firstQuantumAt, deliver, loop, wrapAt} = await setup()
            loop(0, PPQN.Bar) // 2 s at 120 bpm
            firstQuantumAt(1.0)
            startAt(1.5, 0)
            deliver(0.6)
            record()
            tick(40)
            // a hidden tab runs no animation frame: three wraps arrive back to back
            wrapAt(3.5, 0)
            wrapAt(5.5, 0)
            wrapAt(7.5, 0)
            expect(regions().map(region => region.box.label.getValue())).toEqual(["Take 1", "Take 2", "Take 3", "Take 4"])
            expect(regions().map(region => region.box.waveformOffset.getValue()))
                .toEqual([0.53, 2.53, 4.53, 6.53].map(value => expect.closeTo(value, 6)))
            expect(regions().slice(0, 3).map(region => region.box.duration.getValue()))
                .toEqual([2.0, 2.0, 2.0].map(value => expect.closeTo(value, 6)))
        })

        it("takes the length a wrap stamps even if it differs from the tempo map", async () => {
            const {regions, tick, record, startAt, firstQuantumAt, deliver, loop, wrapAt} = await setup()
            loop(0, PPQN.Bar)
            firstQuantumAt(1.0)
            startAt(1.5, 0)
            deliver(0.6)
            record()
            tick(40)
            wrapAt(3.5 + 45 / SAMPLE_RATE, 0) // the engine rendered the lap in whole samples
            expect(regions()[0].box.duration.getValue()).toBeCloseTo(2.0 + 45 / SAMPLE_RATE, 6)
        })

        it("starts the next take where the engine jumped to", async () => {
            const {regions, tick, record, startAt, firstQuantumAt, deliver, loop, wrapAt} = await setup()
            loop(PPQN.Bar, PPQN.Bar * 2)
            firstQuantumAt(1.0)
            startAt(1.5, PPQN.Bar)
            deliver(0.6)
            record()
            tick(PPQN.Bar + 40)
            wrapAt(3.5, PPQN.Bar)
            expect(regions().map(region => region.position)).toEqual([PPQN.Bar, PPQN.Bar])
        })

        it("keeps one take when the loop takes are off", async () => {
            const {project, regions, tick, record, startAt, firstQuantumAt, deliver, loop, wrapAt} = await setup()
            project.engine.preferences.settings.recording.allowTakes = false
            loop(0, PPQN.Bar)
            firstQuantumAt(1.0)
            startAt(1.5, 0)
            deliver(0.6)
            record()
            tick(40)
            wrapAt(3.5, 0)
            expect(regions().length).toBe(1)
            project.engine.preferences.settings.recording.allowTakes = true
        })

        it("ignores the seek in the quantum the recording started in", async () => {
            const {regions, tick, record, startAt, firstQuantumAt, deliver, loop, wrapAt} = await setup()
            loop(0, PPQN.Bar)
            firstQuantumAt(1.0)
            record()
            // the engine flags the quantum's first block discontinuous after a seek, the start is its end
            wrapAt(1.5 - 128 / SAMPLE_RATE, 0)
            startAt(1.5, 5)
            deliver(0.6)
            tick(40)
            expect(regions().map(region => region.position)).toEqual([5])
            wrapAt(3.5, 0)
            expect(regions().length).toBe(2)
        })

        it("ignores a jump the engine did not record", async () => {
            const {regions, tick, record, startAt, firstQuantumAt, deliver, loop, wrapAt} = await setup()
            loop(0, PPQN.Bar)
            firstQuantumAt(1.0)
            startAt(1.5, 0)
            deliver(0.6)
            record()
            tick(40)
            wrapAt(3.5, 0, false)
            expect(regions().length).toBe(1)
        })

        it("splits at a wrap that arrived before the buffer's first frame was known", async () => {
            const {regions, tick, record, startAt, firstQuantumAt, deliver, loop, wrapAt} = await setup()
            loop(0, PPQN.Bar)
            startAt(1.5, 0)
            record()
            tick(40)
            wrapAt(3.5, 0)
            expect(regions().length).toBe(0)
            firstQuantumAt(1.0)
            deliver(2.6)
            tick(60)
            expect(regions().map(region => region.box.waveformOffset.getValue()))
                .toEqual([0.53, 2.53].map(value => expect.closeTo(value, 6)))
        })
    })

    describe("take labels", () => {
        it("numbers the take after the takes already on the audio unit", async () => {
            const {regions, tick, record, startAt, firstQuantumAt, deliver} = await setup({existingTake: "Take 3"})
            firstQuantumAt(1.0)
            startAt(1.5, PPQN.Bar)
            deliver(0.6)
            record()
            tick(PPQN.Bar + 40)
            expect(regions().map(region => region.box.label.getValue())).toEqual(["Take 4"])
        })
    })

    describe("stopping", () => {
        it("runs the take to the last frame the ring delivered and keeps every frame", async () => {
            const {regions, recordingWorklet, tick, record, startAt, firstQuantumAt, deliver, stop} = await setup()
            firstQuantumAt(1.0)
            startAt(1.5, 0)
            deliver(0.6)
            record()
            tick(40)
            deliver(4.53) // the live duration becomes 4.53 - 0.53 = 4.0 s
            tick(PPQN.Bar * 2)
            deliver(4.56) // chunks keep arriving between the last position tick and the stop
            stop()
            expect(regions().length).toBe(1)
            expect(regions()[0].box.duration.getValue()).toBeCloseTo(4.56 - 0.53, 5)
            expect(recordingWorklet.limits).toEqual([Math.round(4.56 * SAMPLE_RATE)])
        })

        it("keeps the input still in flight when the engine stopped", async () => {
            const {regions, recordingWorklet, sourceNode, tick, record, startAt, firstQuantumAt, deliver, stop} =
                await setup()
            firstQuantumAt(1.0)
            startAt(1.5, 0)
            deliver(0.6)
            record()
            tick(40)
            deliver(4.5)
            // the engine stopped at 5.5 s: the buffer holds the input up to 5.5 s plus both latency terms
            stop(5.5)
            const stopFrames = Math.round((5.5 - 1.0 + 0.030) * SAMPLE_RATE)
            expect(recordingWorklet.limits).toEqual([stopFrames])
            expect(regions()[0].box.duration.getValue()).toBeCloseTo(4.0, 5)
            expect(sourceNode.disconnects).toBe(0)
            recordingWorklet.saved.unwrap()()
            expect(sourceNode.disconnects).toBe(1)
        })

        it("keeps the input in flight at a stop that arrived before the main thread read the flag", async () => {
            const {regions, recordingWorklet, tick, record, startAt, firstQuantumAt, deliver, terminate, reportStop} =
                await setup()
            firstQuantumAt(1.0)
            startAt(1.5, 0)
            deliver(0.6)
            record()
            tick(40)
            deliver(4.5)
            reportStop(5.5) // the engine's stop anchor, the flag still reads recording
            terminate()
            expect(recordingWorklet.limits).toEqual([Math.round((5.5 - 1.0 + 0.030) * SAMPLE_RATE)])
            expect(regions()[0].box.duration.getValue()).toBeCloseTo(4.0, 5)
        })

        it("cuts a take the ring delivered past the stop at the stop", async () => {
            const {regions, recordingWorklet, tick, record, startAt, firstQuantumAt, deliver, stop} = await setup()
            firstQuantumAt(1.0)
            startAt(1.5, 0)
            deliver(0.6)
            record()
            tick(40)
            deliver(4.6)
            stop(5.5)
            expect(recordingWorklet.limits).toEqual([Math.round(4.53 * SAMPLE_RATE)])
            expect(regions()[0].box.duration.getValue()).toBeCloseTo(4.0, 5)
        })

        it("ends the take at the delivered frames once the input tail never arrives", async () => {
            vi.useFakeTimers()
            const {regions, recordingWorklet, sourceNode, tick, record, startAt, firstQuantumAt, deliver, stop} =
                await setup()
            firstQuantumAt(1.0)
            startAt(1.5, 0)
            deliver(0.6)
            record()
            tick(40)
            deliver(4.5)
            stop(5.5)
            vi.advanceTimersByTime(900)
            expect(recordingWorklet.limits).toEqual([Math.round(4.53 * SAMPLE_RATE)])
            vi.advanceTimersByTime(200)
            expect(recordingWorklet.limits).toEqual([Math.round(4.53 * SAMPLE_RATE), Math.round(4.5 * SAMPLE_RATE)])
            expect(regions()[0].box.duration.getValue()).toBeCloseTo(4.5 - 0.53, 5)
            expect(sourceNode.disconnects).toBe(0)
        })

        it("does not wait for the tail once it arrived", async () => {
            vi.useFakeTimers()
            const {recordingWorklet, tick, record, startAt, firstQuantumAt, deliver, stop} = await setup()
            firstQuantumAt(1.0)
            startAt(1.5, 0)
            deliver(0.6)
            record()
            tick(40)
            deliver(4.5)
            stop(5.5)
            deliver(4.53)
            vi.advanceTimersByTime(2000)
            expect(recordingWorklet.limits).toEqual([Math.round(4.53 * SAMPLE_RATE)])
        })

        it("removes the take, tells the user and reports it when not one frame arrived (live error 1450)", async () => {
            vi.useFakeTimers()
            const info = vi.spyOn(RuntimeNotifier, "info").mockResolvedValue()
            const warn = vi.spyOn(console, "warn").mockImplementation(() => {})
            const {project, regions, recordingWorklet, sourceNode, tick, record, startAt, firstQuantumAt, stop} =
                await setup()
            firstQuantumAt(1.0)
            startAt(1.5, 0)
            record()
            tick(40)
            expect(regions().length).toBe(1)
            stop(5.5)
            vi.advanceTimersByTime(4000)
            expect(info).not.toHaveBeenCalled()
            vi.advanceTimersByTime(3000)
            expect(regions().length).toBe(0)
            expect(project.boxGraph.findBox(recordingWorklet.uuid).isEmpty()).toBe(true)
            expect(sourceNode.disconnects).toBe(1)
            expect(info).toHaveBeenCalledOnce()
            expect(info.mock.calls[0][0]).toMatchObject({headline: "Recording Not Saved"})
            // the worklet rejects on a limit without frames, which is what reaches the live errors
            expect(recordingWorklet.limits).toEqual([Math.round(4.53 * SAMPLE_RATE), 0])
            info.mockRestore()
            warn.mockRestore()
        })

        it("keeps the take once the tail arrived and the worklet saved and released its chunks (#483)", async () => {
            vi.useFakeTimers()
            const {project, regions, recordingWorklet, tick, record, startAt, firstQuantumAt, deliver, stop} =
                await setup()
            firstQuantumAt(1.0)
            startAt(1.5, 0)
            deliver(0.6)
            record()
            tick(40)
            deliver(4.5)
            stop(5.5)
            // the tail reaches the limit: RecordingWorklet saves, then clears its chunks so numberOfFrames reads 0
            deliver(4.53)
            recordingWorklet.saved.unwrap()()
            recordingWorklet.numberOfFrames = 0
            vi.advanceTimersByTime(2000)
            expect(regions().length).toBe(1)
            expect(regions()[0].box.duration.getValue()).toBeCloseTo(4.0, 5)
            expect(recordingWorklet.limits).toEqual([Math.round(4.53 * SAMPLE_RATE)])
            const fileBox = asInstanceOf(project.boxGraph.findBox(recordingWorklet.uuid).unwrap("fileBox"), AudioFileBox)
            expect(fileBox.endInSeconds.getValue()).toBeCloseTo(4.53, 5)
        })

        it("ignores an earlier recording's stop when the take ends while the engine still records", async () => {
            const {regions, recordingWorklet, sourceNode, tick, record, startAt, firstQuantumAt, deliver, terminate,
                reportStop} = await setup()
            reportStop(0.5)
            firstQuantumAt(1.0)
            startAt(1.5, 0)
            deliver(0.6)
            record()
            tick(40)
            deliver(4.56)
            terminate()
            expect(recordingWorklet.limits).toEqual([Math.round(4.56 * SAMPLE_RATE)])
            expect(regions()[0].box.duration.getValue()).toBeCloseTo(4.56 - 0.53, 5)
            expect(sourceNode.disconnects).toBe(0)
        })

        it("removes the recording, its takes and its file when it could not be stored, and offers the take as a download", async () => {
            vi.useFakeTimers()
            const approve = vi.spyOn(RuntimeNotifier, "approve").mockResolvedValue(false)
            vi.spyOn(console, "warn").mockImplementation(() => {})
            const {project, regions, recordingWorklet, sourceNode, tick, record, startAt, firstQuantumAt, deliver, stop} =
                await setup()
            firstQuantumAt(1.0)
            startAt(1.5, 0)
            deliver(0.6)
            record()
            tick(40)
            deliver(4.5)
            stop(4.5)
            expect(regions().length).toBe(1)
            const error = new DOMException("No space available for this operation", "QuotaExceededError")
            const fileName = project.boxGraph.findBox<AudioFileBox>(recordingWorklet.uuid).unwrap().fileName.getValue()
            recordingWorklet.failed.unwrap("onFailed")({error, audio: AudioData.create(48000, 128, 1)})
            expect(regions().length).toBe(0)
            expect(project.boxGraph.findBox(recordingWorklet.uuid).isEmpty()).toBe(true)
            expect(sourceNode.disconnects).toBe(1)
            expect(approve).toHaveBeenCalledOnce()
            expect(approve.mock.calls[0][0]).toMatchObject({headline: "Recording Not Saved", approveText: "Download WAV"})
            expect(approve.mock.calls[0][0].message).toContain(`'${fileName}'`)
            expect(fileName.startsWith("Recording-")).toBe(true)
            vi.advanceTimersByTime(2000)
            approve.mockRestore()
        })

        it("aborts a recording whose only take never grew past zero and removes its file box", async () => {
            const {project, regions, validate, recordingWorklet, tick, record, startAt, firstQuantumAt, deliver, stop} =
                await setup()
            firstQuantumAt(1.0)
            startAt(1.5, 0)
            deliver(0.3) // less than the 0.53 s the take's window begins at
            record()
            tick(40)
            expect(regions().length).toBe(1)
            expect(regions()[0].duration).toBeGreaterThan(0)
            expect(() => validate()).not.toThrow()
            expect(project.boxGraph.findBox(recordingWorklet.uuid).nonEmpty()).toBe(true)
            stop()
            expect(regions().length).toBe(0)
            expect(recordingWorklet.limits).toEqual([])
            expect(project.boxGraph.findBox(recordingWorklet.uuid).isEmpty()).toBe(true)
        })

        it("finalizes the earlier takes when the stop drops a take that never grew past zero", async () => {
            const {regions, validate, recordingWorklet, tick, record, startAt, firstQuantumAt, deliver, stop, loop, wrapAt} =
                await setup()
            loop(0, PPQN.Bar) // 2 s at 120 bpm
            firstQuantumAt(1.0)
            startAt(1.5, 0)
            deliver(0.6)
            record()
            tick(40)
            deliver(2.4)
            tick(PPQN.Bar - 40)
            // the wrap closes take 1 at the loop end and opens take 2, whose window starts 0.53 + 2 s
            // into the buffer, ahead of what the ring has delivered so far. The live take still holds a
            // positive placeholder duration (#1129: a zero-duration region trips validateTrack on any edit)
            wrapAt(3.5, 0)
            tick(20)
            expect(regions().length).toBe(2)
            expect(regions().map(region => region.box.duration.getValue() > 0)).toEqual([true, true])
            expect(() => validate()).not.toThrow()
            stop()
            expect(regions().length).toBe(1)
            expect(recordingWorklet.limits).toEqual([recordingWorklet.numberOfFrames])
        })
    })
})
