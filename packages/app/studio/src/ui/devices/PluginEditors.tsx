import {Func, isDefined, Lifecycle, Provider} from "@opendaw/lib-std"
import {createElement, JsxValue} from "@opendaw/lib-jsx"
import {SchemaBox} from "@opendaw/lib-box"
import {DeviceHost, PluginEditorContext} from "@opendaw/studio-adapters"
import {StudioService} from "@/service/StudioService"
import {LazyEditor} from "@/ui/devices/LazyEditor"
import {PluginDeviceEditor} from "@/ui/devices/PluginDeviceEditor"

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    box: SchemaBox
    deviceHost: DeviceHost
}

type EditorModule = { readonly default: Func<PluginEditorContext, HTMLElement> }

// The editors of the stock plugins by box type, each one its own chunk: a plugin's editor draws its controls area, the
// shell around it is the host's. A plugin without an editor gets the generic controls.
export namespace PluginEditors {
    const editors: ReadonlyMap<string, Provider<Promise<EditorModule>>> = new Map([
        ["FoldDeviceBox", () => import("@/ui/devices/audio-effects/FoldEditor")]
    ])

    export const of = ({lifecycle, service, box, deviceHost}: Construct): JsxValue => {
        const editor = editors.get(box.name)
        return isDefined(editor)
            ? LazyEditor.of(lifecycle, editor, module => (
                <PluginDeviceEditor lifecycle={lifecycle} service={service} box={box} deviceHost={deviceHost}
                                    controls={module.default}/>
            ))
            : (<PluginDeviceEditor lifecycle={lifecycle} service={service} box={box} deviceHost={deviceHost}/>)
    }
}
