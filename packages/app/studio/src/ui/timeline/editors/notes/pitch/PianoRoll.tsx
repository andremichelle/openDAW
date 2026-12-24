import css from "./PianoRoll.sass?inline"
import {WheelScrolling} from "@/ui/timeline/WheelScrolling"
import {TouchGestures} from "@/ui/TouchGestures"
import {Lifecycle, Option} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {PitchPositioner} from "@/ui/timeline/editors/notes/pitch/PitchPositioner.ts"
import {MidiKeys} from "@opendaw/lib-dsp"
import {ScaleConfig} from "@/ui/timeline/editors/notes/pitch/ScaleConfig.ts"
import {NoteSignal, NoteStreamReceiver} from "@opendaw/studio-adapters"
import {Dragging, Events, Html} from "@opendaw/lib-dom"
import {Fonts} from "@/ui/Fonts"
import {CanvasPainter, CaptureMidi} from "@opendaw/studio-core"
import {Colors} from "@opendaw/studio-enums"

const className = Html.adoptStyleSheet(css, "PianoRoll")

const WhiteKey = "hsl(40, 6%, 86%)"
const BlackKey = "hsl(220, 6%, 12%)"
const KeyGap = "hsl(40, 4%, 58%)"
const FaintName = "rgba(0, 0, 0, 0.4)"
const OutOfScale = "rgb(208, 72, 72)"
const BlackKeyRatio = 0.6
const MinNameHeight = 14
const MaxFontSize = 12

type Construct = {
    lifecycle: Lifecycle
    positioner: PitchPositioner
    scale: ScaleConfig
    noteReceiver: NoteStreamReceiver
    captureRef: { current: CaptureMidi }
}

export const PianoRoll = ({lifecycle, positioner, scale, noteReceiver, captureRef}: Construct) => {
    const canvas: HTMLCanvasElement = <canvas/>
    const canvasPainter = lifecycle.own(new CanvasPainter(canvas, painter => {
        const {context} = painter
        const {canvas: {width}} = context
        const rowHeight = positioner.noteHeight * devicePixelRatio
        const blackWidth = Math.round(width * BlackKeyRatio)
        const rows = positioner.visibleRows
        const fontSize = Math.min(positioner.noteHeight * 0.75, MaxFontSize) * devicePixelRatio
        context.textBaseline = "middle"
        context.textAlign = "right"
        context.font = `${fontSize}px ${Fonts.Rubik["font-family"]}, sans-serif`
        for (const note of rows) {
            const y = positioner.pitchToY(note) * devicePixelRatio
            const black = MidiKeys.isBlackKey(note)
            const pressed = noteReceiver.isNoteOn(note)
            context.fillStyle = pressed && !black ? Colors.blue.toString() : WhiteKey
            context.fillRect(0, y, width, rowHeight)
            context.fillStyle = KeyGap
            if (black) {
                // the white keys meet behind the black one
                context.fillRect(blackWidth, y + rowHeight / 2, width - blackWidth, devicePixelRatio)
                context.fillStyle = pressed ? Colors.blue.toString() : BlackKey
                context.fillRect(0, y, blackWidth, rowHeight - devicePixelRatio)
            } else if (positioner.isFolded || note % 12 === 0 || note % 12 === 5) {
                context.fillRect(0, y + rowHeight - devicePixelRatio, width, devicePixelRatio)
            }
            if (!scale.has(note)) {
                context.fillStyle = OutOfScale
                context.fillRect(width - devicePixelRatio * 4, y, devicePixelRatio * 4, rowHeight)
            }
            const isC = note % 12 === 0
            if (isC || positioner.isFolded || (!black && positioner.noteHeight >= MinNameHeight)) {
                const right = black ? blackWidth : width - devicePixelRatio * 2
                context.fillStyle = black ? WhiteKey : isC || positioner.isFolded ? BlackKey : FaintName
                context.fillText(isC || positioner.isFolded ? MidiKeys.toFullString(note) : MidiKeys.Names.English[note % 12],
                    right - devicePixelRatio * 3, y + rowHeight / 2 + devicePixelRatio)
            }
        }
    }))
    const element = <div className={className}>{canvas}</div>
    TouchGestures.enable(canvas)
    lifecycle.ownAll(
        Events.subscribe(canvas, "wheel", (event: WheelEvent) => {
            event.preventDefault()
            positioner.scrollModel.moveBy(WheelScrolling.y(event))
        }, {passive: false}),
        Dragging.attach(canvas, ({clientY}) => {
            const capture = captureRef.current
            let pitch = positioner.yToPitch(clientY - canvas.getBoundingClientRect().top)
            capture.notify(NoteSignal.on(capture.uuid, pitch, 1.0))
            return Option.wrap({
                update: ({clientY}: Dragging.Event) => {
                    const newPitch = positioner.yToPitch(clientY - canvas.getBoundingClientRect().top)
                    if (pitch !== newPitch) {
                        capture.notify(NoteSignal.off(capture.uuid, pitch))
                        pitch = newPitch
                        capture.notify(NoteSignal.on(capture.uuid, pitch, 1.0))
                    }
                },
                finally: () => capture.notify(NoteSignal.off(capture.uuid, pitch))
            })
        }),
        scale.subscribe(() => canvasPainter.requestUpdate()),
        positioner.subscribe(() => canvasPainter.requestUpdate()),
        noteReceiver.subscribe(() => canvasPainter.requestUpdate()),
        Html.watchResize(element, () => canvasPainter.requestUpdate())
    )
    return element
}