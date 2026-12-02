import css from "./FxBundlerDeviceEditor.sass?inline"
import {isDefined, Lifecycle, Terminator, UUID} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import {IconSymbol} from "@opendaw/studio-enums"
import {AudioFxBundlerDeviceBoxAdapter, AutomatableParameterFieldAdapter, DeviceHost, MidiFxBundlerDeviceBoxAdapter} from "@opendaw/studio-adapters"
import {EffectFactories} from "@opendaw/studio-core"
import {DeviceEditor} from "@/ui/devices/DeviceEditor.tsx"
import {MenuItems} from "@/ui/devices/menu-items.ts"
import {DevicePeakMeter} from "@/ui/devices/panel/DevicePeakMeter.tsx"
import {DeviceMidiMeter} from "@/ui/devices/panel/DeviceMidiMeter.tsx"
import {CompositeRows} from "@/ui/devices/CompositeRows"
import {Icon} from "@/ui/components/Icon"
import {TextTooltip} from "@/ui/surface/TextTooltip"
import {DragAndDrop} from "@/ui/DragAndDrop"
import {DeviceDialog} from "@/ui/browse/DeviceDialog"
import {StudioService} from "@/service/StudioService"
import {FxBundlerChainDnD} from "./FxBundlerChainDnD"
import {FxBundlerMacroList} from "./FxBundlerMacroList"
import {ParameterLabel} from "@/ui/components/ParameterLabel"
import {AutomationControl} from "@/ui/components/AutomationControl"
import {RelativeUnitValueDragging} from "@/ui/wrapper/RelativeUnitValueDragging"

const className = Html.adoptStyleSheet(css, "FxBundlerDeviceEditor")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    adapter: AudioFxBundlerDeviceBoxAdapter | MidiFxBundlerDeviceBoxAdapter
    deviceHost: DeviceHost
    icon: IconSymbol
}

export const FxBundlerDeviceEditor = ({lifecycle, service, adapter, deviceHost, icon}: Construct) => {
    const {project} = service
    const {editing, midiLearning, userEditingManager, deviceSelection, liveStreamReceiver} = project
    const {accepts} = adapter
    const chain = DeviceHost.chainOf(adapter, accepts).unwrap("bundler chain")
    const factories = accepts === "audio" ? EffectFactories.AudioNamed : EffectFactories.MidiNamed
    const icons: HTMLElement = <div className="icons"/>
    const iconLifecycle = lifecycle.own(new Terminator())
    const rebuild = (): void => {
        iconLifecycle.terminate()
        Html.empty(icons)
        chain.adapters().forEach(effect => {
            const element: HTMLElement = (
                <div className={Html.buildClassList("icon", accepts === "midi" && "midi")} data-drag="">
                    <Icon symbol={CompositeRows.effectIcon(effect.box, factories)}/>
                </div>
            )
            iconLifecycle.ownAll(
                TextTooltip.default(element, () => effect.labelField.getValue()),
                effect.enabledField.catchupAndSubscribe(field => element.classList.toggle("disabled", !field.getValue())),
                DragAndDrop.installSource(element, () => ({
                    type: accepts === "audio" ? "audio-effect" : "midi-effect",
                    uuids: [UUID.toString(effect.uuid)],
                    instrument: null
                })),
                Events.subscribe(element, "click", () => {
                    userEditingManager.audioUnit.edit(adapter.box)
                    deviceSelection.deselectAll()
                    deviceSelection.select(effect)
                })
            )
            icons.appendChild(element)
        })
    }
    lifecycle.ownAll(
        chain.catchupAndSubscribe({onAdd: rebuild, onRemove: rebuild, onReorder: rebuild}),
    )
    const add: HTMLElement = <div className="add"><Icon symbol={IconSymbol.Add}/></div>
    // the whole strip is the drop zone, so the panel's insert marker never shifts it back under the pointer
    const strip: HTMLElement = <div className="chain" data-composite-drop="">{icons}{add}</div>
    lifecycle.ownAll(
        FxBundlerChainDnD.install({element: strip, project, host: adapter, accepts}),
        TextTooltip.default(add, () => "Add a device to the chain"),
        Events.subscribe(add, "click", () => DeviceDialog.open(service, {
            type: "insert", host: adapter, accepts, index: chain.adapters().length
        }))
    )
    const labelControl = (target: AudioFxBundlerDeviceBoxAdapter, parameter: AutomatableParameterFieldAdapter<number>): ReadonlyArray<HTMLElement> => [
        <span className="name">{parameter.name}</span>,
        <AutomationControl lifecycle={lifecycle} editing={editing} midiLearning={midiLearning}
                           tracks={target.audioUnitBoxAdapter().tracks} parameter={parameter}>
            <RelativeUnitValueDragging lifecycle={lifecycle} editing={editing} parameter={parameter}
                                       supressValueFlyout={true}>
                <ParameterLabel lifecycle={lifecycle} parameter={parameter} framed/>
            </RelativeUnitValueDragging>
        </AutomationControl>
    ]
    const mix = (target: AudioFxBundlerDeviceBoxAdapter): HTMLElement => (
        <div className="mix">
            {...labelControl(target, target.namedParameter.dry)}
            {...labelControl(target, target.namedParameter.wet)}
        </div>
    )
    // the bundler sends no notes of its own, its meter shows what its last device sends
    const midiMeter = (): HTMLElement => {
        const element: HTMLElement = <div className="midi-meter"/>
        const meterLifecycle = lifecycle.own(new Terminator())
        const update = (): void => {
            meterLifecycle.terminate()
            Html.empty(element)
            const last = chain.adapters().at(-1)
            if (isDefined(last)) {
                element.appendChild(<DeviceMidiMeter lifecycle={meterLifecycle} receiver={liveStreamReceiver} address={last.address}/>)
            }
        }
        lifecycle.own(chain.catchupAndSubscribe({onAdd: update, onRemove: update, onReorder: update}))
        return element
    }
    return (
        <DeviceEditor lifecycle={lifecycle}
                      service={service}
                      adapter={adapter}
                      populateMenu={parent => MenuItems.forEffectDevice(parent, service, deviceHost, adapter)}
                      populateControls={() => (
                          <div className={Html.buildClassList(className, accepts === "midi" && "midi")}>
                              {strip}
                              <FxBundlerMacroList lifecycle={lifecycle} service={service} adapter={adapter}/>
                              {adapter instanceof AudioFxBundlerDeviceBoxAdapter && mix(adapter)}
                          </div>
                      )}
                      populateMeter={() => adapter instanceof AudioFxBundlerDeviceBoxAdapter
                          ? <DevicePeakMeter lifecycle={lifecycle} receiver={liveStreamReceiver} address={adapter.address}/>
                          : midiMeter()}
                      icon={icon}/>
    )
}
