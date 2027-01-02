import css from "./CompositeOverviewRow.sass?inline"
import {Lifecycle, MutableObservableOption, ObservableOption, Terminator, UUID} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {deferNextFrame, Events, Html, ShortcutManager} from "@opendaw/lib-dom"
import {
    AudioEffectCompositeCellBoxAdapter,
    AudioEffectDeviceAdapter,
    AudioUnitInputAdapter,
    CompositeCell,
    DeviceHost,
    InstrumentCompositeCellBoxAdapter,
    MidiEffectDeviceAdapter
} from "@opendaw/studio-adapters"
import {DeviceMount} from "@/ui/devices/panel/DeviceMount"
import {ChildReconciler} from "@/ui/devices/panel/ChildReconciler"
import {CompositeCellControls} from "@/ui/devices/CompositeCellControls"
import {StudioService} from "@/service/StudioService"
import {LayerBranches} from "@/ui/devices/layers/LayerBranches"
import {MenuItems} from "@/ui/devices/menu-items"
import {DevicePanelShortcuts} from "@/ui/shortcuts/DevicePanelShortcuts"
import {TextTooltip} from "@/ui/surface/TextTooltip"
import {InsertButtons} from "@/ui/devices/panel/InsertButtons"
import {DeviceSlot} from "@/ui/browse/DeviceSlot"
import {CompositeOverviewDragAndDrop} from "./CompositeOverviewDragAndDrop"

const className = Html.adoptStyleSheet(css, "CompositeOverviewRow")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    cell: CompositeCell
}

