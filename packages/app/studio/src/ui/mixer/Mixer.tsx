import css from "./Mixer.sass?inline"
import {DefaultObservableValue, isDefined, Lifecycle, MutableObservableOption, Option, Terminable, Terminator, UUID} from "@opendaw/lib-std"
import {TourAnchors} from "@/ui/tour/TourAnchors"
import {createElement} from "@opendaw/lib-jsx"
import {StudioService} from "@/service/StudioService.ts"
import {AudioUnitBoxAdapter, Devices} from "@opendaw/studio-adapters"
import {ChannelStrip} from "@/ui/mixer/ChannelStrip.tsx"
import {Vertex} from "@opendaw/lib-box"
import {Orientation, Scroller} from "@/ui/components/Scroller.tsx"
import {ScrollModel} from "@/ui/components/ScrollModel.ts"
import {installAutoScroll} from "@/ui/AutoScroll"
import {deferNextFrame, Events, Html} from "@opendaw/lib-dom"
import {AudioUnitsClipboard, ClipboardManager} from "@opendaw/studio-core"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {TrackGrouping} from "@/ui/timeline/tracks/audio-unit/TrackGrouping"
import {GroupRails} from "@/ui/timeline/tracks/audio-unit/GroupRails"
import {WheelScrolling} from "@/ui/timeline/WheelScrolling"
import {TouchGestures} from "@/ui/TouchGestures"
import {dynamicImportWithRetry} from "@/ui/components/dynamicImportWithRetry"
import {Icon} from "@/ui/components/Icon"
import {TextTooltip} from "@/ui/surface/TextTooltip"
import {IconSymbol} from "@opendaw/studio-enums"

const loadMasteringPanel = dynamicImportWithRetry(() => import("@/ui/mixer/MasteringPanel"))

const className = Html.adoptStyleSheet(css, "mixer")

type AudioUnitEntry = {
    adapter: AudioUnitBoxAdapter
    terminator: Terminator
    editor: Element
}

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

