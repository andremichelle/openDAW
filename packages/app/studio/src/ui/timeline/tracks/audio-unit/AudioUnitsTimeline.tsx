import css from "./AudioUnitsTimeline.sass?inline"
import {TutorialTargets} from "@/tutorial/TutorialTargets"
import {WheelScrolling} from "@/ui/timeline/WheelScrolling"
import {
    asInstanceOf, DefaultObservableValue, Errors, int, isInstanceOf, isNotNull, Lifecycle, Option, RuntimeNotifier, UUID
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {StudioService} from "@/service/StudioService.ts"
import {Scroller} from "@/ui/components/Scroller.tsx"
import {ScrollModel} from "@/ui/components/ScrollModel.ts"
import {TrackFactory, TracksManager} from "@/ui/timeline/tracks/audio-unit/TracksManager.ts"
import {Track} from "./Track"
import {ModulatorTrack} from "./ModulatorTrack"
import {RegionsArea} from "./regions/RegionsArea.tsx"
import {ClipsArea} from "./clips/ClipsArea.tsx"
import {
    AudioUnitBoxAdapter,
    InstrumentFactories,
    ModulatorBoxAdapter,
    PlayfieldPads,
    TrackBoxAdapter
} from "@opendaw/studio-adapters"
import {AnimationFrame, Events, Html} from "@opendaw/lib-dom"
import {ExtraSpace} from "./Constants.ts"
import {HeadersArea} from "@/ui/timeline/tracks/audio-unit/headers/HeadersArea"
import {AudioUnitsClipboard, ClipboardManager} from "@opendaw/studio-core"
import {AudioUnitBox, InstrumentCompositeCellBox, PlayfieldDeviceBox} from "@opendaw/studio-boxes"
import {InstrumentDeviceSchemaBox} from "@opendaw/lib-box"
import {DragAndDrop} from "@/ui/DragAndDrop"
import {AnyDragData} from "@/ui/AnyDragData"
import {installAutoScroll} from "@/ui/AutoScroll"
import {Config} from "@/ui/timeline/Config"
import {UnitInsertion} from "./UnitInsertion"
import {PresetApplication} from "@/ui/browse/PresetApplication"
import {SpotlightCreate} from "@/ui/spotlight/SpotlightCreate"
import {SoundfontImport} from "@/ui/browse/SoundfontImport"
import {CreateTrackButtons} from "@/ui/browse/CreateTrackButtons"
import {TourAnchors} from "@/ui/tour/TourAnchors"
import {TrackGrouping} from "@/ui/timeline/tracks/audio-unit/TrackGrouping"

const className = Html.adoptStyleSheet(css, "AudioUnitsTimeline")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

const presetFailed = (reason: unknown): void => {
    if (Errors.isAbort(reason)) {return}
    console.warn(reason)
    RuntimeNotifier.notify({message: "Cannot load preset.", icon: "Warning"})
}

export const AudioUnitsTimeline = ({lifecycle, service}: Construct) => {
    const {range} = service.timeline
    const {editing, boxGraph, rootBoxAdapter, userEditingManager, boxAdapters, api} = service.project
    const scrollModel = new ScrollModel()
    const createButtons: HTMLElement = (
        <div className="create-buttons" onInit={element => TourAnchors.register(lifecycle, element, "presets")}>
            <CreateTrackButtons lifecycle={lifecycle} service={service}
                                onInstrumentButton={button =>
                                    TutorialTargets.offer(lifecycle, TutorialTargets.addInstrument, button)}/>
        </div>
    )
    const extra: HTMLElement = (
        <div className="extra">
            {createButtons}
            <div className="region-area help-section">Drop instruments or samples here</div>
        </div>
    )
    const scroller: HTMLElement = <Scroller lifecycle={lifecycle} model={scrollModel} floating/>
    const scrollContainer: HTMLElement = (
        <div className="scrollable">
            <div className="fill"/>
            {extra}
        </div>
    )
    const factory: TrackFactory = {
        create: (manager: TracksManager,
                 lifecycle: Lifecycle,
                 audioUnitBoxAdapter: AudioUnitBoxAdapter,
                 trackBoxAdapter: TrackBoxAdapter,
                 unitHead: DefaultObservableValue<boolean>): HTMLElement => (
            <Track lifecycle={lifecycle}
                   service={service}
                   trackManager={manager}
                   audioUnitBoxAdapter={audioUnitBoxAdapter}
                   trackBoxAdapter={trackBoxAdapter}
                   unitHead={unitHead}/>
        ),
        createModulator: (manager: TracksManager,
                          lifecycle: Lifecycle,
                          _modulator: ModulatorBoxAdapter,
                          trackBoxAdapter: TrackBoxAdapter): HTMLElement => (
            <ModulatorTrack lifecycle={lifecycle}
                            service={service}
                            trackManager={manager}
                            trackBoxAdapter={trackBoxAdapter}/>
        )
    }
    const manager: TracksManager = lifecycle.own(new TracksManager(service, scrollContainer, scrollModel, factory))
    const insertLine: HTMLElement = <div className="unit-insert-line"/>
    // The insert slot among a device group's lanes for a pointer y: before the first lane whose vertical
    // center lies below it, else after the last.
    const trackInsertSlot = (members: ReadonlyArray<{element: HTMLElement}>, clientY: number): int => {
        const before = members.findIndex(({element: lane}) => {
            const rect = lane.getBoundingClientRect()
            return clientY < (rect.top + rect.bottom) / 2
        })
        return before === -1 ? members.length : before
    }
    const element: HTMLElement = (
        <div className={className} data-group-surface="timeline">
            <HeadersArea lifecycle={lifecycle}
                         service={service}
                         manager={manager}
                         scrollModel={scrollModel}/>
            <ClipsArea lifecycle={lifecycle}
                       service={service}
                       manager={manager}
                       scrollModel={scrollModel}
                       scrollContainer={scrollContainer}/>
            <RegionsArea lifecycle={lifecycle}
                         service={service}
                         manager={manager}
                         scrollModel={scrollModel}
                         scrollContainer={scrollContainer}
                         range={range}/>
            {scrollContainer}
            {scroller}
        </div>
    )
    const unitInsertion = new UnitInsertion(element, manager, rootBoxAdapter)
    const draggedPad = (dragData: AnyDragData): Option<InstrumentCompositeCellBox> => dragData.type !== "playfield-slot"
        ? Option.None
        : boxGraph.findBox(UUID.parse(dragData.uuid))
            .flatMap(box => isInstanceOf(box, PlayfieldDeviceBox) ? PlayfieldPads.padAt(box, dragData.index) : Option.None)
            .flatMap(pad => pad.instrument.pointerHub.incoming().length > 0 ? Option.wrap(pad) : Option.None)
    const isNewUnit = (dragData: AnyDragData): boolean =>
        (dragData.type === "instrument" && dragData.device !== null)
        || (dragData.type === "preset" && (dragData.category === "instrument" || dragData.category === "audio-unit"))
        || (dragData.type === "script" && dragData.script.target === "apparat")
        || dragData.type === "soundfont"
        || draggedPad(dragData).nonEmpty()
    lifecycle.ownAll(
        // The root sees drags over headers, lanes, gaps and the empty band alike, so a new unit can land
        // between any two units. The inner targets (effects onto a header, samples onto a lane) keep theirs.
        DragAndDrop.installTarget(element, {
            drag: (event: DragEvent, dragData: AnyDragData): boolean => {
                if (!isNewUnit(dragData)) {return false}
                unitInsertion.show(event.clientY)
                return true
            },
            drop: (event: DragEvent, dragData: AnyDragData) => {
                unitInsertion.hide()
                if (!isNewUnit(dragData)) {return}
                const anchor = unitInsertion.anchorAt(event.clientY)
                if (dragData.type === "playfield-slot") {
                    draggedPad(dragData).ifSome(pad => editing.modify(() => api.movePadToUnit(pad, Option.wrap(api.insertionBefore(anchor)))
                        .match({ok: unit => userEditingManager.audioUnit.edit(unit.editing), err: reason => console.warn(reason)})))
                } else if (dragData.type === "instrument" && dragData.device !== null) {
                    const factory = InstrumentFactories[dragData.device]
                    editing.modify(() => api.createInstrumentAt(factory, api.insertionBefore(anchor)))
                } else if (dragData.type === "preset") {
                    if (dragData.category === "audio-unit") {
                        PresetApplication.createNewAudioUnitFromRack(service, dragData.uuid, dragData.source, api.insertionBefore(anchor))
                            .catch(presetFailed)
                    } else if (isNotNull(dragData.device)) {
                        PresetApplication.createNewAudioUnitFromInstrument(
                            service, dragData.uuid, dragData.device, dragData.source, api.insertionBefore(anchor)).catch(presetFailed)
                    }
                } else if (dragData.type === "soundfont") {
                    SoundfontImport.run(service, dragData.soundfont, Option.None, (project, factory) => asInstanceOf(project.api
                        .createInstrumentAt(factory, project.api.insertionBefore(anchor)).instrumentBox,
                        InstrumentDeviceSchemaBox)).catch(console.warn)
                } else if (dragData.type === "script") {
                    SpotlightCreate.script(service, dragData.script, Option.wrap(project => {
                        return Option.wrap(project.api.createInstrumentAt(
                            SpotlightCreate.ScriptHosts.apparat, project.api.insertionBefore(anchor)).instrumentBox)
                    }))
                }
            },
            enter: () => {},
            leave: () => unitInsertion.hide()
        }),
        DragAndDrop.installTarget(scrollContainer, {
            drag: (event: DragEvent, dragData: AnyDragData): boolean => {
                if (dragData.type === "track") {
                    const members = manager.groupMembers(UUID.parse(dragData.uuid))
                    if (members.length < 2) {return false}
                    const position = members.findIndex(({trackBoxAdapter}) =>
                        UUID.toString(trackBoxAdapter.uuid) === dragData.uuid)
                    const slot = trackInsertSlot(members, event.clientY)
                    if (slot !== position && slot !== position + 1) {
                        const componentRect = element.getBoundingClientRect()
                        const anchorY = slot < members.length
                            ? members[slot].element.getBoundingClientRect().top
                            : members[members.length - 1].element.getBoundingClientRect().bottom
                        insertLine.style.top = `${anchorY - componentRect.top - 1}px`
                        if (!insertLine.isConnected) {element.appendChild(insertLine)}
                    } else if (insertLine.isConnected) {
                        insertLine.remove()
                    }
                    return true
                }
                return false
            },
            drop: (event: DragEvent, dragData: AnyDragData) => {
                if (insertLine.isConnected) {insertLine.remove()}
                if (dragData.type === "track") {
                    const members = manager.groupMembers(UUID.parse(dragData.uuid))
                    if (members.length < 2) {return}
                    const position = members.findIndex(({trackBoxAdapter}) =>
                        UUID.toString(trackBoxAdapter.uuid) === dragData.uuid)
                    const slot = trackInsertSlot(members, event.clientY)
                    if (slot === position || slot === position + 1) {return}
                    // Permute only the GROUP members' own index values, so every other track keeps its index.
                    const indexValues = members.map(({trackBoxAdapter}) => trackBoxAdapter.indexField.getValue())
                    const reordered = members.toSpliced(position, 1)
                    reordered.splice(slot > position ? slot - 1 : slot, 0, members[position])
                    editing.modify(() => reordered.forEach(({trackBoxAdapter}, order) =>
                        trackBoxAdapter.indexField.setValue(indexValues[order])))
                    return
                }
            },
            enter: () => {},
            leave: () => {
                if (insertLine.isConnected) {insertLine.remove()}
            }
        }),
        ClipboardManager.install(element, AudioUnitsClipboard.createHandler({
            getEnabled: () => true,
            editing,
            boxGraph,
            rootBoxAdapter,
            audioUnitEditing: userEditingManager.audioUnit,
            getEditedAudioUnit: () => userEditingManager.audioUnit.get().flatMap(vertex => {
                if (vertex.box.name === AudioUnitBox.ClassName) {
                    return Option.wrap(boxAdapters.adapterFor(vertex.box as AudioUnitBox, AudioUnitBoxAdapter))
                }
                return Option.None
            }),
            placePasted: unit => TrackGrouping.placePasted(service.project, unit)
        })),
        AnimationFrame.add(() => {
            // The ResizeObserver only tracks the visible size changes, not off-screen content,
            // so we take a simple approach to catch all changes.
            scrollModel.visibleSize = scrollContainer.clientHeight
            scrollModel.contentSize = scrollContainer.scrollHeight
        }),
        scrollModel.subscribe(({contentSize}) => {
            element.style.setProperty("--rest-top", `${contentSize === 0 ? 0 : contentSize}px`)
            element.style.setProperty("--rest-height", `${element.clientHeight - contentSize}px`)
        }),
        Events.subscribe(element, "pointerdown", (event: PointerEvent) => {
            if (!Events.isPrimaryButton(event) || event.clientY < extra.getBoundingClientRect().top) {return}
            if (!(event.target instanceof Node) || createButtons.contains(event.target) || scroller.contains(event.target)) {return}
            if (event.target instanceof Element && isNotNull(event.target.closest("button"))) {return}
            service.project.audioUnitSelection.deselectAll()
        }, {capture: true}),
        Events.subscribe(element, "wheel",(event: WheelEvent) => scrollModel.position += WheelScrolling.y(event), {passive: false}),
        scrollModel.subscribe(() => scrollContainer.scrollTop = scrollModel.position),
        Events.subscribe(scrollContainer, "scroll", () => scrollModel.position = scrollContainer.scrollTop),
        installAutoScroll(scrollContainer, (_deltaX, deltaY) => scrollModel.position += deltaY,
            {padding: [24, 0, 24, 0], ignorePointerSelector: Config.AutoScrollIgnore})
    )
    element.style.setProperty("--extra-space", `${ExtraSpace}px`)
    return element
}