import {asDefined, int, isInstanceOf, Iterables, MutableObservableOption, Option, unitValue} from "@opendaw/lib-std"
import {LoopableRegion, ValueEvent} from "@opendaw/lib-dsp"
import {AudioRegionBoxAdapter, NoteRegionBoxAdapter, ValueRegionBoxAdapter} from "@opendaw/studio-adapters"
import {
    AudioFadingRenderer,
    AudioRenderer,
    NotesRenderer,
    RegionBound,
    RegionModifyStrategies,
    RegionModifyStrategy,
    StudioPreferences,
    TimeGrid,
    TimelineRange,
    ValueStreamRenderer
} from "@opendaw/studio-core"
import {TracksManager} from "@/ui/timeline/tracks/audio-unit/TracksManager.ts"
import {RegionModifier} from "@/ui/timeline/tracks/audio-unit/regions/RegionModifier.ts"
import {Context2d} from "@opendaw/lib-dom"
import {RegionPaintBucket} from "@/ui/timeline/tracks/audio-unit/regions/RegionPaintBucket"
import {RegionLabel} from "@/ui/timeline/RegionLabel"
import {TimelineLabels} from "@/ui/timeline/TimelineLabels"
import {AudioFadeAnchors} from "@/ui/timeline/tracks/audio-unit/regions/AudioFadeAnchors.ts"
import {AudioFadeHandles} from "@/ui/timeline/tracks/audio-unit/regions/AudioFadeHandles.ts"

export namespace RegionRenderer {
    let audioRenderStrategy: AudioRenderer.Strategy = AudioRenderer.DefaultStrategy

    const scratch = new MutableObservableOption<HTMLCanvasElement>()

    // noinspection JSUnusedGlobalSymbols
    export const setAudioRenderStrategy = (strategy: AudioRenderer.Strategy): void => {audioRenderStrategy = strategy}

