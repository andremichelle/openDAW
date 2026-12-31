import css from "./PlaceholderDeviceEditor.sass?inline"
import {Lifecycle} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {PlaceholderBox} from "@opendaw/lib-box"
import {DeviceBoxAdapter, DeviceHost, Devices, PluginResolver} from "@opendaw/studio-adapters"
import {PluginUpdates} from "@opendaw/studio-core"
import {IconSymbol} from "@opendaw/studio-enums"
import {DeviceEditor} from "@/ui/devices/DeviceEditor.tsx"
import {MenuItems} from "@/ui/devices/menu-items.ts"
import {DevicePeakMeter} from "@/ui/devices/panel/DevicePeakMeter.tsx"
import {StudioService} from "@/service/StudioService"

const className = Html.adoptStyleSheet(css, "PlaceholderDeviceEditor")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    box: PlaceholderBox
    deviceHost: DeviceHost
}

// a device whose plugin is missing: it keeps its place and its settings, the engine skips it until the plugin returns
export const PlaceholderDeviceEditor = ({lifecycle, service, box, deviceHost}: Construct) => {
    const {project} = service
    const adapter: DeviceBoxAdapter = project.boxAdapters.adapterFor(box, Devices.isAny)
    const pluginId = PluginResolver.pluginIdOf(box.name)
    const standIn = PluginUpdates.standInOf(box)
    const plugin = pluginId === "" ? box.name : pluginId
    return (
        <DeviceEditor lifecycle={lifecycle}
                      service={service}
                      adapter={adapter}
                      populateMenu={parent => Devices.isEffect(adapter)
                          ? MenuItems.forEffectDevice(parent, service, deviceHost, adapter)
                          : MenuItems.forAudioUnitInput(parent, service, deviceHost)}
                      populateControls={() => (
                          <div className={className}>
                              <span className="title">{standIn.nonEmpty() ? "Version missing" : "Plugin missing"}</span>
                              <span>{standIn.mapOr(({name}) => name, plugin)}</span>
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
