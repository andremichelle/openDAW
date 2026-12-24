import css from "./DevicePanel.sass?inline"
import {
    asDefined,
    clamp,
    isAbsent,
    isDefined,
    isInstanceOf,
    isNotNull,
    Lifecycle,
    MutableObservableOption,
    Nullable,
    ObservableOption,
    Option,
    Provider,
    Terminable,
    Terminator,
    UUID
} from "@opendaw/lib-std"
import {appendChildren, createElement, JsxValue} from "@opendaw/lib-jsx"
import {StudioService} from "@/service/StudioService"
import {AudioUnitBox, BoxVisitor, InstrumentCompositeCellBox, PlayfieldSampleBox} from "@opendaw/studio-boxes"
import {
    AudioEffectDeviceAdapter,
    AudioUnitInputAdapter,
    DeviceHost,
    Devices,
    EffectDeviceBoxAdapter,
    IndexedBoxAdapterCollection,
    InstrumentCompositeCellBoxAdapter,
    MidiEffectDeviceAdapter,
    PlayfieldSampleBoxAdapter
} from "@opendaw/studio-adapters"
import {ScrollModel} from "@/ui/components/ScrollModel.ts"
import {Orientation, Scroller} from "@/ui/components/Scroller"
import {DeviceMidiMeter} from "@/ui/devices/panel/DeviceMidiMeter.tsx"
import {ChannelStrip} from "@/ui/mixer/ChannelStrip"
import {installAutoScroll} from "@/ui/AutoScroll"
import {AnimationFrame, deferNextFrame, Events, Html, Keyboard, ShortcutManager} from "@opendaw/lib-dom"
import {DevicePanelShortcuts} from "@/ui/shortcuts/DevicePanelShortcuts"
import {DevicePanelDragAndDrop} from "@/ui/devices/DevicePanelDragAndDrop"
import {CompositeCellEditor} from "@/ui/devices/CompositeCellEditor"
import {MenuItems} from "@/ui/devices/menu-items"
import {NoAudioUnitSelectedPlaceholder} from "@/ui/devices/panel/NoAudioUnitSelectedPlaceholder"
import {DeviceMount} from "@/ui/devices/panel/DeviceMount"
import {ChildReconciler} from "@/ui/devices/panel/ChildReconciler"
import {Box} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {DevicesClipboard, Project, ProjectProfile} from "@opendaw/studio-core"
import {ShadertoyPreview} from "@/ui/devices/panel/ShadertoyPreview"
import {GlobalShortcuts} from "@/ui/shortcuts/GlobalShortcuts"
import {WheelScrolling} from "@/ui/timeline/WheelScrolling"
import {TouchGestures} from "@/ui/TouchGestures"
import {InsertButton} from "@/ui/devices/panel/InsertButton"
import {DeviceDialog} from "@/ui/browse/DeviceDialog"
import {DeviceSlot} from "@/ui/browse/DeviceSlot"

const className = Html.adoptStyleSheet(css, "DevicePanel")

// the height the devices are made for
const StageHeight = 240
const MaxScale = 3.0
// the insert buttons beside a device
const SideSpace = 64

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
}

type Context = { deviceHost: DeviceHost, instrument: ObservableOption<AudioUnitInputAdapter> }

type InsertSlot = { readonly element: HTMLElement, slot: Provider<DeviceSlot> }

