import css from "./AudioNoteEditor.sass?inline"
import {Dragging, Events, Html} from "@opendaw/lib-dom"
import {clamp, isNotNull, isNull, Lifecycle, Nullable, Option, Terminator, UUID} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {MidiKeys, PPQN} from "@opendaw/lib-dsp"
import {AudioNoteBox} from "@opendaw/studio-boxes"
import {AudioNoteBoxAdapter, AudioSignalsmithBoxAdapter} from "@opendaw/studio-adapters"
import {AudioNoteDetection, CanvasPainter, ContextMenu, MenuItem, Project, TimelineRange} from "@opendaw/studio-core"
import {AudioEventOwnerReader} from "@/ui/timeline/editors/EventOwnerReader"
import {Snapping} from "@/ui/timeline/Snapping"
import {WheelScaling} from "@/ui/timeline/WheelScaling"
import {TransientMarkerUtils} from "@/ui/timeline/editors/audio/TransientMarkerUtils"

const className = Html.adoptStyleSheet(css, "AudioNoteEditor")

const PITCH_RANGE = 12.0 // semitones above and below the centre line
const NOTE_HEIGHT = 8
const EDGE_WIDTH = 4 // pixels at each end of a note that resize it
const MIN_DURATION = 0.010 // seconds

type Construct = {
    lifecycle: Lifecycle
    project: Project
    range: TimelineRange
    snapping: Snapping
    reader: AudioEventOwnerReader
}