export const CompositeOverviewRow = ({lifecycle, service, cell}: Construct) => {
    const {project} = service
    const isLayer = cell instanceof InstrumentCompositeCellBoxAdapter
    const labelOf = (): string => cell instanceof InstrumentCompositeCellBoxAdapter ? cell.label
        : cell instanceof AudioEffectCompositeCellBoxAdapter && cell.compositeDevice().entriesFixed ? cell.label
            : String(cell.indexField.getValue() + 1)
    const instrument: ObservableOption<AudioUnitInputAdapter> = cell instanceof InstrumentCompositeCellBoxAdapter
        ? cell.input.adapter() : new MutableObservableOption<AudioUnitInputAdapter>()
    const label: HTMLElement = <h1/>
    const midiContainer: HTMLElement = <div className="midi-container"/>
    const sourceContainer: HTMLElement = <div className="source-container"/>
    const audioContainer: HTMLElement = <div className="audio-container"/>
    const containers: HTMLElement = (
        <div className="containers">
            {isLayer ? midiContainer : null}
            {isLayer ? sourceContainer : null}
            {audioContainer}
        </div>
    )
    const chain: HTMLElement = <div className="chain">{containers}</div>
    const rack: HTMLElement = (
        <div className="rack">
            <div className="head">
                {label}
                <CompositeCellControls lifecycle={lifecycle} project={project} cell={cell}/>
            </div>
            {chain}
        </div>
    )
    const mounts = UUID.newSet<DeviceMount>(({uuid}) => uuid)
    const branches = lifecycle.own(new LayerBranches(service, cell, uuid => mounts.opt(uuid).map(mount => mount.editor())))
    const element: HTMLElement = (
        <div className={className}>
            <div className="lead"/>
            {rack}
            <div className="lead out"/>
        </div>
    )
    const insertButtons = new InsertButtons(service)
    const editorOf = (uuid: UUID.Bytes) => mounts.get(uuid).editor()
    const updateDom = lifecycle.own(deferNextFrame(() => {
        if (!cell.box.isAttached()) {return}
        label.textContent = labelOf()
        const midiAdapters = cell.midiEffects.mapOr(chain => chain.adapters(), [])
        ChildReconciler.reconcile(midiContainer, DeviceHost.takesEffect(cell, "midi")
            ? insertButtons.chain(cell, "midi", midiAdapters, editorOf)
            : midiAdapters.map(adapter => editorOf(adapter.uuid)))
        ChildReconciler.reconcile(sourceContainer, instrument.match({
            none: () => isLayer && DeviceSlot.canReplaceInstrument(cell)
                ? [insertButtons.button("instrument", () => ({type: "replace-instrument", host: cell}))] : [],
            some: adapter => [editorOf(adapter.uuid)]
        }))
        const audioAdapters = cell.audioEffects.mapOr(chain => chain.adapters(), [])
        rack.classList.toggle("vacant", mounts.isEmpty())
        branches.mount(audioContainer, cell.audioEffects.nonEmpty()
            ? insertButtons.chain(cell, "audio", audioAdapters, editorOf)
            : audioAdapters.map(adapter => editorOf(adapter.uuid)))
    }))
    const instrumentLifecycle = lifecycle.own(new Terminator())
    const updateFrozen = (): void => {
        if (!cell.box.isAttached()) {return}
        containers.classList.toggle("frozen", project.audioUnitFreeze.isFrozen(cell.audioUnitBoxAdapter()))
    }
    updateFrozen()
    lifecycle.ownAll(
        cell.indexField.subscribe(updateDom.request),
        cell.subscribeSiblings(updateDom.request),
        service.layerUnfolding.subscribe(updateDom.request),
        project.audioUnitFreeze.subscribe(updateFrozen),
        CompositeOverviewDragAndDrop.install(project, cell, rack, midiContainer, audioContainer,
            element => branches.contains(element)),
        TextTooltip.default(label, () => "Open only this layer"),
        service.layerUnfolding.subscribeReveal(uuid => {
            if (UUID.equals(uuid, cell.uuid)) {rack.scrollIntoView({block: "nearest", inline: "nearest"})}
        }),
        Events.subscribe(label, "click", () => project.userEditingManager.audioUnit.edit(cell.box)),
        instrument.catchupAndSubscribe(owner => {
            instrumentLifecycle.terminate()
            owner.ifSome(adapter => {
                mounts.add(DeviceMount.forInstrument(service, adapter, cell, updateDom.request))
                instrumentLifecycle.own({terminate: () => mounts.removeByKeyIfExist(adapter.uuid)?.terminate()})
            })
            updateDom.request()
        }),
        {
            terminate: () => {
                mounts.forEach(mount => mount.terminate())
                mounts.clear()
            }
        }
    )
    if (cell instanceof InstrumentCompositeCellBoxAdapter) {
        const shortcuts = ShortcutManager.get().createContext(sourceContainer, "CompositeOverviewRow/Instrument")
        lifecycle.ownAll(
            shortcuts,
            shortcuts.register(DevicePanelShortcuts["delete-audio-unit"].shortcut, () => {
                MenuItems.deleteCell(service, cell)
                return true
            }),
            cell.input.catchupAndSubscribeLabelChange(updateDom.request)
        )
    }
    cell.midiEffects.ifSome(chain => lifecycle.own(chain.catchupAndSubscribe({
        onAdd: (adapter: MidiEffectDeviceAdapter) => {
            mounts.add(DeviceMount.forMidiEffect(service, adapter, cell, updateDom.request))
            updateDom.request()
        },
        onRemove: (adapter: MidiEffectDeviceAdapter) => {
            mounts.removeByKey(adapter.uuid).terminate()
            updateDom.request()
        },
        onReorder: () => updateDom.request()
    })))
    cell.audioEffects.ifSome(chain => lifecycle.own(chain.catchupAndSubscribe({
        onAdd: (adapter: AudioEffectDeviceAdapter) => {
            mounts.add(DeviceMount.forAudioEffect(service, adapter, cell, updateDom.request))
            updateDom.request()
        },
        onRemove: (adapter: AudioEffectDeviceAdapter) => {
            mounts.removeByKey(adapter.uuid).terminate()
            updateDom.request()
        },
        onReorder: () => updateDom.request()
    })))
    updateDom.immediate()
    return element
}
