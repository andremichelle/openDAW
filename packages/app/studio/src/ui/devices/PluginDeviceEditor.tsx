import css from "./PluginDeviceEditor.sass?inline"
import {Func, isDefined, Lifecycle, Optional, Procedure} from "@opendaw/lib-std"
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
import {ParameterToggleButton} from "@/ui/devices/ParameterToggleButton"
import {DevicePeakMeter} from "@/ui/devices/panel/DevicePeakMeter.tsx"
import {DeviceMidiMeter} from "@/ui/devices/panel/DeviceMidiMeter.tsx"
import {StudioService} from "@/service/StudioService"
import {PluginEditorContexts} from "@/ui/devices/PluginEditorContexts"

const className = Html.adoptStyleSheet(css, "PluginDeviceEditor")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    box: SchemaBox
    deviceHost: DeviceHost
    // the plugin's own editor of its controls area, else a knob per number parameter and a button per switch
    controls?: Func<PluginEditorContext, HTMLElement>
}

// A plugin device: the host draws the device (header, menu, meter), the plugin's editor its controls area.
export const PluginDeviceEditor = ({lifecycle, service, box, deviceHost, controls}: Construct) => {
    const {project} = service
    const {editing, midiLearning} = project
    const adapter: PluginDeviceAdapter = project.boxAdapters.adapterFor(box, PluginAdapters.isPluginDevice)
    const {knobs, switches} = adapter.parameters
    const icon = PluginCatalogue.byBoxType(box.name).mapOr(({icon}) => IconSymbol.fromName(icon), IconSymbol.Effects)
    const menu: { readonly first: Array<Procedure<MenuItem>>, readonly last: Array<Procedure<MenuItem>> } = {first: [], last: []}
    // what the plugin's editor puts in the device's header
    const header: Array<HTMLElement> = []
    const plugin: Optional<HTMLElement> = box instanceof DeviceSchemaBox && isDefined(controls)
        ? controls(PluginEditorContexts.create(lifecycle, service, adapter, box, deviceHost, menu, header)) : undefined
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
                          <div className={className}>
                              {plugin ?? (
                                  <div className="generic">
                                      {knobs.map(parameter => ControlBuilder.createKnob({
                                          lifecycle, editing, midiLearning, adapter, parameter, anchor: parameter.anchor
                                      }))}
                                      {switches.map(parameter => (
                                          <ParameterToggleButton lifecycle={lifecycle} editing={editing} parameter={parameter}/>
                                      ))}
                                  </div>
                              )}
                          </div>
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
