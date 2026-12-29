import {Notifier, Option, Procedure, Subscription, Terminable} from "@opendaw/lib-std"
import {deferNextFrame} from "@opendaw/lib-dom"
import {DeviceSchemaBox} from "@opendaw/lib-box"
import {PluginDeviceAdapter, PluginEditorContext, PluginPreset, PluginPresets} from "@opendaw/studio-adapters"
import {PluginPresetFiles} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"

// The presets of a plugin for its editor: which one the device has now, and the one before or after it
export namespace PluginPresetSteps {
    // the preset chosen last per device, until the studio closes
    const chosen: WeakMap<DeviceSchemaBox, PluginPreset> = new WeakMap()
    const notifier: Notifier<DeviceSchemaBox> = new Notifier()

    export const choose = (box: DeviceSchemaBox, preset: PluginPreset): void => {
        chosen.set(box, preset)
        notifier.notify(box)
    }

    export const count = (box: DeviceSchemaBox): number => PluginPresetFiles.of(box.name).mapOr(({presets}) => presets.length, 0)

    export const current = (box: DeviceSchemaBox): Option<PluginEditorContext.Preset> => PluginPresetFiles.of(box.name)
        .flatMap(file => PluginPresets.current(box, file, chosen.get(box)))
        .map(({preset: {name, group, author}, changed}) => ({name, group, author, changed}))

    export const step = (service: StudioService, adapter: PluginDeviceAdapter, box: DeviceSchemaBox, direction: -1 | 1): void =>
        PluginPresetFiles.of(box.name).ifSome(file => PluginPresets.step(box, file, chosen.get(box), direction)
            .ifSome(preset => service.presets.applyPluginPreset(adapter, file, preset)))

    // any edit of the project may change the answer, once per frame
    export const subscribe = (service: StudioService, box: DeviceSchemaBox, observer: Procedure<void>): Subscription => {
        const deferred = deferNextFrame(() => observer())
        return Terminable.many(
            service.project.boxGraph.subscribeToAllUpdates({onUpdate: () => deferred.request()}),
            notifier.subscribe(other => {if (other === box) {deferred.request()}}),
            deferred)
    }
}
