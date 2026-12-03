import css from "./PluginDeviceEditor.sass?inline"
import {Lifecycle} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {SchemaBox} from "@opendaw/lib-box"
import {DeviceHost, Devices, PluginAdapters, PluginDeviceAdapter} from "@opendaw/studio-adapters"
import {IconSymbol} from "@opendaw/studio-enums"
import {DeviceEditor} from "@/ui/devices/DeviceEditor.tsx"
import {MenuItems} from "@/ui/devices/menu-items.ts"
import {ControlBuilder} from "@/ui/devices/ControlBuilder"
import {ParameterToggleButton} from "@/ui/devices/ParameterToggleButton"
import {DevicePeakMeter} from "@/ui/devices/panel/DevicePeakMeter.tsx"
import {StudioService} from "@/service/StudioService"

const className = Html.adoptStyleSheet(css, "PluginDeviceEditor")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    box: SchemaBox
    deviceHost: DeviceHost
}

// a plugin without an editor of its own: a knob per number parameter, a button per switch
export const PluginDeviceEditor = ({lifecycle, service, box, deviceHost}: Construct) => {
    const {project} = service
    const {editing, midiLearning} = project
    const adapter: PluginDeviceAdapter = project.boxAdapters.adapterFor(box, PluginAdapters.isPluginDevice)
    const {knobs, switches} = adapter.parameters
    return (
        <DeviceEditor lifecycle={lifecycle}
                      service={service}
                      adapter={adapter}
                      populateMenu={parent => Devices.isEffect(adapter)
                          ? MenuItems.forEffectDevice(parent, service, deviceHost, adapter)
                          : MenuItems.forAudioUnitInput(parent, service, deviceHost)}
                      populateControls={() => (
                          <div className={className}>
                              {knobs.map(parameter => ControlBuilder.createKnob({
                                  lifecycle, editing, midiLearning, adapter, parameter, anchor: parameter.anchor
                              }))}
                              {switches.map(parameter => (
                                  <ParameterToggleButton lifecycle={lifecycle} editing={editing} parameter={parameter}/>
                              ))}
                          </div>
                      )}
                      populateMeter={() => (
                          <DevicePeakMeter lifecycle={lifecycle}
                                           receiver={project.liveStreamReceiver}
                                           address={adapter.address}/>
                      )}
                      icon={IconSymbol.Effects}/>
    )
}
