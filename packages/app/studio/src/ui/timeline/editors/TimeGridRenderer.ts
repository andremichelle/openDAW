import {Snapping} from "@/ui/timeline/Snapping.ts"
import {TimeGrid, TimelineRange} from "@opendaw/studio-core"
import {SignatureTrackAdapter} from "@opendaw/studio-adapters"

const SnapColor = "rgba(0, 0, 0, 0.20)"
const SubSnapColor = "rgba(0, 0, 0, 0.06)"

export const renderTimeGrid = (context: CanvasRenderingContext2D,
                               signatureTrack: SignatureTrackAdapter,
                               range: TimelineRange,
                               snapping: Snapping,
                               top: number,
                               bottom: number) => {
    const snapValue = snapping.value(0)
    TimeGrid.fragment(signatureTrack, range, ({pulse}) => {
        const x = Math.floor(range.unitToX(pulse) * devicePixelRatio)
        context.fillStyle = pulse % snapValue === 0 ? SnapColor : SubSnapColor
        context.fillRect(x, top, devicePixelRatio, bottom - top)
    }, {minLength: 16, snapInterval: snapValue})
}

const BarColor = "rgba(255, 255, 255, 0.26)"
const BeatColor = "rgba(255, 255, 255, 0.12)"
const StepColor = "rgba(255, 255, 255, 0.05)"

/** The grid of the piano roll: bars stand out from beats, beats from steps. */
export const renderNoteGrid = (context: CanvasRenderingContext2D,
                               signatureTrack: SignatureTrackAdapter,
                               range: TimelineRange,
                               snapping: Snapping,
                               top: number,
                               bottom: number) =>
    TimeGrid.fragment(signatureTrack, range, ({pulse, isBar, isBeat}) => {
        const x = Math.floor(range.unitToX(pulse) * devicePixelRatio)
        context.fillStyle = isBar ? BarColor : isBeat ? BeatColor : StepColor
        context.fillRect(x, top, devicePixelRatio, bottom - top)
    }, {minLength: 16, snapInterval: snapping.value(0)})