export const AudioNoteEditor = ({lifecycle, project, range, snapping, reader}: Construct) => {
    const {audioContent} = reader
    const {observableOptPlayMode, waveformOffset} = audioContent
    return (
        <div className={className} onInit={element =>
            lifecycle.own(observableOptPlayMode.catchupAndSubscribe(() =>
                element.classList.toggle("no-content", audioContent.asPlayModeSignalsmith.isEmpty())))}>
            <canvas tabIndex={-1}
                    onInit={canvas => {
                        const secondsToX = (seconds: number, {warpMarkers}: AudioSignalsmithBoxAdapter): number =>
                            range.unitToX(reader.offset + TransientMarkerUtils
                                .secondsToUnits(seconds - waveformOffset.getValue(), warpMarkers))
                        const pitchToY = (pitch: number, height: number): number =>
                            height * 0.5 - clamp(pitch / PITCH_RANGE, -1.0, 1.0) * (height - NOTE_HEIGHT) * 0.5
                        const capture = (playMode: AudioSignalsmithBoxAdapter,
                                         event: Dragging.Event): Nullable<AudioNoteBoxAdapter> => {
                            const rect = canvas.getBoundingClientRect()
                            const x = event.clientX - rect.left
                            const y = event.clientY - rect.top
                            return playMode.notes.find(note => x >= secondsToX(note.position, playMode)
                                && x <= secondsToX(note.complete, playMode)
                                && Math.abs(y - pitchToY(note.pitch, rect.height)) <= NOTE_HEIGHT) ?? null
                        }
                        const {requestUpdate} = lifecycle.own(new CanvasPainter(canvas, painter => {
                            const {context, actualWidth, actualHeight, devicePixelRatio} = painter
                            const optPlayMode = audioContent.asPlayModeSignalsmith
                            if (optPlayMode.isEmpty()) {return}
                            const playMode = optPlayMode.unwrap()
                            context.fillStyle = `hsla(${reader.hue}, 60%, 60%, 0.2)`
                            context.fillRect(0, Math.floor(actualHeight * 0.5), actualWidth, 1)
                            context.font = `${9 * devicePixelRatio}px sans-serif`
                            context.textBaseline = "middle"
                            for (const note of playMode.notes) {
                                const x0 = secondsToX(note.position, playMode) * devicePixelRatio
                                const x1 = secondsToX(note.complete, playMode) * devicePixelRatio
                                const y = pitchToY(note.pitch, actualHeight / devicePixelRatio) * devicePixelRatio
                                const height = NOTE_HEIGHT * devicePixelRatio
                                context.fillStyle = `hsl(${reader.hue}, 60%, 50%)`
                                context.fillRect(x0, y - height * 0.5, Math.max(x1 - x0, devicePixelRatio), height)
                                context.fillStyle = `hsl(${reader.hue}, 60%, 80%)`
                                const offset = `${note.pitch > 0.0 ? "+" : ""}${note.pitch.toFixed(2)}`
                                context.fillText(note.detected > 0.0
                                    ? `${MidiKeys.toFullString(Math.round(note.detected))} ${offset}`
                                    : offset, x0, y - height * 1.25)
                            }
                        }))
                        const playModeLifecycle = lifecycle.own(new Terminator())
                        lifecycle.ownAll(
                            WheelScaling.install(canvas, range),
                            range.subscribe(requestUpdate),
                            reader.subscribeChange(requestUpdate),
                            observableOptPlayMode.catchupAndSubscribe(() => {
                                playModeLifecycle.terminate()
                                requestUpdate()
                                audioContent.asPlayModeSignalsmith.ifSome(playMode => playModeLifecycle.ownAll(
                                    playMode.subscribe(requestUpdate),
                                    ContextMenu.subscribe(canvas, collector => collector.addItems(
                                        MenuItem.default({label: "Detect notes"}).setTriggerProcedure(async () => {
                                            const {frames, sampleRate} = await audioContent.file.audioData
                                            const detected = AudioNoteDetection.detect(frames[0], sampleRate)
                                            project.editing.modify(() => {
                                                playMode.notes.slice().forEach(note => note.box.delete())
                                                detected.forEach(note =>
                                                    AudioNoteBox.create(project.boxGraph, UUID.generate(), box => {
                                                        box.owner.refer(playMode.box.notes)
                                                        box.position.setValue(note.position)
                                                        box.duration.setValue(note.duration)
                                                        box.detected.setValue(note.detected)
                                                    }))
                                            })
                                        }),
                                        MenuItem.default({
                                            label: "Correct pitch",
                                            selectable: playMode.notes.some(note => note.detected > 0.0)
                                        }).setTriggerProcedure(() => project.editing.modify(() => playMode.notes
                                            .filter(note => note.detected > 0.0)
                                            .forEach(note => note.box.pitch
                                                .setValue(Math.round(note.detected) - note.detected)))))),
                                    Events.subscribeDblDwn(canvas, event => {
                                        const note = capture(playMode, event)
                                        if (isNotNull(note)) {
                                            project.editing.modify(() => note.box.delete())
                                            return
                                        }
                                        const {warpMarkers} = playMode
                                        const x = event.clientX - canvas.getBoundingClientRect().left
                                        const from = snapping.xToUnitFloor(x) - reader.offset
                                        const to = Math.max(snapping.xToUnitCeil(x) - reader.offset, from + PPQN.SemiQuaver)
                                        const start = TransientMarkerUtils.unitsToSeconds(from, warpMarkers)
                                        const position = Math.max(0.0, start + waveformOffset.getValue())
                                        const duration = TransientMarkerUtils.unitsToSeconds(to, warpMarkers) - start
                                        if (duration <= 0.0 || playMode.notes.some(other =>
                                            other.position < position + duration && position < other.complete)) {return}
                                        project.editing.modify(() =>
                                            AudioNoteBox.create(project.boxGraph, UUID.generate(), box => {
                                                box.owner.refer(playMode.box.notes)
                                                box.position.setValue(position)
                                                box.duration.setValue(duration)
                                            }))
                                    }),
                                    Dragging.attach(canvas, startEvent => {
                                        const note = capture(playMode, startEvent)
                                        if (isNull(note)) {return Option.None}
                                        const {
                                            position: startPosition, duration: startDuration,
                                            complete: startComplete, pitch: startPitch
                                        } = note
                                        const {clientX: startX, clientY: startY} = startEvent
                                        const {left, height} = canvas.getBoundingClientRect()
                                        const xToSeconds = (clientX: number): number => TransientMarkerUtils
                                            .unitsToSeconds(range.xToUnit(clientX - left) - reader.offset, playMode.warpMarkers)
                                        const x0 = secondsToX(startPosition, playMode)
                                        const x1 = secondsToX(startComplete, playMode)
                                        const resizable = x1 - x0 >= EDGE_WIDTH * 3
                                        const atStart = resizable && startX - left <= x0 + EDGE_WIDTH
                                        const atEnd = resizable && startX - left >= x1 - EDGE_WIDTH
                                        const others = playMode.notes.filter(other => other !== note)
                                        const lower = Math.max(0.0, ...others
                                            .filter(other => other.complete <= startPosition).map(other => other.complete))
                                        const upper = Math.min(Number.POSITIVE_INFINITY, ...others
                                            .filter(other => other.position >= startComplete).map(other => other.position))
                                        return Option.wrap({
                                            update: (event: Dragging.Event) => {
                                                const seconds = xToSeconds(event.clientX) - xToSeconds(startX)
                                                const {position: positionField, duration: durationField, pitch: pitchField} = note.box
                                                if (atStart) {
                                                    const position = clamp(startPosition + seconds, lower, startComplete - MIN_DURATION)
                                                    project.editing.modify(() => {
                                                        positionField.setValue(position)
                                                        durationField.setValue(startComplete - position)
                                                    }, false)
                                                    return
                                                }
                                                if (atEnd) {
                                                    const complete = clamp(startComplete + seconds, startPosition + MIN_DURATION, upper)
                                                    project.editing.modify(() => durationField.setValue(complete - startPosition), false)
                                                    return
                                                }
                                                const moving = Math.abs(event.clientX - startX) > Math.abs(event.clientY - startY)
                                                const travel = (height - NOTE_HEIGHT) * 0.5
                                                const moved = startPitch - (event.clientY - startY) / travel * PITCH_RANGE
                                                const pitch = moving ? startPitch
                                                    : clamp(event.shiftKey ? moved : Math.round(moved), -PITCH_RANGE, PITCH_RANGE)
                                                const position = moving
                                                    ? clamp(startPosition + seconds, lower, upper - startDuration) : startPosition
                                                project.editing.modify(() => {
                                                    positionField.setValue(position)
                                                    pitchField.setValue(pitch)
                                                }, false)
                                            },
                                            approve: () => project.editing.mark()
                                        })
                                    })))
                            }))
                    }}/>
        </div>
    )
}
