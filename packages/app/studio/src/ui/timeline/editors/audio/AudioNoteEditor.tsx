import css from "./AudioNoteEditor.sass?inline"
import {Dragging, Events, Html} from "@opendaw/lib-dom"
import {clamp, isDefined, isNotNull, isNull, Lifecycle, Nullable, Option, Terminator, UUID} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {MidiKeys, PPQN} from "@opendaw/lib-dsp"
import {AudioNoteBox, WarpMarkerBox} from "@opendaw/studio-boxes"
import {AudioNoteBoxAdapter, AudioSignalsmithBoxAdapter} from "@opendaw/studio-adapters"
import {AudioNoteDetection, CanvasPainter, ContextMenu, MenuItem, Project, TimelineRange} from "@opendaw/studio-core"
import {AudioEventOwnerReader} from "@/ui/timeline/editors/EventOwnerReader"
import {Snapping} from "@/ui/timeline/Snapping"
import {WheelScaling} from "@/ui/timeline/WheelScaling"
import {TransientMarkerUtils} from "@/ui/timeline/editors/audio/TransientMarkerUtils"

const className = Html.adoptStyleSheet(css, "AudioNoteEditor")

const PITCH_RANGE = 12.0 // largest offset in semitones a drag can set
const DEFAULT_KEY = 60 // where notes without a detected pitch sit when no note has one
const KEY_PADDING = 3.0 // semitones shown above and below the notes
const MIN_KEYS = 12.0 // fewest semitones the lane shows
const NOTE_HEIGHT = 8
const EDGE_WIDTH = 4 // pixels at each end of a note that resize it
const MIN_DURATION = 0.010 // seconds
const PIN_EPSILON = 0.0001 // seconds within which a warp marker counts as sitting on a note edge
const ANCHOR_GAP = 0.050 // seconds, a nearer note edge is not used to hold the neighbouring audio
const MAX_SQUEEZE = 0.75 // share of the neighbouring audio a moved note may take

type Construct = {
    lifecycle: Lifecycle
    project: Project
    range: TimelineRange
    snapping: Snapping
    reader: AudioEventOwnerReader
}

type Layout = { reference: number, low: number, high: number }

const keyOf = (note: AudioNoteBoxAdapter, reference: number): number =>
    (note.detected > 0.0 ? note.detected : reference) + note.pitch

