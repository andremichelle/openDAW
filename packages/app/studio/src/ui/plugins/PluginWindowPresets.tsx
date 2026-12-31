import css from "./PluginWindowPresets.sass?inline"
import {Lifecycle} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import {DeviceSchemaBox} from "@opendaw/lib-box"
import {PluginDeviceAdapter, PluginDeviceKey} from "@opendaw/studio-adapters"
import {MenuItem} from "@opendaw/studio-core"
import {IconSymbol} from "@opendaw/studio-enums"
import {StudioService} from "@/service/StudioService"
import {Icon} from "@/ui/components/Icon"
import {MenuButton} from "@/ui/components/MenuButton"
import {getColorFor} from "@/ui/devices/DeviceEditor"
import {DevicePresetMenu} from "@/ui/devices/DevicePresetMenu"
import {PluginPresetChoice} from "@/ui/plugins/PluginPresetChoice"
import {PluginPresetSteps} from "@/ui/plugins/PluginPresetSteps"

const className = Html.adoptStyleSheet(css, "PluginWindowPresets")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    adapter: PluginDeviceAdapter
    box: DeviceSchemaBox
}

// the preset menu of the device's header with the current preset's name, and the steps, for the title bar of its window
export const PluginWindowPresets = ({lifecycle, service, adapter, box}: Construct): HTMLElement => {
    const {project, presets} = service
    const {type} = adapter
    const choice: PluginPresetChoice.Construct = {project, presets, adapter, box}
    const color = getColorFor(type)
    const deviceKey = PluginDeviceKey.ofBox(box).mapOr<string>(key => key, "")
    const name: HTMLElement = <span/>
    const element: HTMLElement = (
        <div className={className}>
            <MenuButton root={MenuItem.root().setRuntimeChildrenProcedure(parent =>
                DevicePresetMenu.populate(parent, {service, adapter, category: type, deviceKey, color}))} horizontal="right" className="preset" appearance={{color, tooltip: "Load preset"}}>
                {name}
                <Icon symbol={IconSymbol.Folder}/>
            </MenuButton>
            <PluginPresetSteps lifecycle={lifecycle} project={project} presets={presets} adapter={adapter} box={box}/>
        </div>
    )
    element.style.color = color.toString()
    lifecycle.ownAll(
        Events.subscribe(element, "pointerdown", event => event.stopPropagation()),
        PluginPresetChoice.catchupAndSubscribe(choice, () => {
            element.classList.toggle("hidden", PluginPresetChoice.isEmpty(choice))
            name.textContent = PluginPresetChoice.nameOf(choice).unwrapOrElse("Presets")
        }))
    return element
}
