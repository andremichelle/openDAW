import css from "./NewTrackPreview.sass?inline"
import {isDefined, Lifecycle} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Colors} from "@opendaw/studio-enums"
import {TimelineRange} from "@opendaw/studio-core"
import {TracksManager} from "@/ui/timeline/tracks/audio-unit/TracksManager.ts"
import {RegionMoveModifier} from "@/ui/timeline/tracks/audio-unit/regions/RegionMoveModifier.ts"
import {TimelineLabels} from "@/ui/timeline/TimelineLabels"

const className = Html.adoptStyleSheet(css, "NewTrackPreview")

type Construct = {
    lifecycle: Lifecycle
    manager: TracksManager
    range: TimelineRange
    modifier: RegionMoveModifier
}

export const NewTrackPreview = ({lifecycle, manager, range, modifier}: Construct) => {
    const svg: SVGSVGElement = <svg classList={className}/>
    const update = (): void => {
        Html.empty(svg)
        const last = manager.getByIndex(manager.numTracks() - 1)
        const [first] = modifier.selection.selected()
        if (!modifier.newTrack || last.isEmpty() || !isDefined(first)) {
            svg.classList.add("hidden")
            return
        }
        svg.classList.remove("hidden")
        const svgTop = svg.getBoundingClientRect().top
        const top = Math.floor(last.unwrap().element.getBoundingClientRect().bottom - svgTop) + 0.5
        const height = first.trackBoxAdapter.mapOr(track => manager.getByIndex(track.listIndex)
            .mapOr(context => context.size, 48), 48)
        svg.appendChild(<rect x={0.5} y={top} width={Math.max(svg.clientWidth - 1, 1)} height={height - 1}
                              stroke={Colors.gray} fill="none" stroke-dasharray="4 3" stroke-width={1}/>)
        svg.appendChild(<text x="6" y={String(top + height / 2)} fill={Colors.gray} dominant-baseline="middle">New track</text>)
        modifier.selection.selected().forEach(region => {
            const x0 = Math.floor(range.unitToX(region.position + modifier.deltaPosition)) + 0.5
            const x1 = Math.floor(range.unitToX(region.complete + modifier.deltaPosition)) + 0.5
            const color = `hsla(${region.hue}, 60%, 60%, 0.5)`
            svg.appendChild(<rect x={x0} y={top + 1} width={Math.max(x1 - x0, 1)} height={height - 3}
                                  fill={`hsla(${region.hue}, 60%, 60%, 0.15)`} stroke={color} stroke-width={1}/>)
            svg.appendChild(<text x={String(x0 + 3)} y={String(top + 9)} fill={color}
                                  dominant-baseline="middle">{TimelineLabels.forRegion(region)}</text>)
        })
    }
    lifecycle.ownAll(modifier.subscribe(update), range.subscribe(update))
    update()
    return svg
}