const layoutOf = (notes: ReadonlyArray<AudioNoteBoxAdapter>): Layout => {
    const detected = notes.filter(note => note.detected > 0.0).map(note => note.detected)
    const reference = detected.length === 0 ? DEFAULT_KEY
        : Math.round(detected.reduce((sum, key) => sum + key, 0.0) / detected.length)
    const keys = notes.map(note => keyOf(note, reference))
    const low = Math.min(reference, ...keys)
    const high = Math.max(reference, ...keys)
    const padding = Math.max(KEY_PADDING, (MIN_KEYS - (high - low)) * 0.5)
    return {reference, low: low - padding, high: high + padding}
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
                        const frozen: { value: Nullable<Layout> } = {value: null} // holds the layout during a drag
                        const layoutFor = ({notes}: AudioSignalsmithBoxAdapter): Layout => frozen.value ?? layoutOf(notes)
                        const keyToY = (key: number, height: number, {low, high}: Layout): number =>
                            NOTE_HEIGHT * 0.5 + clamp((high - key) / (high - low), 0.0, 1.0) * (height - NOTE_HEIGHT)
                        const capture = (playMode: AudioSignalsmithBoxAdapter,
                                         event: Dragging.Event): Nullable<AudioNoteBoxAdapter> => {
                            const rect = canvas.getBoundingClientRect()
                            const x = event.clientX - rect.left
                            const y = event.clientY - rect.top
                            const layout = layoutFor(playMode)
                            return playMode.notes.find(note => x >= secondsToX(note.position, playMode)
                                && x <= secondsToX(note.complete, playMode)
                                && Math.abs(y - keyToY(keyOf(note, layout.reference), rect.height, layout)) <= NOTE_HEIGHT) ?? null
                        }
                        const {requestUpdate} = lifecycle.own(new CanvasPainter(canvas, painter => {
                            const {context, actualWidth, actualHeight, devicePixelRatio} = painter
                            const optPlayMode = audioContent.asPlayModeSignalsmith
                            if (optPlayMode.isEmpty()) {return}
                            const playMode = optPlayMode.unwrap()
                            const layout = layoutFor(playMode)
                            const lane = actualHeight / devicePixelRatio
                            for (let key = Math.ceil(layout.low); key <= layout.high; key++) {
                                context.fillStyle = `hsla(${reader.hue}, 60%, 60%, ${key % 12 === 0 ? 0.3 : 0.1})`
                                context.fillRect(0, Math.floor(keyToY(key, lane, layout) * devicePixelRatio), actualWidth, 1)
                            }
                            context.font = `${9 * devicePixelRatio}px sans-serif`
                            context.textBaseline = "middle"
                            for (const note of playMode.notes) {
                                const x0 = secondsToX(note.position, playMode) * devicePixelRatio
                                const x1 = secondsToX(note.complete, playMode) * devicePixelRatio
                                const y = keyToY(keyOf(note, layout.reference), lane, layout) * devicePixelRatio
                                const height = NOTE_HEIGHT * devicePixelRatio
                                context.fillStyle = `hsl(${reader.hue}, 60%, 50%)`
                                context.fillRect(x0, y - height * 0.5, Math.max(x1 - x0, devicePixelRatio), height)
                                context.fillStyle = `hsl(${reader.hue}, 60%, 80%)`
                                const offset = `${note.pitch > 0.0 ? "+" : ""}${note.pitch.toFixed(2)}`
                                context.fillText(note.detected > 0.0
                                    ? `${MidiKeys.toFullString(Math.round(note.detected + note.pitch))} ${offset}`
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
                                            position: startPosition,
                                            complete: startComplete, pitch: startPitch
                                        } = note
                                        const {clientX: startX, clientY: startY} = startEvent
                                        const {left, height} = canvas.getBoundingClientRect()
                                        const layout = layoutFor(playMode)
                                        frozen.value = layout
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
                                        const offset = waveformOffset.getValue()
                                        const toUnit = (seconds: number): number =>
                                            Math.round(TransientMarkerUtils.secondsToUnits(seconds, playMode.warpMarkers))
                                        const boundaries = others
                                            .flatMap(other => [other.position - offset, other.complete - offset])
                                            .concat(playMode.warpMarkers.asArray().map(marker => marker.seconds))
                                        const before = Math.max(...boundaries
                                            .filter(seconds => seconds < startPosition - offset - ANCHOR_GAP))
                                        const after = Math.min(...boundaries
                                            .filter(seconds => seconds > startComplete - offset + ANCHOR_GAP))
                                        const pins = [
                                            {seconds: before, moves: false},
                                            {seconds: startPosition - offset, moves: true},
                                            {seconds: startComplete - offset, moves: true},
                                            {seconds: after, moves: false}
                                        ].filter(pin => Number.isFinite(pin.seconds))
                                            .map(pin => ({...pin, unit: toUnit(pin.seconds)}))
                                        const minShift = Number.isFinite(before)
                                            ? (toUnit(before) - toUnit(startPosition - offset)) * MAX_SQUEEZE : 0
                                        const maxShift = Number.isFinite(after)
                                            ? (toUnit(after) - toUnit(startComplete - offset)) * MAX_SQUEEZE : 0
                                        const warped = {value: false}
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
                                                const keyHeight = (height - NOTE_HEIGHT) / (layout.high - layout.low)
                                                const moved = startPitch - (event.clientY - startY) / keyHeight
                                                const pitch = moving ? startPitch
                                                    : clamp(event.shiftKey ? moved : Math.round(moved), -PITCH_RANGE, PITCH_RANGE)
                                                const shift = moving ? Math.round(clamp(range.xToUnit(event.clientX - left)
                                                    - range.xToUnit(startX - left), minShift, maxShift)) : 0
                                                if (moving) {warped.value = true}
                                                project.editing.modify(() => {
                                                    pitchField.setValue(pitch)
                                                    if (!warped.value) {return}
                                                    const markers = playMode.warpMarkers.asArray()
                                                    pins.forEach(pin => {
                                                        const unit = pin.moves ? pin.unit + shift : pin.unit
                                                        const marker = markers.find(marker =>
                                                            Math.abs(marker.seconds - pin.seconds) < PIN_EPSILON)
                                                        if (isDefined(marker)) {
                                                            marker.box.position.setValue(unit)
                                                        } else {
                                                            WarpMarkerBox.create(project.boxGraph, UUID.generate(), box => {
                                                                box.owner.refer(playMode.box.warpMarkers)
                                                                box.position.setValue(unit)
                                                                box.seconds.setValue(pin.seconds)
                                                            })
                                                        }
                                                    })
                                                }, false)
                                            },
                                            approve: () => project.editing.mark(),
                                            finally: () => {
                                                frozen.value = null
                                                requestUpdate()
                                            }
                                        })
                                    })))
                            }))
                    }}/>
        </div>
    )
}
