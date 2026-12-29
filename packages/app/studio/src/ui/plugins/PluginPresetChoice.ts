import {Exec, Func, int, Notifier, Option, Procedure, RuntimeNotifier, Subscription, Terminable, tryCatch} from "@opendaw/lib-std"
import {deferNextFrame} from "@opendaw/lib-dom"
import {DeviceSchemaBox} from "@opendaw/lib-box"
import {PluginEditorContext, PluginPreset, PluginPresetFile, PluginPresetPart, PluginPresets} from "@opendaw/studio-adapters"
import {PluginPresetFiles, Project} from "@opendaw/studio-core"

// The presets a plugin brings along, for the preset menu and the plugin's editor. They are in no list of the PresetService,
// so neither the Device Browser nor the Spotlight shows them. Each change sets the values of the device in place, one undo step
export namespace PluginPresetChoice {
    // the preset chosen last per device, until the studio closes
    const chosen: WeakMap<DeviceSchemaBox, PluginPreset> = new WeakMap()
    const notifier: Notifier<DeviceSchemaBox> = new Notifier()

    const modify = ({editing}: Project, procedure: Exec, then: Exec): void => {
        const {status, error} = tryCatch(() => editing.modify(procedure))
        if (status === "failure") {
            console.warn(error)
            RuntimeNotifier.notify({message: "Cannot apply preset.", icon: "Warning"})
        } else {
            then()
        }
    }

    const withFile = (box: DeviceSchemaBox, procedure: Procedure<PluginPresetFile>): void => PluginPresetFiles.of(box.name).ifSome(procedure)

    const take = (project: Project, box: DeviceSchemaBox, find: Func<PluginPresetFile, Option<PluginPreset>>): void =>
        withFile(box, file => find(file).ifSome(preset => apply(project, box, file, preset)))

    export const apply = (project: Project, box: DeviceSchemaBox, file: PluginPresetFile, preset: PluginPreset): void =>
        modify(project, () => PluginPresets.apply(box, file, preset), () => {
            chosen.set(box, preset)
            notifier.notify(box)
        })

    // `index` counts in the order of the menu
    export const choose = (project: Project, box: DeviceSchemaBox, index: int): void =>
        take(project, box, file => Option.wrap(PluginPresets.ordered(file)[index]))

    export const step = (project: Project, box: DeviceSchemaBox, direction: -1 | 1): void =>
        take(project, box, file => PluginPresets.step(box, file, chosen.get(box), direction))

    export const reset = (project: Project, box: DeviceSchemaBox): void => withFile(box, file =>
        modify(project, () => PluginPresets.apply(box, file, {name: "", values: {}}), () => {
            chosen.delete(box)
            notifier.notify(box)
        }))

    export const mix = (project: Project, box: DeviceSchemaBox, parts: ReadonlyArray<PluginPresetPart>): void => withFile(box, file =>
        modify(project, () => PluginPresets.mix(box, file, parts), () => notifier.notify(box)))

    export const list = (box: DeviceSchemaBox): ReadonlyArray<PluginEditorContext.PresetEntry> => PluginPresetFiles.of(box.name)
        .mapOr(file => PluginPresets.ordered(file).map(({name, group, author}) => ({name, group, author})), [])

    export const current = (box: DeviceSchemaBox): Option<PluginEditorContext.Preset> => PluginPresetFiles.of(box.name)
        .flatMap(file => PluginPresets.current(box, file, chosen.get(box)).map(({preset, changed}) => {
            const {name, group, author} = preset
            return {name, group, author, index: PluginPresets.ordered(file).indexOf(preset), changed}
        }))

    // any edit of the project may change the current one, once per frame
    export const subscribe = ({boxGraph}: Project, box: DeviceSchemaBox, observer: Exec): Subscription => {
        const deferred = deferNextFrame(observer)
        return Terminable.many(
            boxGraph.subscribeToAllUpdates({onUpdate: () => deferred.request()}),
            notifier.subscribe(other => {if (other === box) {deferred.request()}}),
            deferred)
    }
}
