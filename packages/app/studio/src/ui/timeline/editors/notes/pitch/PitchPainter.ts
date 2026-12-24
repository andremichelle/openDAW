import {int, linear, ObservableOption, Option, Procedure} from "@opendaw/lib-std"
import {NoteEventGroupBox} from "@opendaw/studio-boxes"
import {NoteEventFeatures} from "@opendaw/studio-adapters"
import {PitchPositioner} from "@/ui/timeline/editors/notes/pitch/PitchPositioner.ts"
import {Snapping} from "@/ui/timeline/Snapping.ts"
import {Fonts} from "@/ui/Fonts"
import {MidiKeys, NoteEvent, ppqn} from "@opendaw/lib-dsp"
import {ScaleConfig} from "@/ui/timeline/editors/notes/pitch/ScaleConfig.ts"
import {ObservableModifyContext} from "@/ui/timeline/ObservableModifyContext.ts"
import {NoteModifyStrategies, NoteModifyStrategy} from "@/ui/timeline/editors/notes/NoteModifyStrategies.ts"
import {renderNoteGrid} from "@/ui/timeline/editors/TimeGridRenderer.ts"
import {NoteModifier} from "@/ui/timeline/editors/notes/NoteModifier.ts"
import {NoteEventOwnerReader} from "@/ui/timeline/editors/EventOwnerReader.ts"
import {CanvasPainter, TimelineRange} from "@opendaw/studio-core"

// a note tells its name once there is room
const MinNameHeight = 14
const MinNameRatio = 1.75
const MaxNameSize = 12

type Construct = {
    positioner: PitchPositioner,
    scale: ScaleConfig,
    range: TimelineRange,
    snapping: Snapping,
    modifyContext: ObservableModifyContext<NoteModifier>,
    reader: NoteEventOwnerReader,
    hoverGroup: ObservableOption<NoteEventGroupBox>
}

