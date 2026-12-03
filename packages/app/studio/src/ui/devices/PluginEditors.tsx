import {Func, isDefined, Lifecycle} from "@opendaw/lib-std"
import {createElement, JsxValue} from "@opendaw/lib-jsx"
import {SchemaBox} from "@opendaw/lib-box"
import {DeviceHost, PluginAudioEffectAdapter} from "@opendaw/studio-adapters"
import {StudioService} from "@/service/StudioService"
import {LazyEditor} from "@/ui/devices/LazyEditor"
import {PluginDeviceEditor} from "@/ui/devices/PluginDeviceEditor"

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    box: SchemaBox
    deviceHost: DeviceHost
}

// The editors of the stock plugins by box type, each one its own chunk. Every other plugin box gets the generic editor.
export namespace PluginEditors {
    const editors: ReadonlyMap<string, Func<Construct, JsxValue>> = new Map([
        ["FoldDeviceBox", ({lifecycle, service, box, deviceHost}: Construct): JsxValue =>
            LazyEditor.of(lifecycle, () => import("@/ui/devices/audio-effects/FoldDeviceEditor"), ({FoldDeviceEditor}) => (
                <FoldDeviceEditor lifecycle={lifecycle}
                                  service={service}
                                  adapter={service.project.boxAdapters.adapterFor(box, PluginAudioEffectAdapter)}
                                  deviceHost={deviceHost}/>
            ))]
    ])

    export const of = (construct: Construct): JsxValue => {
        const editor = editors.get(construct.box.name)
        return isDefined(editor) ? editor(construct) : (
            <PluginDeviceEditor lifecycle={construct.lifecycle} service={construct.service} box={construct.box}
                                deviceHost={construct.deviceHost}/>
        )
    }
}