export const Mixer = ({lifecycle, service}: Construct) => {
    const project = service.project
    const sectionHeader = (kind: "midi" | "audio", label: string): HTMLElement => {
        const collapsed = project.userEditingManager.viewStates.mixerEffectsCollapsed(kind)
        const toggle: HTMLElement = (
            <div className="toggle">
                <Icon symbol={IconSymbol.Dropdown}/>
                <h5>{label}</h5>
            </div>
        )
        lifecycle.ownAll(
            Events.subscribe(toggle, "pointerdown", event => {
                event.stopPropagation()
                project.editing.modify(() => collapsed.setValue(!collapsed.getValue()), false)
            }),
            collapsed.catchupAndSubscribe(owner => toggle.classList.toggle("collapsed", owner.getValue())),
            TextTooltip.default(toggle, () => collapsed.getValue() ? `Expand ${label}` : `Collapse ${label}`)
        )
        return <div className="section">{toggle}</div>
    }
    const headers: HTMLElement = (
        <div className="headers">
            <h5/>
            {sectionHeader("midi", "MIDI FX")}
            <h5>Input</h5>
            {sectionHeader("audio", "Audio FX")}
            <h5>Sends</h5>
            <h5>Output</h5>
            <h5>Pan</h5>
            <h5>Volume</h5>
            <h5>Exclude</h5>
        </div>
    )
    const channelStripContainer: HTMLElement = (
        <div className="channel-strips">
            {headers}
        </div>
    )
    const channelStripWrapper: HTMLElement = (
        <div className="channel-strips-wrapper">
            {channelStripContainer}
        </div>
    )
    const scrollModel = new ScrollModel()
    const element: HTMLElement = (
        <div className={className} data-group-surface="mixer">
            {/*<TimelineNavigation lifecycle={lifecycle} service={service} />*/}
            {channelStripWrapper}
            <Scroller lifecycle={lifecycle} model={scrollModel} orientation={Orientation.horizontal} floating/>
        </div>
    )
    const updateScroller = (): void => {
        const visibleSize = element.clientWidth
        const contentSize = channelStripContainer.clientWidth
        scrollModel.visibleSize = visibleSize
        scrollModel.contentSize = contentSize
    }
    const audioUnits = UUID.newSet<AudioUnitEntry>(entry => entry.adapter.uuid)
    const anchorLifecycle = lifecycle.own(new Terminator())
    const groupRails = lifecycle.own(new GroupRails(project, channelStripContainer, true, unit => {
        audioUnits.opt(unit.address.uuid).ifSome(({editor}) => {
            scrollModel.position += editor.getBoundingClientRect().left - channelStripWrapper.getBoundingClientRect().left
        })
    }))
    const mastering = new DefaultObservableValue(false)
    const masteringLifecycle = lifecycle.own(new Terminator())
    const masteringPanel = new MutableObservableOption<HTMLElement>()
    const revealMastering = new DefaultObservableValue(false)
    const toggleMastering = async (open: boolean): Promise<void> => {
        masteringLifecycle.terminate()
        masteringPanel.ifSome(panel => panel.remove())
        masteringPanel.clear()
        const outputUnit = audioUnits.values().find(({adapter}) => adapter.isOutput)
        if (open && isDefined(outputUnit)) {
            const {MasteringPanel} = await loadMasteringPanel()
            if (!mastering.getValue()) {return}
            masteringPanel.wrap(MasteringPanel({lifecycle: masteringLifecycle, service, outputUnit: outputUnit.adapter}))
            revealMastering.setValue(true)
        }
        updateDom.request()
    }
    const updateDom = deferNextFrame(() => {
        channelStripContainer.appendChild(headers)
        const layout = project.audioUnitLayout.snapshot
        const sorted = layout.visibleRows.flatMap(row => audioUnits.opt(row.unit.address.uuid).mapOr(entry => [entry], []))
        const visible = new Set(sorted.map(({editor}) => editor))
        audioUnits.values().forEach(({editor}) => {if (!visible.has(editor)) {editor.remove()}})
        sorted.forEach(({editor}, index) => {
            if (editor instanceof HTMLElement) {editor.style.gridColumn = String(index + 2)}
            channelStripContainer.appendChild(editor)
        })
        masteringPanel.ifSome(panel => {
            const outputIndex = sorted.findIndex(({adapter}) => adapter.isOutput)
            panel.style.gridColumn = String(outputIndex + 3)
            panel.style.gridRow = "2 / 11"
            channelStripContainer.appendChild(panel)
        })
        groupRails.update(layout.boundaries, unit => layout.hasMembers(unit))
        anchorLifecycle.terminate()
        const first = sorted.at(0)
        if (isDefined(first)) {TourAnchors.register(anchorLifecycle, first.editor, "mixer")}
        updateScroller()
        if (revealMastering.getValue()) {
            revealMastering.setValue(false)
            masteringPanel.ifSome(panel => panel.scrollIntoView({behavior: "smooth", inline: "end", block: "nearest"}))
        }
    })
    const refreshEditingIndicators = () => audioUnits.values().forEach(({adapter, editor}) => {
        editor.classList.toggle("selected", project.audioUnitSelection.isSelected(adapter.box))
        editor.classList.toggle("line-active", TrackGrouping.isTrackLineActive(project, adapter.box))
        editor.classList.toggle("editing", TrackGrouping.isTrackEdited(project, adapter.box))
    })
    let scrollIntoViewEnabled: boolean = true
    const {editing, boxGraph, rootBoxAdapter, userEditingManager, boxAdapters} = project
    TouchGestures.enable(element)
    lifecycle.ownAll(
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
            placePasted: unit => TrackGrouping.placePasted(project, unit)
        })),
        project.rootBoxAdapter.audioUnits.catchupAndSubscribe({
            onAdd: (adapter: AudioUnitBoxAdapter) => {
                const terminator = lifecycle.spawn()
                const editor: HTMLElement = <ChannelStrip lifecycle={terminator} service={service} adapter={adapter}
                                                          compact={false} mastering={mastering}/>
                editor.dataset.unit = UUID.toString(adapter.uuid)
                TrackGrouping.installTrackSelection(terminator, project, editor, adapter.box, () => {})
                terminator.ownAll(
                    Events.subscribe(editor, "pointerdown", (event: PointerEvent) => {
                        scrollIntoViewEnabled = false
                        if (event.target instanceof Element && isDefined(event.target.closest("[data-mixer-devices]"))) {return}
                        if (TrackGrouping.editsOnPress(project, adapter.box, event) && !project.userEditingManager.audioUnit.isEditing(adapter.box.editing)) {
                            project.userEditingManager.audioUnit.edit(adapter.box.editing)
                        }
                    }),
                    Events.subscribe(editor, "pointerup", () => scrollIntoViewEnabled = true)
                )
                audioUnits.add({adapter, terminator, editor})
                updateDom.request()
            },
            onRemove: (adapter: AudioUnitBoxAdapter) => {
                const {editor, terminator} = audioUnits.removeByKey(adapter.uuid)
                terminator.terminate()
                editor.remove()
                updateDom.request()
            },
            onReorder: (_adapter: AudioUnitBoxAdapter) => updateDom.request()
        }),
        project.audioUnitLayout.value.subscribe(() => {
            updateDom.request()
            refreshEditingIndicators()
        }),
        project.audioUnitSelection.subscribe({onSelected: refreshEditingIndicators, onDeselected: refreshEditingIndicators}),
        project.userEditingManager.audioUnit.catchupAndSubscribe(optVertex => optVertex.match({
            none: refreshEditingIndicators,
            some: (vertex: Vertex) => {
                refreshEditingIndicators()
                const uuid = project.boxAdapters.adapterFor(vertex.box, Devices.isHost).audioUnitBoxAdapter().uuid
                audioUnits.opt(uuid).ifSome(({editor}) => {
                    if (scrollIntoViewEnabled) {
                        editor.scrollIntoView({behavior: "smooth", inline: "center"})
                    }
                })
            }
        })),
        mastering.subscribe(owner => toggleMastering(owner.getValue()).finally()),
        Html.watchResize(element, updateScroller),
        Events.subscribe(headers, "pointerdown", () => project.userEditingManager.audioUnit.clear()),
        Events.subscribe(element, "wheel", (event: WheelEvent) => {
            if (event.altKey) {
                event.preventDefault()
                event.stopPropagation()
                scrollModel.position += WheelScrolling.y(event)
                return
            }
            scrollModel.position += WheelScrolling.x(event)
        }, {passive: false}),
        (() => {
            let ignore = false
            return Terminable.many(
                scrollModel.subscribe(() => {
                    if (ignore) {return}
                    channelStripWrapper.scrollLeft = scrollModel.position
                }),
                Events.subscribe(channelStripWrapper, "scroll", () => {
                    ignore = true
                    scrollModel.position = channelStripWrapper.scrollLeft
                    ignore = false
                }, {capture: true, passive: false})
            )
        })(),
        installAutoScroll(channelStripWrapper, (deltaX, _deltaY) => scrollModel.position += deltaX, {padding: [0, 32, 0, 0]})
    )
    return element
}