export const createNotePitchPainter =
    ({positioner, scale, range, snapping, modifyContext, reader, hoverGroup}: Construct): Procedure<CanvasPainter> =>
        painter => {
            const {context} = painter
            const {canvas: {width, height}} = context
            const unitToX = (unit: ppqn) => Math.floor(range.unitToX(unit + reader.offset) * devicePixelRatio)
            const pitchToY = (pitch: int) => positioner.pitchToY(pitch) * devicePixelRatio
            // NOTE ROWS
            const rowHeight = positioner.noteHeight * devicePixelRatio
            for (const note of positioner.visibleRows) {
                const y = pitchToY(note)
                context.fillStyle = !scale.has(note) ? "rgba(255, 96, 96, 0.10)"
                    : MidiKeys.isBlackKey(note) ? "rgba(0, 0, 0, 0.22)" : "rgba(255, 255, 255, 0.035)"
                context.fillRect(0, y, width, rowHeight)
                // an octave ends below each C
                context.fillStyle = note % 12 === 0 ? "rgba(255, 255, 255, 0.16)" : "rgba(0, 0, 0, 0.18)"
                context.fillRect(0, y + rowHeight - devicePixelRatio, width, devicePixelRatio)
            }
            renderNoteGrid(context, reader.timelineBoxAdapter.signatureTrack, range, snapping, 0, height)
            const modifier: Option<NoteModifyStrategies> = modifyContext.modifier
            const strategy = modifier.unwrapOrElse(NoteModifyStrategies.Identity)
            // LOOP DURATION
            const x0 = unitToX(0)
            const x1 = unitToX(strategy.readContentDuration(reader))
            if (x0 > 0) {
                context.fillStyle = `hsla(${reader.hue}, 60%, 60%, 0.60)`
                context.fillRect(x0, 0, devicePixelRatio, height)
            }
            if (x1 > 0) {
                context.fillStyle = `hsla(${reader.hue}, 60%, 60%, 0.05)`
                context.fillRect(x0, 0, x1 - x0, height)
                context.fillStyle = `hsla(${reader.hue}, 60%, 60%, 0.60)`
                context.fillRect(x1, 0, devicePixelRatio, height)
            }
            const noteHeight = (positioner.noteHeight - 1) * devicePixelRatio
            const radius = Math.min(3 * devicePixelRatio, noteHeight / 4)
            // NOTES
            const unitMin = range.unitMin - range.unitPadding - reader.offset
            const unitMax = range.unitMax - reader.offset
            const eventCollection = reader.content
            const render = (strategy: NoteModifyStrategy, filterSelected: boolean, hideSelected: boolean) => {
                for (const noteEvent of strategy
                    .iterateRange(eventCollection.events, unitMin - eventCollection.maxDuration, unitMax)) {
                    if (noteEvent.isSelected ? hideSelected : !filterSelected) {continue}
                    const selected = noteEvent.isSelected && !filterSelected
                    const position = strategy.readPosition(noteEvent)
                    const complete = strategy.readComplete(noteEvent)
                    const pitch = strategy.readPitch(noteEvent)
                    const x0 = unitToX(position)
                    const x1 = unitToX(complete)
                    const y0 = pitchToY(pitch)
                    const xn = Math.max(x1 - x0, 3) // ensure that the note color is coming through the outline
                    const group = noteEvent.group
                    const hovered = group.nonEmpty() && hoverGroup.contains(group.unwrap("group"))
                    context.fillStyle = selected ? "white" : hovered ? "rgba(255, 255, 255, 0.5)" : "black"
                    context.beginPath()
                    context.roundRect(x0, y0 - devicePixelRatio, xn + devicePixelRatio, noteHeight + 2 * devicePixelRatio, radius)
                    context.fill()
                    const w = xn - devicePixelRatio
                    if (w > 0) {
                        const saturation = strategy.readChance(noteEvent) * 0.70
                        const lightness = linear(30, 64, strategy.readVelocity(noteEvent)) + (selected ? 8 : 0)
                        context.fillStyle = `hsl(${reader.hue}, ${saturation}%, ${lightness}%)`
                        context.beginPath()
                        context.roundRect(x0 + devicePixelRatio, y0, w, noteHeight, radius)
                        context.fill()
                    }
                    const named = positioner.noteHeight >= MinNameHeight && w > noteHeight * MinNameRatio
                    if (named) {
                        context.fillStyle = "rgba(0, 0, 0, 0.75)"
                        context.font = `${Math.min(noteHeight * 0.75, MaxNameSize * devicePixelRatio)}px ${Fonts.Rubik["font-family"]}, sans-serif`
                        context.textBaseline = "middle"
                        context.textAlign = "left"
                        context.fillText(MidiKeys.toFullString(pitch), x0 + 4 * devicePixelRatio, y0 + noteHeight / 2 + devicePixelRatio)
                    }
                    if (group.nonEmpty()) {
                        const size = Math.min(noteHeight, 5 * devicePixelRatio)
                        context.fillStyle = selected ? "white" : "rgba(255, 255, 255, 0.75)"
                        context.beginPath()
                        context.moveTo(x0 + devicePixelRatio, y0)
                        context.lineTo(x0 + devicePixelRatio + size, y0)
                        context.lineTo(x0 + devicePixelRatio, y0 + size)
                        context.fill()
                    }
                    const ftRange = noteHeight >>> 1
                    const ft = strategy.readCent(noteEvent) / 50.0 * (ftRange - devicePixelRatio * 2)
                    const y = y0 + ftRange - ft - 1
                    const {playCount, playCurve} = noteEvent
                    const repeatLength = playCount > 1 ? noteEvent.repeatLength : 1.0
                    const velocityFade = playCount > 1 ? noteEvent.velocityFade : 0.0
                    const duration = complete - position
                    // the name takes the place of a plain line
                    if (named && playCount === 1 && strategy.readCent(noteEvent) === 0.0) {continue}
                    for (let cycle = 0; cycle < playCount; cycle++) {
                        const b0 = NoteEvent.curveFunc(cycle / playCount, playCurve)
                        const b1 = NoteEvent.curveFunc((cycle + 1) / playCount, playCurve)
                        const end = b0 + (b1 - b0) * repeatLength
                        const cx0 = Math.max(unitToX(position + duration * b0), x0 + devicePixelRatio)
                        const cx1 = Math.min(unitToX(position + duration * end), x1 - devicePixelRatio)
                        const gain = Math.max(NoteEventFeatures.velocityGain(velocityFade, cycle, playCount), 0.2)
                        context.fillStyle = selected ? `rgba(255, 255, 255, ${0.75 * gain})` : `rgba(0, 0, 0, ${0.5 * gain})`
                        context.fillRect(cx0 + devicePixelRatio, y, Math.max(cx1 - cx0 - devicePixelRatio, devicePixelRatio), devicePixelRatio)
                    }
                }
            }
            const unselectedStrategy = strategy.unselectedModifyStrategy()
            const selectedStrategy = strategy.selectedModifyStrategy()
            render(unselectedStrategy, true, !strategy.showOrigin())
            render(selectedStrategy, false, false)

            // painting the notes on the scroller track
            //
            const left = width - 5 * devicePixelRatio
            const bottom = painter.actualHeight - devicePixelRatio
            const scrollerWidth = 2 * devicePixelRatio

            context.fillStyle = `hsl(${reader.hue}, 50%, 50%)`
            for (const event of eventCollection.events.asArray()) {
                if (event.isSelected) {continue}
                const ny = (1.0 - positioner.pitchToUnit(unselectedStrategy.readPitch(event))) * bottom
                context.fillRect(left, ny, scrollerWidth, devicePixelRatio)
            }

            context.fillStyle = "white"
            for (const event of eventCollection.events.asArray()) {
                if (!event.isSelected) {continue}
                const ny = (1.0 - positioner.pitchToUnit(selectedStrategy.readPitch(event))) * bottom
                context.fillRect(left, ny, scrollerWidth, devicePixelRatio)
            }
        }