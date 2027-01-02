import css from "./DeviceLine.sass?inline"
import {Exec, isDefined, Lifecycle, Terminable, Terminator, UUID} from "@opendaw/lib-std"
import {createElement, JsxValue} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import {Pointers} from "@opendaw/studio-enums"
import {Vertex} from "@opendaw/lib-box"
import {AudioUnitInput, DeviceHost, Devices, EffectDeviceBoxAdapter} from "@opendaw/studio-adapters"
import {EffectFactories, Project} from "@opendaw/studio-core"
import {Icon} from "@/ui/components/Icon"
import {TextTooltip} from "@/ui/surface/TextTooltip"
import {DragAndDrop} from "@/ui/DragAndDrop"
import {CompositeRows} from "@/ui/devices/CompositeRows"
import {DeviceLineDnD} from "@/ui/devices/DeviceLineDnD"

const className = Html.adoptStyleSheet(css, "DeviceLine")

type Construct = {
    lifecycle: Lifecycle
    project: Project
    host: DeviceHost
    // the box the device panel opens for the chain
    opens: Vertex<Pointers>
    // the instrument of a composite layer, shown between its MIDI and audio effects
    instrument?: AudioUnitInput
    // replaces opening the chain in the device panel
    onOpen?: Exec
    // a layout class from the editor holding the line
    layout?: string
}

export const DeviceLine = ({lifecycle, project, host, opens, instrument, onOpen, layout}: Construct, children: Array<JsxValue>) => {
    const {userEditingManager, deviceSelection} = project
    const icons: HTMLElement = <div className="icons"/>
    const element: HTMLElement = (
        <div className={Html.buildClassList(className, layout)} data-composite-drop="" data-device-line="">{icons}{children}</div>
    )
    const open: Exec = onOpen ?? (() => userEditingManager.audioUnit.edit(opens))
    const iconLifecycle = lifecycle.own(new Terminator())
    const effectIcon = (effect: EffectDeviceBoxAdapter, kind: DeviceLineDnD.Kind): HTMLElement => {
        const factories = kind === "audio" ? EffectFactories.AudioNamed : EffectFactories.MidiNamed
        const icon: HTMLElement = (
            <div className={Html.buildClassList("icon", kind)} data-line-icon="" data-chain={kind}>
                <Icon symbol={CompositeRows.effectIcon(effect.box, factories)}/>
            </div>
        )
        iconLifecycle.ownAll(
            TextTooltip.default(icon, () => effect.labelField.getValue()),
            effect.enabledField.catchupAndSubscribe(field => icon.classList.toggle("disabled", !field.getValue())),
            DragAndDrop.installSource(icon, () => ({
                type: kind === "audio" ? "audio-effect" : "midi-effect",
                uuids: [UUID.toString(effect.uuid)],
                instrument: null
            })),
            Events.subscribe(icon, "click", event => {
                event.stopPropagation()
                open()
                deviceSelection.deselectAll()
                deviceSelection.select(effect)
            })
        )
        return icon
    }
    const rebuild = (): void => {
        iconLifecycle.terminate()
        Html.empty(icons)
        host.midiEffects.ifSome(chain => chain.adapters().forEach(effect => icons.appendChild(effectIcon(effect, "midi"))))
        if (isDefined(instrument) && instrument.adapter().nonEmpty()) {
            const icon: HTMLElement = <div className="icon instrument" data-line-icon=""><Icon symbol={instrument.icon}/></div>
            iconLifecycle.ownAll(
                TextTooltip.default(icon, () => instrument.label.unwrapOrElse("")),
                Events.subscribe(icon, "click", event => {
                    event.stopPropagation()
                    open()
                    deviceSelection.deselectAll()
                    host.inputAdapter.ifSome(input => {if (Devices.isInstrument(input)) {deviceSelection.select(input)}})
                }))
            icons.appendChild(icon)
        }
        host.audioEffects.ifSome(chain => chain.adapters().forEach(effect => icons.appendChild(effectIcon(effect, "audio"))))
    }
    const observer = {onAdd: rebuild, onRemove: rebuild, onReorder: rebuild}
    lifecycle.ownAll(
        host.midiEffects.mapOr(chain => chain.subscribe(observer), Terminable.Empty),
        host.audioEffects.mapOr(chain => chain.subscribe(observer), Terminable.Empty),
        isDefined(instrument)
            ? Terminable.many(instrument.subscribe(rebuild), instrument.iconValue.subscribe(rebuild))
            : Terminable.Empty,
        Events.subscribe(element, "click", event => {
            if (event.target === element || event.target === icons) {open()}
        }),
        DeviceLineDnD.install({element, project, host})
    )
    rebuild()
    return element
}
