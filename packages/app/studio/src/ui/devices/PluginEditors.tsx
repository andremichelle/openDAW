import {isDefined, Lifecycle, Option} from "@opendaw/lib-std"
import {createElement, JsxValue} from "@opendaw/lib-jsx"
import {SchemaBox} from "@opendaw/lib-box"
import {DeviceHost, PluginMidiEffectAdapter} from "@opendaw/studio-adapters"
import {PluginLoader, PluginPackages} from "@opendaw/studio-core"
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
    // the plugin loads first (the editor shows its loading state until then), its editor module is then at hand
    const editorOf = (id: string): Promise<Option<EditorModule>> => PluginLoader.load(id)
        .then(({manifest: {editor}, url}) => isDefined(editor)
            ? PluginEditorModules.load(url(editor)).then(module => Option.wrap(module))
            : Option.None)

    export const of = ({lifecycle, service, box, deviceHost}: Construct): JsxValue =>
        // until Euclid's editor moves into its plugin (plans/opendaw-plugin-euclid.md, step 6) the studio draws it
        box.name === "EuclidDeviceBox" ? LazyEditor.of(lifecycle, () => import("./midi-effects/EuclidDeviceEditor"), ({EuclidDeviceEditor}) => (
            <EuclidDeviceEditor lifecycle={lifecycle} service={service} deviceHost={deviceHost}
                                adapter={service.project.boxAdapters.adapterFor(box, PluginMidiEffectAdapter)}/>
        )) : PluginPackages.byBoxType(box.name).match({
            none: () => (<PluginDeviceEditor lifecycle={lifecycle} service={service} box={box} deviceHost={deviceHost}/>),
            some: ({manifest: {id}}) => LazyEditor.of(lifecycle,
                () => editorOf(id).catch((reason: unknown) => {
                    console.warn(`The editor of ${box.name} did not load, the generic controls stand in`, reason)
                    return Option.None
                }),
                (module: Option<EditorModule>) => (
                    <PluginDeviceEditor lifecycle={lifecycle} service={service} box={box} deviceHost={deviceHost}
                                        controls={module.mapOr(({default: controls}) => controls, undefined)}/>
                ))
        })
}