export const DevicePanel = ({lifecycle, service}: Construct) => {
    const cellContainer: HTMLElement = <div className="cell-container"/>
    const midiEffectsContainer: HTMLElement = <div className="midi-container"/>
    const instrumentContainer: HTMLElement = <div className="source-container"/>
    const audioEffectsContainer: HTMLElement = <div className="audio-container"/>
    const channelStripContainer: HTMLElement = <div className="channel-strip-container"/>
    const noAudioUnitSelectedPlaceholder: HTMLElement = (
        <NoAudioUnitSelectedPlaceholder lifecycle={lifecycle} service={service}/>
    )
    const insertSlots = new Map<string, InsertSlot>()
    const insertButton = (key: string, slot: Provider<DeviceSlot>): HTMLElement => {
        const existing = insertSlots.get(key)
        if (isDefined(existing)) {
            existing.slot = slot
            return existing.element
        }
        const entry = {
            element: InsertButton({onClick: () => DeviceDialog.open(service, entry.slot())}),
            slot
        }
        insertSlots.set(key, entry)
        return entry.element
    }
    const insertButtons = (host: DeviceHost, accepts: "audio" | "midi",
                           adapters: ReadonlyArray<EffectDeviceBoxAdapter>,
                           editor: (uuid: UUID.Bytes) => JsxValue): Array<JsxValue> => [
        insertButton(`${accepts}:lead`, () => ({type: "insert", host, accepts, index: 0})),
        ...adapters.flatMap(adapter => [
            editor(adapter.uuid),
            insertButton(`${accepts}:${UUID.toString(adapter.uuid)}`,
                () => ({type: "insert", host, accepts, index: adapter.indexField.getValue() + 1}))
        ])
    ]
    const containers: HTMLElement = (
        <div className="containers">
            {cellContainer}
            {midiEffectsContainer}
            {instrumentContainer}
            {audioEffectsContainer}
        </div>
    )
    const devices: HTMLElement = (
        <div className="editors">
            {containers}
            {noAudioUnitSelectedPlaceholder}
        </div>
    )
    const scrollModel = new ScrollModel()
    let scale = 1.0
    const updateScroller = (): void => {
        scrollModel.visibleSize = devices.clientWidth
        scrollModel.contentSize = containers.clientWidth
    }

    const getContext = (project: Project, box: Box): Context => {
        const deviceHost = project.boxAdapters.adapterFor(box, Devices.isHost)
        return asDefined(box.accept<BoxVisitor<Context>>({
            visitAudioUnitBox: (_box: AudioUnitBox): Context => ({
                deviceHost,
                instrument: deviceHost.audioUnitBoxAdapter().input.adapter()
            }),
            visitPlayfieldSampleBox: (box: PlayfieldSampleBox): Context => ({
                deviceHost,
                instrument: new MutableObservableOption(project.boxAdapters.adapterFor(box, PlayfieldSampleBoxAdapter))
            }),
            // A composite ENTRY is a host in its own right, but hosts no instrument: its signal comes from the
            // composite. The instrument slot shows the way back out instead (see `updateDom`).
            visitAudioEffectCompositeCellBox: (): Context => ({deviceHost, instrument: new MutableObservableOption()}),
            // a bundler hosts its chain and no instrument, like a composite entry
            visitAudioFxBundlerBox: (): Context => ({deviceHost, instrument: new MutableObservableOption()}),
            visitMidiFxBundlerBox: (): Context => ({deviceHost, instrument: new MutableObservableOption()}),
            visitInstrumentCompositeCellBox: (box: InstrumentCompositeCellBox): Context => ({
                deviceHost,
                instrument: project.boxAdapters.adapterFor(box, InstrumentCompositeCellBoxAdapter).input.adapter()
            })
        }))
    }

    const chainLifecycle = lifecycle.own(new Terminator())
    const mounts = UUID.newSet<DeviceMount>(({uuid}) => uuid)
    const pendingReveal = new MutableObservableOption<UUID.Bytes>()
    const revealPending = (): void => pendingReveal.ifSome(uuid => {
        mounts.opt(uuid).match({
            none: () => pendingReveal.clear(),
            some: mount => {
                const editor = mount.editor()
                if (!isInstanceOf(editor, Element) || !editor.isConnected || devices.clientWidth === 0) {return}
                pendingReveal.clear()
                const offset = (editor.getBoundingClientRect().left - containers.getBoundingClientRect().left) / scale
                scrollModel.position = offset - (devices.clientWidth - editor.clientWidth) / 2
            }
        })
    })
    const updateDom = lifecycle.own(deferNextFrame(() => {
        // Emptying the containers detaches the focused device header, and the browser drops focus to <body>. The
        // panel's Ctrl+D context is focus-scoped, so without restoring it the next press falls through to the
        // global shortcut and duplicates the whole audio unit instead of the selected effect.
        const activeElement = document.activeElement
        const previouslyFocused: Nullable<HTMLElement> = isInstanceOf(activeElement, HTMLElement)
            && element.contains(activeElement) ? activeElement : null
        Html.empty(cellContainer)
        Html.empty(channelStripContainer)
        chainLifecycle.terminate()
        const clearChains = (): void => [midiEffectsContainer, instrumentContainer, audioEffectsContainer].forEach(Html.empty)
        const profile = service.projectProfileService.getValue()
        if (profile.isEmpty()) {
            clearChains()
            return
        }
        const {project} = profile.unwrap()
        const optEditing = project.userEditingManager.audioUnit.get()
        noAudioUnitSelectedPlaceholder.classList.toggle("hidden", optEditing.nonEmpty())
        if (optEditing.isEmpty()) {
            pendingReveal.clear()
            clearChains()
            return
        }
        const {deviceHost, instrument} = getContext(project, optEditing.unwrap().box)
        if (deviceHost.hostsInstrument && deviceHost.asCompositeCell().nonEmpty()) {
            appendChildren(cellContainer, <CompositeCellEditor lifecycle={chainLifecycle} service={service} host={deviceHost}/>)
        }
        const midiLead: JsxValue = instrument.match({
            none: () => null,
            some: (input: AudioUnitInputAdapter) => input.accepts === "midi"
                ? (
                    <div style={{margin: "1.125rem 0 0 0"}}>
                        <DeviceMidiMeter lifecycle={chainLifecycle}
                                         receiver={project.liveStreamReceiver}
                                         address={deviceHost.audioUnitBoxAdapter().address}
                                         onlyKey={deviceHost instanceof InstrumentCompositeCellBoxAdapter && deviceHost.isPad
                                             ? () => Option.wrap(deviceHost.indexField.getValue()) : undefined}/>
                    </div>
                )
                // Same footprint as the midi meter (8px + 0.25em margins), so every instrument-hosting chain
                // (a Playfield slot, Tape) aligns with the midi-metered ones.
                : <div style={{width: "1em"}}/>
        })
        // A ONE-SIDED host (a composite entry) hosts only one chain kind; the section it does not host stays empty.
        const midiAdapters = deviceHost.midiEffects.mapOr(chain => chain.adapters(), [])
        const editorOf = (uuid: UUID.Bytes): JsxValue => mounts.get(uuid).editor()
        ChildReconciler.reconcile(midiEffectsContainer, midiLead, DeviceHost.takesEffect(deviceHost, "midi")
            ? insertButtons(deviceHost, "midi", midiAdapters, editorOf)
            : midiAdapters.map(adapter => editorOf(adapter.uuid)))
        // A composite entry's back editor is AUDIO, so its slot line reads blue, not the instrument green.
        instrumentContainer.classList.toggle("as-audio", instrument.isEmpty() && !deviceHost.hostsInstrument)
        ChildReconciler.reconcile(instrumentContainer, instrument.match({
            // A host that holds no instrument AT ALL is a composite entry: show the way back out, not a void.
            none: () => deviceHost.hostsInstrument
                ? DeviceSlot.canReplaceInstrument(deviceHost)
                    ? insertButton("instrument", () => ({type: "replace-instrument", host: deviceHost}))
                    : <div/>
                : <CompositeCellEditor lifecycle={chainLifecycle} service={service} host={deviceHost}/>,
            some: (type: AudioUnitInputAdapter) => mounts.get(type.uuid).editor()
        }))
        const audioAdapters = deviceHost.audioEffects.mapOr(chain => chain.adapters(), [])
        ChildReconciler.reconcile(audioEffectsContainer, deviceHost.audioEffects.nonEmpty()
            ? insertButtons(deviceHost, "audio", audioAdapters, editorOf)
            : audioAdapters.map(adapter => editorOf(adapter.uuid)))
        appendChildren(channelStripContainer, (
            <ChannelStrip lifecycle={chainLifecycle}
                          service={service}
                          adapter={deviceHost.audioUnitBoxAdapter()}
                          compact={true}/>
        ))
        updateScroller()
        revealPending()
        if (isNotNull(previouslyFocused)) {
            // A surviving mount keeps its element, so the same header can take the focus back. A device that is
            // gone (cut, replaced) hands it to whatever is selected now.
            Option.wrap(previouslyFocused.isConnected
                ? previouslyFocused
                : containers.querySelector<HTMLElement>("header.selected")).ifSome(target => target.focus())
        }
    }))

    const subscribeChain = ({midiEffects, instrument, audioEffects, host}: {
        midiEffects: Option<IndexedBoxAdapterCollection<MidiEffectDeviceAdapter, Pointers.MIDIEffectHost>>,
        instrument: ObservableOption<AudioUnitInputAdapter>,
        audioEffects: Option<IndexedBoxAdapterCollection<AudioEffectDeviceAdapter, Pointers.AudioEffectHost>>,
        host: DeviceHost
    }): Terminable => {
        const terminator = new Terminator()
        const instrumentLifecycle = new Terminator()
        // A ONE-SIDED host has no chain of the other kind: nothing to observe, nothing to mount.
        midiEffects.ifSome(chain => terminator.own(chain.catchupAndSubscribe({
            onAdd: (adapter: MidiEffectDeviceAdapter) => {
                mounts.add(DeviceMount.forMidiEffect(service, adapter, host, updateDom.request))
                updateDom.request()
            },
            onRemove: (adapter: MidiEffectDeviceAdapter) => {
                mounts.removeByKey(adapter.uuid).terminate()
                updateDom.request()
            },
            onReorder: (_adapter: MidiEffectDeviceAdapter) => updateDom.request()
        })))
        terminator.ownAll(
            instrument.catchupAndSubscribe(owner => {
                instrumentLifecycle.terminate()
                owner.ifSome(adapter => {
                    mounts.add(DeviceMount.forInstrument(service, adapter, host, updateDom.request))
                    instrumentLifecycle.own({
                        terminate: () => {
                            mounts.removeByKey(adapter.uuid).terminate()
                            updateDom.request()
                        }
                    })
                })
                updateDom.request()
            })
        )
        audioEffects.ifSome(chain => terminator.own(chain.catchupAndSubscribe({
            onAdd: (adapter: AudioEffectDeviceAdapter) => {
                mounts.add(DeviceMount.forAudioEffect(service, adapter, host, updateDom.request))
                updateDom.request()
            },
            onRemove: (adapter: AudioEffectDeviceAdapter) => {
                mounts.removeByKey(adapter.uuid).terminate()
                updateDom.request()
            },
            onReorder: (_adapter: AudioEffectDeviceAdapter) => updateDom.request()
        })))
        terminator.own({
            terminate: () => {
                mounts.forEach(mount => mount.terminate())
                mounts.clear()
                updateDom.request()
            }
        })
        updateDom.request()
        return terminator
    }

    const updateFrozenState = (): void => {
        const profile = service.projectProfileService.getValue()
        if (profile.isEmpty()) {return}
        const project = profile.unwrap().project
        const optEditing = project.userEditingManager.audioUnit.get()
        if (optEditing.isEmpty()) {return}
        const audioUnitBoxAdapter = project.boxAdapters
            .adapterFor(optEditing.unwrap().box, Devices.isHost).audioUnitBoxAdapter()
        containers.classList.toggle("frozen", project.audioUnitFreeze.isFrozen(audioUnitBoxAdapter))
    }
    const freezeLifecycle = lifecycle.own(new Terminator())
    const chainLifeTime = lifecycle.own(new Terminator())
    lifecycle.own(service.projectProfileService.catchupAndSubscribe((option: Option<ProjectProfile>) => {
            chainLifeTime.terminate()
            freezeLifecycle.terminate()
            option.ifSome(({project}) => {
                freezeLifecycle.own(project.audioUnitFreeze.subscribe(() => updateFrozenState()))
                project.userEditingManager.audioUnit.catchupAndSubscribe((target) => {
                    chainLifeTime.terminate()
                    if (target.isEmpty()) {return}
                    const editingBox = target.unwrap().box
                    const {deviceHost, instrument} = getContext(project, editingBox)
                    chainLifeTime.own(subscribeChain({
                        midiEffects: deviceHost.midiEffects,
                        instrument,
                        audioEffects: deviceHost.audioEffects,
                        host: deviceHost
                    }))
                    updateFrozenState()
                })
            })
        })
    )
    const stage: HTMLElement = (
        <div className="stage">
            <div className="devices">
                {devices}
                <Scroller lifecycle={lifecycle} model={scrollModel} floating={true}
                          orientation={Orientation.horizontal}/>
            </div>
            {channelStripContainer}
            <ShadertoyPreview lifecycle={lifecycle} service={service}/>
        </div>
    )
    const element: HTMLElement = <div className={className} data-device-panel>{stage}</div>
    // an editor's wrappers have no box of their own
    const widestChild = (parent: Element): number => Array.from(parent.children).reduce((width, child) => Math.max(width,
        isInstanceOf(child, HTMLElement) && child.offsetWidth > 0 ? child.offsetWidth : widestChild(child)), 0)
    // the devices grow with the panel as long as the widest of them fits
    const updateScale = (): void => {
        const {clientWidth, clientHeight} = element
        if (clientWidth === 0 || clientHeight === 0) {return}
        const widest = Math.max(...[midiEffectsContainer, instrumentContainer, audioEffectsContainer].map(widestChild))
        const fit = clientWidth / (widest + channelStripContainer.offsetWidth + SideSpace)
        scale = clamp(Math.min(clientHeight / StageHeight, fit), 1.0, MaxScale)
        stage.style.width = `${clientWidth / scale}px`
        stage.style.transform = scale === 1.0 ? "" : `scale(${scale})`
        stage.style.top = `${Math.max(0, (clientHeight - StageHeight * scale) / 2)}px`
    }
    updateDom.request()
    const getCurrentDeviceHost = (): Option<DeviceHost> => {
        const profile = service.projectProfileService.getValue()
        if (profile.isEmpty()) {return Option.None}
        const {project} = profile.unwrap()
        const optEditing = project.userEditingManager.audioUnit.get()
        if (optEditing.isEmpty()) {return Option.None}
        return Option.wrap(project.boxAdapters.adapterFor(optEditing.unwrap().box, Devices.isHost))
    }
    // Element-scoped shortcut context: active only while focus is inside
    // the instrument container, so Delete on the focused instrument removes
    // the whole audio unit without competing with global Delete handling.
    const instrumentShortcuts = ShortcutManager.get().createContext(instrumentContainer, "DevicePanel/Instrument")
    // Panel-scoped Ctrl+D: duplicate the selected effect(s). When no effect is selected it returns false so the
    // global "copy-device" shortcut takes over and duplicates the whole audio unit instead. Higher priority than
    // the global context so it is consulted first while focus is inside the panel.
    const effectShortcuts = ShortcutManager.get().createContext(element, "DevicePanel/Effects", 1)
    TouchGestures.enable(element)
    lifecycle.ownAll(
        instrumentShortcuts,
        effectShortcuts,
        effectShortcuts.register(GlobalShortcuts["copy-device"].shortcut, () => {
            const {editing, deviceSelection, boxGraph, boxAdapters} = service.project
            const effects = deviceSelection.selected().filter(adapter => adapter.type !== "instrument")
            if (effects.length === 0) {return false}
            const host = effects[0].deviceHost()
            DevicesClipboard.duplicate({
                getEnabled: () => true,
                editing, selection: deviceSelection, boxGraph, boxAdapters,
                getHost: () => Option.wrap(host)
            })
            return true
        }),
        instrumentShortcuts.register(DevicePanelShortcuts["delete-audio-unit"].shortcut, () => {
            const optHost = getCurrentDeviceHost()
            if (optHost.isEmpty()) {return false}
            const host = optHost.unwrap()
            const {editing, api} = service.project
            if (host instanceof InstrumentCompositeCellBoxAdapter) {
                MenuItems.deleteCell(service, host)
                return true
            }
            const audioUnit = host.audioUnitBoxAdapter()
            if (audioUnit.isOutput) {return false}
            editing.modify(() => api.deleteAudioUnit(audioUnit.box))
            return true
        }),
        service.subscribeSignal(({uuid}) => {
            pendingReveal.wrap(uuid)
            AnimationFrame.once(revealPending)
        }, "reveal-device"),
        Html.watchResize(element, () => {
            updateScale()
            updateScroller()
            revealPending()
        }),
        Html.watchResize(containers, () => {
            updateScale()
            updateScroller()
        }),
        scrollModel.subscribe(() => devices.scrollLeft = scrollModel.position),
        Events.subscribe(element, "wheel", (event: WheelEvent) => {
            if (event.altKey) {
                event.preventDefault()
                event.stopPropagation()
                scrollModel.moveBy(WheelScrolling.y(event))
                return
            }
            scrollModel.moveBy(WheelScrolling.x(event))
        }, {passive: false}),
        installAutoScroll(devices, (deltaX, _deltaY) => scrollModel.position += deltaX,
            {padding: [0, 32, 0, 0], dragPadding: [0, 32, 0, 32]}),
        DevicePanelDragAndDrop.install(service, service.project, devices, midiEffectsContainer, instrumentContainer, audioEffectsContainer),
        Events.subscribe(devices, "pointerdown", (event: PointerEvent) => {
            const target = event.target
            if (target instanceof Element && isAbsent(target.closest("[data-drag]"))) {
                service.project.deviceSelection.deselectAll()
            }
        }),
        Events.subscribe(element, "keydown", (event: KeyboardEvent) => {
            if (Keyboard.isDelete(event)) {
                const {deviceSelection, editing} = service.project
                if (deviceSelection.isEmpty()) {return}
                const optHost = getCurrentDeviceHost()
                if (optHost.isEmpty()) {return}
                const host = optHost.unwrap()
                const selected = new Set(deviceSelection.selected().filter(adapter => adapter.type !== "instrument"))
                if (selected.size === 0) {return}
                event.preventDefault()
                const remainingMidi = host.midiEffects
                    .mapOr(chain => chain.adapters().filter(adapter => !selected.has(adapter)), [])
                const remainingAudio = host.audioEffects
                    .mapOr(chain => chain.adapters().filter(adapter => !selected.has(adapter)), [])
                editing.modify(() => {
                    selected.forEach(adapter => adapter.box.delete())
                    remainingMidi.forEach((adapter, index) => adapter.indexField.setValue(index))
                    remainingAudio.forEach((adapter, index) => adapter.indexField.setValue(index))
                })
            }
        })
    )
    return element
}