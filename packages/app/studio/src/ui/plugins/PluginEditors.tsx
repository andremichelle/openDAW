import {Func, isDefined, Lifecycle, Option, Terminator} from "@opendaw/lib-std"
import {createElement, JsxValue} from "@opendaw/lib-jsx"
import {DeviceSchemaBox, SchemaBox} from "@opendaw/lib-box"
import {DeviceHost, PluginAdapters, PluginCatalogue, PluginEditorContext, PluginManifest, PluginManifests} from "@opendaw/studio-adapters"
import {PluginLoader, PluginPackages, StudioPreferences} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {LazyEditor} from "@/ui/devices/LazyEditor"
import {PluginDeviceEditor} from "@/ui/plugins/PluginDeviceEditor"
import {EditorModule, PluginEditorModules} from "@/ui/plugins/PluginEditorModules"
import {PluginFrames} from "@/ui/plugins/PluginFrames"

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    box: SchemaBox
    deviceHost: DeviceHost
}

// a failed editor load is reported and the device offers to load it again
export namespace PluginEditors {
    type Controls = Func<PluginEditorContext, HTMLElement>

    // the plugin loads first (the editor shows its loading state until then), its editor module is then at hand
    const editorOf = (id: string): Promise<Option<EditorModule>> => PluginLoader.load(id)
        .then(plugin => isDefined(plugin.manifest.editor)
            ? PluginEditorModules.load(plugin.url(plugin.manifest.editor)).then(module => Option.wrap(module),
                reason => PluginLoader.connectionLost(plugin, reason))
            : Option.None)

    // the debug setting shows the editor in a sandboxed frame, built from the same editor.js
    const framedOf = ({lifecycle, service, box}: Construct, id: string): Promise<Option<Controls>> => PluginLoader.load(id)
        .then(plugin => {
            const {manifest: {editor, boxes}, url} = plugin
            return !isDefined(editor) || !(box instanceof DeviceSchemaBox) ? Option.None
                : fetch(url(editor)).catch(reason => PluginLoader.connectionLost(plugin, reason))
                    .then(response => response.ok ? response.text() : Promise.reject(new Error(`${url(editor)}: ${response.status}`)))
                    .then(code => Option.wrap<Controls>(host => PluginFrames.create({
                        lifecycle, service, box, editor: code, host, ownTypes: (boxes ?? []).map(({class: {name}}) => name),
                        adapter: service.project.boxAdapters.adapterFor(box, PluginAdapters.isPluginDevice)
                    })))
        })

    // a plugin from outside always shows its editor in a frame
    const controlsOf = (construct: Construct, plugin: PluginManifest): Promise<Option<Controls>> =>
        StudioPreferences.settings.debug["plugin-editors-in-frames"] || !PluginCatalogue.stock.some(manifest => manifest.id === plugin.id)
            ? framedOf(construct, PluginManifests.keyOf(plugin))
            : editorOf(plugin.id).then(module => module.map(({default: controls}) => controls))

    export const of = (construct: Construct): JsxValue => {
        const {lifecycle, service, box, deviceHost} = construct
        return PluginPackages.byBoxType(box.name).match({
            none: () => (<PluginDeviceEditor lifecycle={lifecycle} service={service} box={box} deviceHost={deviceHost}
                                             face={{type: "generic"}}/>),
            some: ({manifest}) => {
                const attempt = lifecycle.own(new Terminator())
                const show = (): HTMLElement => {
                    const element: HTMLElement = LazyEditor.of(attempt, () => controlsOf(construct, manifest),
                        (controls: Option<Controls>) => (
                            <PluginDeviceEditor lifecycle={attempt} service={service} box={box} deviceHost={deviceHost}
                                                face={controls.nonEmpty()
                                                    ? {type: "editor", controls: controls.unwrap()} : {type: "generic"}}/>
                        ),
                        () => (
                            <PluginDeviceEditor lifecycle={attempt} service={service} box={box} deviceHost={deviceHost}
                                                face={{
                                                    type: "failed", retry: () => {
                                                        attempt.terminate()
                                                        element.replaceWith(show())
                                                    }
                                                }}/>
                        ))
                    return element
                }
                return show()
            }
        })
    }
}
