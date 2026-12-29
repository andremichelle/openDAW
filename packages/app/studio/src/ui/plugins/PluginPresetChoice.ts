import {Exec, Notifier, Option, RuntimeNotifier, Subscription, Terminable, tryCatch} from "@opendaw/lib-std"
import {deferNextFrame} from "@opendaw/lib-dom"
import {DeviceSchemaBox, Propagation} from "@opendaw/lib-box"
import {PluginPreset, PluginPresetFile, PluginPresets} from "@opendaw/studio-adapters"
import {PluginPresetFiles, Project} from "@opendaw/studio-core"

// The presets a plugin brings along, for the preset menu and the step buttons of the device's header. They are in no list of the
// PresetService, so neither the Device Browser nor the Spotlight shows them. Each one sets the values of the device in place, one undo step
export namespace PluginPresetChoice {
    // the preset chosen last per device, until the studio closes
    const chosen: WeakMap<DeviceSchemaBox, PluginPreset> = new WeakMap()
    const notifier: Notifier<DeviceSchemaBox> = new Notifier()

    export const apply = ({editing}: Project, box: DeviceSchemaBox, file: PluginPresetFile, preset: PluginPreset): void => {
        const {status, error} = tryCatch(() => editing.modify(() => PluginPresets.apply(box, file, preset)))
        if (status === "failure") {
            console.warn(error)
            RuntimeNotifier.notify({message: "Cannot apply preset.", icon: "Warning"})
        } else {
            chosen.set(box, preset)
            notifier.notify(box)
        }
    }

    // after (1) or before (-1) the current one in the order of the menu, none at the ends
    export const next = (box: DeviceSchemaBox, direction: -1 | 1): Option<PluginPreset> => PluginPresetFiles.of(box.name)
        .flatMap(file => PluginPresets.step(box, file, chosen.get(box), direction))

    export const step = (project: Project, box: DeviceSchemaBox, direction: -1 | 1): void => PluginPresetFiles.of(box.name)
        .ifSome(file => next(box, direction).ifSome(preset => apply(project, box, file, preset)))

    // of the preset the device has, with a star once a value differs from it
    export const nameOf = (box: DeviceSchemaBox): Option<string> => PluginPresetFiles.of(box.name)
        .flatMap(file => PluginPresets.current(box, file, chosen.get(box)))
        .map(({preset, changed}) => changed ? `${preset.name} *` : preset.name)

    // when the current preset may have changed, once per frame
    export const catchupAndSubscribe = (box: DeviceSchemaBox, observer: Exec): Subscription => {
        const deferred = deferNextFrame(observer)
        observer()
        return Terminable.many(
            box.graph.subscribeVertexUpdates(Propagation.Children, box.address, () => deferred.request()),
            notifier.subscribe(other => {if (other === box) {deferred.request()}}),
            deferred)
    }
}
