import {
    clamp,
    EmptyExec,
    Exec,
    isDefined,
    isInstanceOf,
    Nullable,
    Option,
    Terminable,
    Terminator,
    Unhandled
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {AnyRegionBoxAdapter, AudioRegionBoxAdapter, RegionEditing, TrackType} from "@opendaw/studio-adapters"
import {installRegionContextMenu, loopRegionSelection} from "@/ui/timeline/tracks/audio-unit/regions/RegionContextMenu.ts"
import {RegionCaptureTarget} from "@/ui/timeline/tracks/audio-unit/regions/RegionCapturing.ts"
import {RegionDuplication} from "@/ui/timeline/tracks/audio-unit/regions/RegionDuplication.ts"
import {SelectionRectangle} from "@/ui/timeline/SelectionRectangle.tsx"
import {Cursor} from "@/ui/Cursors.ts"
import {CursorEvent, installCursor} from "@/ui/hooks/cursor.ts"
import {RegionStartModifier} from "@/ui/timeline/tracks/audio-unit/regions/RegionStartModifier.ts"
import {RegionDurationModifier} from "@/ui/timeline/tracks/audio-unit/regions/RegionDurationModifier.ts"
import {RegionMoveModifier} from "@/ui/timeline/tracks/audio-unit/regions/RegionMoveModifier.ts"
import {RegionLoopDurationModifier} from "@/ui/timeline/tracks/audio-unit/regions/RegionLoopDurationModifier.ts"
import {RegionContentStartModifier} from "@/ui/timeline/tracks/audio-unit/regions/RegionContentStartModifier.ts"
import {AudioFadeCurveDrag} from "@/ui/timeline/tracks/audio-unit/regions/AudioFadeCurveDrag.ts"
import {AudioFadeLengthDrag} from "@/ui/timeline/tracks/audio-unit/regions/AudioFadeLengthDrag.ts"
import {AudioFadeHandles} from "@/ui/timeline/tracks/audio-unit/regions/AudioFadeHandles.ts"
import {PanelType} from "@/ui/workspace/PanelType.ts"
import {CssUtils, Dragging, Events, Keyboard} from "@opendaw/lib-dom"
import {Layers} from "@/ui/surface/Layers"
import {TextTooltip} from "@/ui/surface/TextTooltip"
import {ClipboardManager, RegionsClipboard, StudioPreferences} from "@opendaw/studio-core"
import {RegionsShortcuts} from "@/ui/shortcuts/RegionsShortcuts"
import {RegionsToolContext} from "@/ui/timeline/tracks/audio-unit/regions/RegionsToolContext"
import {NewTrackPreview} from "@/ui/timeline/tracks/audio-unit/regions/NewTrackPreview.tsx"
import {Surface} from "@/ui/surface/Surface.tsx"
import {AudioRegionDrop} from "@/ui/AudioRegionDrop"
import {AudioRegionWindow} from "@/ui/timeline/tracks/audio-unit/regions/AudioRegionWindow"
import {TrackGrouping} from "@/ui/timeline/tracks/audio-unit/TrackGrouping"

const MoveThreshold = 4 // pixels

const CursorMap = Object.freeze({
    "position": "auto",
    "start": Cursor.LoopStart,
    "complete": Cursor.LoopEnd,
    "loop-duration": Cursor.ExpandWidth,
    "content-start": Cursor.ExpandWidth,
    "fading-in": "ew-resize",
    "fading-out": "ew-resize",
    "fading-in-slope": AudioFadeHandles.SlopeOnCenterAxis ? "ns-resize" : "move",
    "fading-out-slope": AudioFadeHandles.SlopeOnCenterAxis ? "ns-resize" : "move"
}) satisfies Record<string, CssUtils.Cursor | Cursor>

export namespace RegionPointerTool {
    export const install = ({
        service, manager, scrollContainer, range, element, capturing, regionLocator, shortcuts, markerPosition
    }: RegionsToolContext): Terminable => {
        const {project, timeline: {snapping}} = service
        const {selection, regionSelection, editing, boxAdapters, timelineBox, userEditingManager, audioUnitFreeze} = project
        const {engine, boxGraph, overlapResolver, trackFocus} = project
        const clipboardHandler = RegionsClipboard.createHandler({
            getEnabled: () => !engine.isPlaying.getValue(),
            getPosition: () => engine.position.getValue(),
            setPosition: position => engine.setPosition(position),
            editing,
            selection: regionSelection,
            boxGraph,
            boxAdapters,
            getTracks: () => manager.tracks().map(track => track.trackBoxAdapter),
            getFocusedTrack: () => trackFocus.track,
            overlapResolver
        })
        const pointer = {clientX: 0, clientY: 0, inside: false}
        let fadeDragging = false
        const hoverAudioRegion = (target: Nullable<RegionCaptureTarget>, clientX: number) => {
            if (fadeDragging) {return}
            const unit = range.xToUnit(clientX - element.getBoundingClientRect().left)
            const region = isDefined(target) && target.type === "region" ? target.region : null
            manager.hoveredAudioRegion.wrap(isInstanceOf(region, AudioRegionBoxAdapter)
                && region.position <= unit && unit < region.complete ? region : null)
        }
        const fadeHandleOf = (target: Nullable<RegionCaptureTarget>): Nullable<{ region: AudioRegionBoxAdapter, part: AudioFadeHandles.Part }> => {
            if (!isDefined(target) || target.type !== "region") {return null}
            switch (target.part) {
                case "fading-in":
                case "fading-in-slope":
                case "fading-out":
                case "fading-out-slope":
                    return {region: target.region, part: target.part}
                default:
                    return null
            }
        }
        const fadeHover: { handle: Nullable<{ region: AudioRegionBoxAdapter, part: AudioFadeHandles.Part }> } = {handle: null}
        const showFadeValue = (region: AudioRegionBoxAdapter, part: AudioFadeHandles.Part): void => {
            const layers = Layers.get(element)
            layers.textTooltip.forceHide()
            layers.valueTooltip.show(() => ({
                ...AudioFadeHandles.printValue(region, part), clientX: pointer.clientX + 12, clientY: pointer.clientY + 16
            }))
        }
        // as a knob: the value shows while the pointer rests on a fade handle and stays through its drag
        const hoverFadeHandle = (target: Nullable<RegionCaptureTarget>): void => {
            if (fadeDragging) {return}
            const handle = fadeHandleOf(target)
            const current = fadeHover.handle
            if (handle?.region === current?.region && handle?.part === current?.part) {return}
            fadeHover.handle = handle
            if (isDefined(handle)) {showFadeValue(handle.region, handle.part)} else {Layers.get(element).valueTooltip.hide()}
        }
        const holdFadeHover = (process: Dragging.Process, region: AudioRegionBoxAdapter,
                               part: AudioFadeHandles.Part): Option<Dragging.Process> => {
            fadeDragging = true
            fadeHover.handle = {region, part}
            showFadeValue(region, part)
            return Option.wrap({
                ...process,
                update: event => {
                    process.update(event)
                    pointer.clientX = event.clientX
                    pointer.clientY = event.clientY
                },
                finally: () => {
                    fadeDragging = false
                    if (pointer.inside) {
                        const target = capturing.capturePoint(pointer.clientX, pointer.clientY)
                        hoverAudioRegion(target, pointer.clientX)
                        hoverFadeHandle(target)
                    } else {
                        manager.hoveredAudioRegion.clear()
                        hoverFadeHandle(null)
                    }
                }
            })
        }
        const startMove = (event: PointerEvent, reference: AnyRegionBoxAdapter, click: Exec): Option<Dragging.Process> => {
            const clientRect = element.getBoundingClientRect()
            const pointerPulse = range.xToUnit(event.clientX - clientRect.left)
            const pointerIndex = manager.globalToIndex(event.clientY)
            return RegionMoveModifier.create(manager, regionSelection,
                {element, snapping, pointerPulse, pointerIndex, reference})
                .flatMap(modifier => manager.startRegionModifier(Option.wrap(modifier)).map(process => {
                    const preview = new Terminator()
                    const state: { dragging: boolean, hover: Option<AudioRegionDrop.Hover> } = {dragging: false, hover: Option.None}
                    const hover = (next: Option<AudioRegionDrop.Hover>): void => {
                        const previous = state.hover.mapOr(({element}) => element, null)
                        const current = next.mapOr(({element}) => element, null)
                        if (previous === current) {return}
                        if (isDefined(previous)) {AudioRegionDrop.highlight(previous, false)}
                        if (isDefined(current)) {AudioRegionDrop.highlight(current, true)}
                        state.hover = next
                    }
                    return {
                        update: (dragEvent: Dragging.Event) => {
                            if (!state.dragging) {
                                const distance = Math.hypot(dragEvent.clientX - event.clientX, dragEvent.clientY - event.clientY)
                                if (distance < MoveThreshold) {return}
                                state.dragging = true
                                const overlay = NewTrackPreview({lifecycle: preview, manager, range, modifier})
                                element.appendChild(overlay)
                                preview.own({terminate: () => overlay.remove()})
                            }
                            hover(isInstanceOf(reference, AudioRegionBoxAdapter)
                                ? AudioRegionDrop.find(element.ownerDocument, dragEvent.clientX, dragEvent.clientY)
                                : Option.None)
                            process.update(state.hover.isEmpty() ? dragEvent
                                : {...dragEvent, clientX: event.clientX, clientY: event.clientY})
                            const cursor = modifier.copy || state.hover.nonEmpty() ? Cursor.CopyRegion : Cursor.MoveRegion
                            Surface.forEach(surface => CssUtils.setCursor(cursor, surface.owner.document))
                        },
                        approve: () => {
                            if (state.hover.nonEmpty() && isInstanceOf(reference, AudioRegionBoxAdapter)) {
                                process.cancel?.()
                                const {drop} = state.hover.unwrap()
                                const {start, end} = AudioRegionWindow.of(reference, project.tempoMap)
                                reference.optFile.ifSome(file => drop({file: file.box, start, end}))
                            } else if (state.dragging) {
                                process.approve?.()
                            } else {
                                process.cancel?.()
                                click()
                            }
                        },
                        cancel: () => process.cancel?.(),
                        finally: () => {
                            hover(Option.None)
                            preview.terminate()
                            process.finally?.()
                        }
                    }
                }))
        }
        const emptyLaneHint = () => ({
            clientX: pointer.clientX + 8, clientY: pointer.clientY + 16, text: "Double-click to create a note-region"
        })
        const press: { armed: boolean, target: Nullable<RegionCaptureTarget>, clientX: number, clientY: number } = {
            armed: false, target: null, clientX: 0, clientY: 0
        }
        const focusTarget = (target: Nullable<RegionCaptureTarget>): void => {
            trackFocus.clear()
            if (target === null) {return}
            if (target.type === "region") {
                target.region.trackBoxAdapter.ifSome(track => trackFocus.focus(track))
                const optDeviceChain = target.region.trackBoxAdapter
                    .flatMap(track => track.optAudioUnit)
                    .map(unit => unit.editing)
                const switchDeviceChain = optDeviceChain
                    .mapOr(vertex => !userEditingManager.audioUnit.isEditing(vertex), false)
                // If the ContentEditor panel is open, clicking a region
                // (whether already selected or not) brings it into
                // edit-mode. No-op when that region is already the
                // current edit target.
                const switchRegion = service.panelLayout.getByType(PanelType.ContentEditor).isVisible
                    && !userEditingManager.timeline.isEditing(target.region.box)
                if (switchDeviceChain || switchRegion) {
                    // Sealed into its own history entry: the edit pointers write unmarked, and a leftover
                    // unmarked pending is folded into the NEXT marked modify, so an unsealed switch rides along
                    // with whatever the user edits next and undoing that edit jumps region and device chain back.
                    editing.modify(() => {
                        if (switchDeviceChain) {userEditingManager.audioUnit.edit(optDeviceChain.unwrap("editing"))}
                        if (switchRegion) {userEditingManager.timeline.edit(target.region.box)}
                    })
                }
            } else if (target.type === "track") {
                trackFocus.focus(target.track.trackBoxAdapter)
            }
        }
        const trackPress: { down: Nullable<PointerEvent>, anchor: Option<AudioUnitBox> } = {down: null, anchor: Option.None}
        const lifecycle = new Terminator()
        lifecycle.ownAll(
            // capture phase: the range anchor is read before the press switches the edited track
            Events.subscribe(element, "pointerdown", (event: PointerEvent) => {
                trackPress.down = Events.isPrimaryButton(event) && !event.altKey ? event : null
                trackPress.anchor = TrackGrouping.editedTrack(project)
            }, {capture: true}),
            Events.subscribe(element, "pointerup", (event: PointerEvent) => {
                const down = trackPress.down
                trackPress.down = null
                if (!isDefined(down) || event.altKey
                    || Math.hypot(event.clientX - down.clientX, event.clientY - down.clientY) >= MoveThreshold) {return}
                const target = capturing.captureEvent(down)
                const unit: Option<AudioUnitBox> = target?.type === "region"
                    ? target.region.trackBoxAdapter.flatMap(track => track.optAudioUnit)
                    : target?.type === "track" ? target.track.audioUnitBoxAdapter.map(adapter => adapter.box) : Option.None
                const press = TrackGrouping.trackPressOf(down)
                unit.ifSome(box => TrackGrouping.pressTrack(project, box, press, trackPress.anchor)?.())
            }),
            ClipboardManager.install(element, clipboardHandler),
            shortcuts.register(RegionsShortcuts["select-all"].shortcut, () => {
                regionSelection.select(...manager.tracks()
                    .filter(track => !track.audioUnitBoxAdapter.mapOr(unit => audioUnitFreeze.isFrozen(unit), false))
                    .flatMap(({trackBoxAdapter: {regions}}) => regions.collection.asArray()))
            }),
            shortcuts.register(RegionsShortcuts["duplicate-regions"].shortcut,
                () => RegionDuplication.duplicateSelected(project)),
            shortcuts.register(RegionsShortcuts["deselect-all"].shortcut, () => regionSelection.deselectAll()),
            shortcuts.register(RegionsShortcuts["delete-selection"].shortcut, () => {
                const selected = regionSelection.selected()
                if (selected.length === 0) {return false}
                editing.modify(() => selected.forEach(region => region.box.delete()))
                return true
            }),
            shortcuts.register(RegionsShortcuts["toggle-mute"].shortcut, () => {
                const selected = regionSelection.selected()
                if (selected.length === 0) {return false}
                editing.modify(() => selected.forEach(({box: {mute}}) => mute.toggle()))
                return true
            }),
            shortcuts.register(RegionsShortcuts["loop-selection"].shortcut, () =>
                loopRegionSelection(editing, timelineBox, regionSelection)),
            installRegionContextMenu({timelineBox, element, service, capturing, selection: regionSelection, range}),
            Events.subscribe(element, "pointerdown", (event: PointerEvent) => {
                press.armed = Events.isPrimaryButton(event)
                press.target = capturing.captureEvent(event)
                press.clientX = event.clientX
                press.clientY = event.clientY
                if (!press.armed) {focusTarget(press.target)}
            }),
            Events.subscribe(element, "pointerup", (event: PointerEvent) => {
                if (!press.armed) {return}
                press.armed = false
                if (Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) < MoveThreshold) {focusTarget(press.target)}
            }),
            Events.subscribe(element, "pointermove", (event: PointerEvent) => {
                pointer.clientX = event.clientX
                pointer.clientY = event.clientY
                pointer.inside = true
                const target = capturing.captureEvent(event)
                hoverAudioRegion(target, event.clientX)
                if (fadeDragging) {return}
                hoverFadeHandle(target)
                const tooltip = Layers.get(element).textTooltip
                if (TextTooltip.enabled && StudioPreferences.settings.visibility["visible-help-hints"] && target?.type === "track" && target.track.trackBoxAdapter.type === TrackType.Notes
                    && target.track.trackBoxAdapter.regions.collection.length() === 0) {
                    tooltip.show(emptyLaneHint)
                } else {
                    tooltip.hide()
                }
            }),
            Events.subscribe(element, "pointerleave", () => {
                pointer.inside = false
                if (!fadeDragging) {manager.hoveredAudioRegion.clear()}
                hoverFadeHandle(null)
                Layers.get(element).textTooltip.hide()
            }),
            Events.subscribe(scrollContainer, "scroll", () => {
                if (!pointer.inside) {return}
                const {clientX, clientY} = pointer
                hoverAudioRegion(capturing.capturePoint(clientX, clientY), clientX)
            }),
            Events.subscribeDblDwn(element, event => {
                const target = capturing.captureEvent(event)
                if (target === null) {return}
                if (target?.type === "region") {
                    editing.modify(() => {
                        userEditingManager.timeline.edit(target.region.box)
                        service.panelLayout.showIfAvailable(PanelType.ContentEditor)
                    })
                } else if (target.type === "track") {
                    if (target.track.audioUnitBoxAdapter.mapOr(unit => audioUnitFreeze.isFrozen(unit), false)) {return}
                    const {trackBoxAdapter} = target.track
                    const x = event.clientX - element.getBoundingClientRect().left
                    let {position, complete} = snapping.xToBarInterval(x)
                    position = Math.max(position,
                        (trackBoxAdapter.regions.collection
                            .lowerEqual(position)?.complete ?? Number.NEGATIVE_INFINITY))
                    complete = Math.min(complete,
                        (trackBoxAdapter.regions.collection
                            .greaterEqual(position + 1)?.position ?? Number.POSITIVE_INFINITY))
                    if (complete <= position) {return}
                    editing.modify(() => project.api.createTrackRegion(trackBoxAdapter.box, position, complete - position)
                        .ifSome(region => {
                            selection.select(region)
                            userEditingManager.timeline.edit(region)
                            service.panelLayout.showIfAvailable(PanelType.ContentEditor)
                        }))
                }
            }),
            Dragging.attach(element, (event: PointerEvent) => {
                const target = capturing.captureEvent(event)
                if (target === null) {
                    if (Keyboard.isControlKey(event)) {
                        const trackIndex = manager.globalToIndex(event.clientY)
                        if (trackIndex === manager.numTracks()) {return Option.None}
                        return Option.wrap({
                            update: EmptyExec // TODO Create Region
                        })
                    } else {
                        return Option.None
                    }
                } else if (target.type === "region" && event.altKey) {
                    if (!regionSelection.isSelected(target.region)) {
                        regionSelection.deselectAll()
                        regionSelection.select(target.region)
                    }
                    const clientRect = element.getBoundingClientRect()
                    const pointerPulse = snapping.xToUnitRound(event.clientX - clientRect.left)
                    const cut = () => editing.modify(() => regionSelection.selected()
                        .slice()
                        .forEach(region => RegionEditing.cut(region, pointerPulse, !event.shiftKey)))
                    const move = startMove(event, target.region, cut)
                    if (move.nonEmpty()) {return move}
                    cut()
                    return Option.wrap({update: EmptyExec}) // prevent selection or tools
                }
                return Option.None
            })
        )
        const selectionRectangle: Element = (
                <SelectionRectangle target={element}
                                    lifecycle={lifecycle}
                                    selection={regionSelection}
                                    locator={regionLocator}
                                    xAxis={range.valueAxis}
                                    yAxis={{
                                        axisToValue: y => clamp(y + scrollContainer.scrollTop,
                                            0, scrollContainer.scrollTop + element.scrollHeight),
                                        valueToAxis: value => value - scrollContainer.scrollTop
                                    }}
                />
        )
        element.appendChild(selectionRectangle)
        lifecycle.ownAll(
            installCursor(element, capturing, {
                get: (target: Nullable<RegionCaptureTarget>, event: CursorEvent) => {
                    const units = snapping.xToUnitRound(event.clientX - element.getBoundingClientRect().left)
                    markerPosition.setValue(
                        event.altKey && target !== null && target.type === "region"
                        && target.region.position < units && units < target.region.complete
                            ? units
                            : null)
                    return target === null || target.type === "track"
                        ? null
                        : event.altKey
                            ? Cursor.Scissors
                            : CursorMap[target.part]
                },
                leave: () => markerPosition.setValue(null)
            }),
            Dragging.attach(element, (event: PointerEvent) => {
                    const target: Nullable<RegionCaptureTarget> = capturing.captureEvent(event)
                    if (target === null || target.type !== "region") {return Option.None}
                    const clientRect = element.getBoundingClientRect()
                    const pointerPulse = range.xToUnit(event.clientX - clientRect.left)
                    const reference = target.region
                    switch (target.part) {
                        case "start":
                            return manager.startRegionModifier(RegionStartModifier.create(regionSelection.selected(),
                                {project, element, snapping, pointerPulse, reference}))
                        case "complete":
                            return manager.startRegionModifier(RegionDurationModifier.create(regionSelection.selected(),
                                {project, element, snapping, pointerPulse, bounds: [reference.position, reference.complete]}))
                        case "position":
                            return startMove(event, reference, EmptyExec)
                        case "content-start":
                            return manager.startRegionModifier(RegionContentStartModifier.create(regionSelection.selected(),
                                {project, element, snapping, pointerPulse, reference}))
                        case "loop-duration":
                            return manager.startRegionModifier(RegionLoopDurationModifier.create(regionSelection.selected(),
                                {project, element, snapping, pointerPulse, reference}))
                        case "fading-in":
                        case "fading-in-slope":
                        case "fading-out-slope":
                        case "fading-out": {
                            const {region: audioRegion, track} = target
                            const isFadeIn = target.part === "fading-in" || target.part === "fading-in-slope"
                            const {duration, fading} = audioRegion
                            const slopeHandle = target.part === "fading-in-slope" || target.part === "fading-out-slope"
                            if (slopeHandle) {
                                const startX = event.clientX, startY = event.clientY
                                const fadeLength = (isFadeIn ? fading.in : fading.out) * AudioFadeHandles.scale(fading, duration)
                                const fadeWidth = Math.abs(range.unitToX(audioRegion.position + fadeLength)
                                    - range.unitToX(audioRegion.position))
                                const drag = AudioFadeCurveDrag.create(audioRegion, isFadeIn, fadeWidth, track.size, editing)
                                return holdFadeHover({
                                    update: dragEvent => drag.update(
                                        dragEvent.clientX - startX, dragEvent.clientY - startY, dragEvent.shiftKey),
                                    approve: () => drag.approve(),
                                    cancel: () => drag.cancel()
                                }, audioRegion, target.part)
                            }
                            const startPointer = range.xToUnit(event.clientX - clientRect.left)
                            const drag = AudioFadeLengthDrag.create(fading, duration, isFadeIn, startPointer, editing)
                            return holdFadeHover({
                                update: (dragEvent: Dragging.Event) =>
                                    drag.update(range.xToUnit(dragEvent.clientX - clientRect.left), dragEvent.shiftKey),
                                approve: () => drag.approve(),
                                cancel: () => drag.cancel()
                            }, audioRegion, target.part)
                        }
                        default: {
                            return Unhandled(target)
                        }
                    }
                }, {permanentUpdates: true}
            ),
            {
                terminate: () => {
                    selectionRectangle.remove()
                    manager.hoveredAudioRegion.clear()
                    markerPosition.setValue(null)
                    Layers.get(element).valueTooltip.hide()
                    Layers.get(element).textTooltip.hide()
                }
            }
        )
        return lifecycle
    }
}
