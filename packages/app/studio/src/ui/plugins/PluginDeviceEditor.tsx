import css from "./PluginDeviceEditor.sass?inline"
import {Exec, Func, Lifecycle, panic, Procedure} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {DeviceSchemaBox, SchemaBox} from "@opendaw/lib-box"
import {
    DeviceHost, Devices, PluginAdapters, PluginCatalogue, PluginDeviceAdapter, PluginEditorContext, PluginMidiEffectAdapter
} from "@opendaw/studio-adapters"
import {IconSymbol} from "@opendaw/studio-enums"
import {MenuItem} from "@opendaw/studio-core"
import {DeviceEditor} from "@/ui/devices/DeviceEditor.tsx"
import {MenuItems} from "@/ui/devices/menu-items.ts"
import {ControlBuilder} from "@/ui/devices/ControlBuilder"
import {Button, ParameterToggleButton} from "@opendaw/plugin-ui"
import {OnScreen} from "@/ui/devices/OnScreen"
import {DevicePeakMeter} from "@/ui/devices/panel/DevicePeakMeter.tsx"
import {DeviceMidiMeter} from "@/ui/devices/panel/DeviceMidiMeter.tsx"
import {StudioService} from "@/service/StudioService"
import {PluginEditorContexts} from "@/ui/plugins/PluginEditorContexts"

const className = Html.adoptStyleSheet(css, "PluginDeviceEditor")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    box: SchemaBox
    deviceHost: DeviceHost
    // generic: a plugin without an editor gets a knob per number parameter and a button per switch
    face: { type: "editor", controls: Func<PluginEditorContext, HTMLElement> } | { type: "generic" }
        | { type: "failed", retry: Exec }
}

// A plugin device: the host draws the device (header, menu, meter), the plugin's editor its controls area.
export const PluginDeviceEditor = ({lifecycle, service, box, deviceHost, face}: Construct) => {
    const {project} = service
    const {editing, midiLearning} = project
    const adapter: PluginDeviceAdapter = project.boxAdapters.adapterFor(box, PluginAdapters.isPluginDevice)
    const {knobs, switches} = adapter.parameters
    const icon = PluginCatalogue.byBoxType(box.name).mapOr(({icon}) => IconSymbol.fromName(icon), IconSymbol.Effects)
    const menu: { readonly first: Array<Procedure<MenuItem>>, readonly last: Array<Procedure<MenuItem>> } = {first: [], last: []}
    // what the plugin's editor puts in the device's header
    const header: Array<HTMLElement> = []
    const onScreen = lifecycle.own(new OnScreen())
    const controls = (): HTMLElement => {
        switch (face.type) {
            case "editor":
                return box instanceof DeviceSchemaBox
                    ? face.controls(PluginEditorContexts.create(lifecycle, service, adapter, box, deviceHost, menu, header, undefined, onScreen))
                    : panic(`${box.name} is no device box`)
            case "generic":
                return (
                    <div className="generic">
                        {knobs.map(parameter => ControlBuilder.createKnob({
                            lifecycle, editing, midiLearning, adapter, parameter, anchor: parameter.anchor
                        }))}
                        {switches.map(parameter => (
                            <ParameterToggleButton lifecycle={lifecycle} editing={editing} parameter={parameter}/>
                        ))}
                    </div>
                )
            case "failed":
                return (
                    <div className="failed">
                        <span>The editor could not load.</span>
                        <Button lifecycle={lifecycle} onClick={face.retry}
                                appearance={{framed: true, cursor: "pointer"}}>Retry</Button>
                    </div>
                )
        }
    }
    const content: HTMLElement = controls()
    onScreen.observe(content)
    return (
        <DeviceEditor lifecycle={lifecycle}
                      service={service}
                      adapter={adapter}
                      populateMenu={parent => {
                          menu.first.forEach(entries => entries(parent))
                          if (Devices.isEffect(adapter)) {
                              MenuItems.forEffectDevice(parent, service, deviceHost, adapter)
                          } else {
                              MenuItems.forAudioUnitInput(parent, service, deviceHost)
                          }
                          menu.last.forEach(entries => entries(parent))
                      }}
                      populateHeader={header.length === 0 ? undefined : () => header}
                      populateControls={() => (
                          <div className={className}>{content}</div>
                      )}
                      populateMeter={() => adapter instanceof PluginMidiEffectAdapter ? (
                          <DeviceMidiMeter lifecycle={lifecycle} receiver={project.liveStreamReceiver} address={adapter.address}/>
                      ) : (
                          <DevicePeakMeter lifecycle={lifecycle}
                                           receiver={project.liveStreamReceiver}
                                           address={adapter.address}/>
                      )}
                      icon={icon}/>
    )
}
