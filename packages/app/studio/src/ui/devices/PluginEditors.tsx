import {Lifecycle, Option} from "@opendaw/lib-std"
import {createElement, JsxValue} from "@opendaw/lib-jsx"
import {SchemaBox} from "@opendaw/lib-box"
import {DeviceHost} from "@opendaw/studio-adapters"
import {PluginPackages} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {LazyEditor} from "@/ui/devices/LazyEditor"
import {PluginDeviceEditor} from "@/ui/devices/PluginDeviceEditor"
import {EditorModule, PluginEditorModules} from "@/ui/devices/PluginEditorModules"

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    box: SchemaBox
    deviceHost: DeviceHost
}

// The editors of the plugins by box type: a plugin whose manifest names an editor gets it loaded into the host's device
// shell (plans/opendaw-plugin-fold.md, section 5), every other plugin the generic controls. A failed load is reported
// and the generic controls stand in.
export namespace PluginEditors {
    const editorUrl = (boxType: string): Option<string> => PluginPackages.byBoxType(boxType)
        .flatMap(({manifest: {editor}, url}) => Option.wrap(editor).map(file => url(file)))

    export const of = ({lifecycle, service, box, deviceHost}: Construct): JsxValue =>
        editorUrl(box.name).match({
            none: () => (<PluginDeviceEditor lifecycle={lifecycle} service={service} box={box} deviceHost={deviceHost}/>),
            some: url => LazyEditor.of(lifecycle,
                () => PluginEditorModules.load(url).then(module => Option.wrap(module), (reason: unknown) => {
                    console.warn(`The editor of ${box.name} did not load, the generic controls stand in`, reason)
                    return Option.None
                }),
                (module: Option<EditorModule>) => (
                    <PluginDeviceEditor lifecycle={lifecycle} service={service} box={box} deviceHost={deviceHost}
                                        controls={module.mapOr(({default: controls}) => controls, undefined)}/>
                ))
        })
}
