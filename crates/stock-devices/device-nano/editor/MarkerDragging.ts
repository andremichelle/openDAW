import {clamp, Option, Range, Subscription} from "@opendaw/lib-std"
import {Dragging} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {Waveform} from "./Waveform"
import {WaveformZoom} from "./WaveformZoom"

// the reach of a marker in pixels, as the studio's value editors snap
const SnapValueThresholdInPixels = 8

type Marker = { parameter: PluginEditorContext.Parameter<number>, delta: number }

const nearest = (markers: ReadonlyArray<Marker>): Option<Marker> => {
    const candidates = markers.filter(marker => Math.abs(marker.delta) <= SnapValueThresholdInPixels)
    return candidates.length === 0
        ? Option.None
        : Option.wrap(candidates.reduce((best, marker) => Math.abs(marker.delta) < Math.abs(best.delta) ? marker : best))
}

export namespace MarkerDragging {
    // a region marker within reach wins over the loop markers
    export const attach = (canvas: HTMLCanvasElement, context: PluginEditorContext, range: Range): Subscription => {
        const {parameters} = context
        return Dragging.attach(canvas, ({clientX}: PointerEvent) => {
            const {left, width} = canvas.getBoundingClientRect()
            const [sampleStart, sampleEnd, loopStart, loopEnd] = ["sampleStart", "sampleEnd", "loopStart", "loopEnd"]
                .map(path => parameters.number(path))
            const delta = (position: number) => clientX - (left + WaveformZoom.toUnit(range, position) * width)
            const region = nearest([
                {parameter: sampleStart, delta: delta(sampleStart.getValue())},
                {parameter: sampleEnd, delta: delta(sampleEnd.getValue())}
            ])
            const loopMarkers = parameters.boolean("loop").getValue() ? Waveform.loopRangeOf(context).map(({lo, hi}) => {
                const [loParameter, hiParameter] = loopStart.getValue() <= loopEnd.getValue() ? [loopStart, loopEnd] : [loopEnd, loopStart]
                return nearest([{parameter: loParameter, delta: delta(lo)}, {parameter: hiParameter, delta: delta(hi)}])
            }).unwrapOrElse(Option.None) : Option.None
            const marker: Option<Marker> = region.match({some: found => Option.wrap(found), none: () => loopMarkers})
            return marker.map(({parameter, delta}) => ({
                update: ({clientX}: Dragging.Event): void => {
                    const {left, width} = canvas.getBoundingClientRect()
                    context.edit(() => parameter.setValue(
                        clamp(WaveformZoom.toPosition(range, (clientX - delta - left) / width), 0.0, 1.0)), false)
                },
                cancel: () => context.revert(),
                approve: () => context.mark()
            } satisfies Dragging.Process))
        })
    }
}
