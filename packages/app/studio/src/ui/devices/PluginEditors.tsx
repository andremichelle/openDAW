import {Func, isDefined, Lifecycle, Option} from "@opendaw/lib-std"
import {createElement, JsxValue} from "@opendaw/lib-jsx"
import {DeviceSchemaBox, SchemaBox} from "@opendaw/lib-box"
import {DeviceHost, PluginAdapters, PluginEditorContext} from "@opendaw/studio-adapters"
import {PluginLoader, PluginPackages, StudioPreferences} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {LazyEditor} from "@/ui/devices/LazyEditor"
import {PluginDeviceEditor} from "@/ui/devices/PluginDeviceEditor"
import {EditorModule, PluginEditorModules} from "@/ui/devices/PluginEditorModules"
import {PluginFrames} from "@/ui/devices/PluginFrames"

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
    type Controls = Func<PluginEditorContext, HTMLElement>

    // the plugin loads first (the editor shows its loading state until then), its editor module is then at hand
    const editorOf = (id: string): Promise<Option<EditorModule>> => PluginLoader.load(id)
        .then(({manifest: {editor}, url}) => isDefined(editor)
            ? PluginEditorModules.load(url(editor)).then(module => Option.wrap(module))
            : Option.None)

    // the debug setting shows the editor in a sandboxed frame, built from the same editor.js
    const framedOf = ({lifecycle, service, box}: Construct, id: string): Promise<Option<Controls>> => PluginLoader.load(id)
        .then(({manifest: {editor, boxes}, url}) => !isDefined(editor) || !(box instanceof DeviceSchemaBox) ? Option.None
            : fetch(url(editor))
                .then(response => response.ok ? response.text() : Promise.reject(new Error(`${url(editor)}: ${response.status}`)))
                .then(code => Option.wrap<Controls>(host => PluginFrames.create({
                    lifecycle, service, box, editor: code, host, ownTypes: (boxes ?? []).map(({class: {name}}) => name),
                    adapter: service.project.boxAdapters.adapterFor(box, PluginAdapters.isPluginDevice)
                }))))

    const controlsOf = (construct: Construct, id: string): Promise<Option<Controls>> =>
        StudioPreferences.settings.debug["plugin-editors-in-frames"] ? framedOf(construct, id)
            : editorOf(id).then(module => module.map(({default: controls}) => controls))

    export const of = (construct: Construct): JsxValue => {
        const {lifecycle, service, box, deviceHost} = construct
        return PluginPackages.byBoxType(box.name).match({
            none: () => (<PluginDeviceEditor lifecycle={lifecycle} service={service} box={box} deviceHost={deviceHost}/>),
            some: ({manifest: {id}}) => LazyEditor.of(lifecycle,
                () => controlsOf(construct, id).catch((reason: unknown) => {
                    console.warn(`The editor of ${box.name} did not load, the generic controls stand in`, reason)
                    return Option.None
                }),
                (controls: Option<Controls>) => (
                    <PluginDeviceEditor lifecycle={lifecycle} service={service} box={box} deviceHost={deviceHost}
                                        controls={controls.unwrapOrUndefined()}/>
                ))
        })
    }
}