    export const render = (laneContext: CanvasRenderingContext2D,
                           tracks: TracksManager,
                           range: TimelineRange,
                           index: int): void => {
        const canvas = laneContext.canvas
        const {width, height} = canvas
        const {fontFamily} = getComputedStyle(canvas)

        // subtract one pixel to avoid making special cases for a possible outline
        const unitMin = range.unitMin - range.unitPadding - range.unitsPerPixel
        const unitMax = range.unitMax

        const dpr = devicePixelRatio
        const cssLabelHeight = RegionLabel.labelHeight()
        const fontSize = RegionLabel.fontSize() * dpr
        const labelHeight = cssLabelHeight * dpr
        const bound: RegionBound = {top: cssLabelHeight + 1, bottom: canvas.clientHeight}
        const style = StudioPreferences.settings.timeline["region-style"]
        // the modern label ends one pixel above the content, the tools above and below the edge stay apart
        const labelFill = style === "modern" ? labelHeight - dpr : labelHeight

        laneContext.clearRect(0, 0, width, height)
        laneContext.textBaseline = "middle"
        laneContext.font = `${fontSize}px ${fontFamily}`

        const grid = true
        if (grid) {
            const {timelineBoxAdapter: {signatureTrack}} = tracks.service.project
            laneContext.fillStyle = "rgba(0, 0, 0, 0.3)"
            TimeGrid.fragment(
                signatureTrack,
                range,
                ({pulse}) => {
                    const x0 = Math.floor(range.unitToX(pulse)) * dpr
                    laneContext.fillRect(x0, 0, dpr, height)
                },
                {minLength: 32}
            )
        }
        const renderRegions = (context: CanvasRenderingContext2D, strategy: RegionModifyStrategy,
                               filterSelected: boolean, hideSelected: boolean): void => {
            const optTrack = tracks.getByIndex(strategy.translateTrackIndex(index))
            if (optTrack.isEmpty()) {return}
            const trackBoxAdapter = optTrack.unwrap().trackBoxAdapter
            const trackDisabled = !trackBoxAdapter.enabled.getValue()
            const regions = strategy.iterateRange(trackBoxAdapter.regions.collection, unitMin, unitMax)
            for (const [region, next] of Iterables.pairWise(regions)) {
                if (region.isSelected ? hideSelected : !filterSelected) {continue}
                const actualComplete = strategy.readComplete(region)
                const position = strategy.readPosition(region)
                const complete = region.isSelected
                    ? actualComplete
                    : // for no-stretched audio region
                    Math.min(actualComplete, next?.position ?? Number.POSITIVE_INFINITY)
                const x0Raw = Math.floor(range.unitToX(Math.max(position, unitMin))) * dpr
                const x1Int = Math.max(Math.floor(range.unitToX(Math.min(complete, unitMax))) * dpr, x0Raw + dpr)
                // start one pixel late to let the grid line through
                const x0Int = x1Int - x0Raw < 2 * dpr ? x0Raw : x0Raw + dpr
                const xnInt = x1Int - x0Int
                const selected = region.isSelected && !filterSelected
                const {
                    labelColor, labelBackground, contentColor, contentBackground, loopStrokeColor, handleColor, fadeColor,
                    outlineColor
                } = RegionPaintBucket.create(region, selected, trackDisabled, style)
                context.clearRect(x0Int, 0, xnInt, height)
                context.fillStyle = labelBackground
                context.fillRect(x0Int, 0, xnInt, labelFill)
                context.fillStyle = contentBackground
                context.fillRect(x0Int, labelHeight, xnInt, height - labelHeight)
                const maxTextWidth = xnInt - 3 * dpr // subtract text-padding
                context.fillStyle = labelColor
                if (strategy.readMirror(region)) {
                    context.font = `italic ${fontSize}px ${fontFamily}`
                } else {
                    context.font = `${fontSize}px ${fontFamily}`
                }
                const textX = x0Int + 3 * dpr
                const textY = 1 + labelHeight / 2
                const name = Context2d.truncateText(context, TimelineLabels.forRegion(region), maxTextWidth)
                context.fillText(name.text, textX, textY)
                TimelineLabels.grooveOf(region.box).ifSome(groove => {
                    const space = name.text.length === 0 ? 0 : context.measureText(" ").width
                    const remaining = maxTextWidth - name.width - space
                    if (remaining <= 0) {return}
                    context.font = `italic ${fontSize}px ${fontFamily}`
                    context.fillText(Context2d.truncateText(context, groove, remaining).text, textX + name.width + space, textY)
                })
                if (region.hasCollection) {
                    const loops = Array.from(LoopableRegion.locateLoops({
                        position, complete,
                        loopOffset: strategy.readLoopOffset(region),
                        loopDuration: strategy.readLoopDuration(region)
                    }, unitMin, unitMax))
                    context.fillStyle = loopStrokeColor
                    loops.filter(pass => pass.index > 0).forEach(pass =>
                        context.fillRect(Math.floor(range.unitToX(pass.resultStart) * dpr), labelHeight, 1, height - labelHeight))
                    const contentShift = strategy.readContentShift?.(region) ?? 0
                    const contentLoops = contentShift === 0 ? loops : loops.map(pass =>
                        ({...pass, rawStart: pass.rawStart + contentShift, rawEnd: pass.rawEnd + contentShift}))
                    context.fillStyle = contentColor
                    context.save()
                    context.beginPath()
                    context.rect(x0Int, labelHeight, xnInt, height - labelHeight)
                    context.clip()
                    region.accept({
                        visitNoteRegionBoxAdapter: (region: NoteRegionBoxAdapter): void =>
                            region.optCollection.ifSome(collection => contentLoops.forEach(pass =>
                                NotesRenderer.render(context, range, collection, bound, contentColor, pass))),
                        visitAudioRegionBoxAdapter: (region: AudioRegionBoxAdapter): void =>
                            region.optFile.ifSome(file => {
                                const tempoMap = region.trackBoxAdapter.unwrap("trackBoxAdapter").context.tempoMap
                                contentLoops.forEach(pass => AudioRenderer.render(context, range, file, tempoMap,
                                    region.observableOptPlayMode, region.waveformOffset.getValue(),
                                    region.gain.getValue(), bound, contentColor, pass, true, audioRenderStrategy))
                                AudioFadingRenderer.render(context, range, region.fading, bound, position, complete, fadeColor)
                            }),
                        visitValueRegionBoxAdapter: (region: ValueRegionBoxAdapter): void => {
                            const top = bound.top * dpr
                            const bottom = bound.bottom * dpr
                            const valueToY = (value: unitValue): number => bottom + value * (top - bottom)
                            const events = region.events.unwrap("events")
                            contentLoops.forEach(pass => {
                                const adapters = ValueEvent.iterateWindow(events,
                                    pass.resultStart - pass.rawStart, pass.resultEnd - pass.rawStart)
                                context.beginPath()
                                ValueStreamRenderer.render(context, range, adapters, valueToY, contentColor, 0.2, 0.0, pass)
                                context.stroke()
                            })
                        }
                    })
                    context.restore()
                }
                const handleOpacity = isInstanceOf(region, AudioRegionBoxAdapter) ? tracks.fadeReveal.opacityOf(region) : 0.0
                if (handleOpacity > 0.0 && isInstanceOf(region, AudioRegionBoxAdapter)) {
                    context.save()
                    context.globalAlpha = handleOpacity
                    AudioFadeHandles.render(context, range, region.fading, position, complete, bound.bottom, handleColor,
                        AudioFadeAnchors.read(region.box))
                    context.restore()
                }
                if (selected) {
                    const top = style === "modern" ? 0 : labelHeight
                    context.fillStyle = outlineColor
                    context.fillRect(x0Int, top, dpr, height - top)
                    context.fillRect(x1Int - dpr, top, dpr, height - top)
                    context.fillRect(x0Int, height - dpr, xnInt, dpr)
                    if (style === "modern") {context.fillRect(x0Int, 0, xnInt, dpr)}
                }
            }
        }

        const modifier: Option<RegionModifier> = tracks.currentRegionModifier
        const strategy = modifier.mapOr<RegionModifyStrategies>(current => current, RegionModifyStrategies.Identity)
        const previewOpacity = modifier.mapOr(current => current.previewOpacity?.() ?? 1.0, 1.0)

        const hideSelected = !strategy.showOrigin() && previewOpacity === 1.0
        renderRegions(laneContext, strategy.unselectedModifyStrategy(), true, hideSelected)
        if (previewOpacity === 1.0) {
            renderRegions(laneContext, strategy.selectedModifyStrategy(), false, false)
        } else {
            // the content renderers set their own alpha, so the preview is composited from a scratch canvas
            if (scratch.isEmpty()) {scratch.wrap(document.createElement("canvas"))}
            const scratchCanvas = scratch.unwrap("scratch")
            scratchCanvas.width = width
            scratchCanvas.height = height
            const scratchContext = asDefined(scratchCanvas.getContext("2d"), "scratch context")
            scratchContext.textBaseline = "middle"
            scratchContext.font = laneContext.font
            renderRegions(scratchContext, strategy.selectedModifyStrategy(), false, false)
            laneContext.globalAlpha = previewOpacity
            laneContext.drawImage(scratchCanvas, 0, 0)
            laneContext.globalAlpha = 1.0
        }
    }
}