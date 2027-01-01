import {Exec, isDefined, MutableObservableOption, Notifier, Option, Optional, RuntimeNotifier, Subscription, Terminable, tryCatch} from "@opendaw/lib-std"
import {deferNextFrame} from "@opendaw/lib-dom"
import {Runtime} from "@opendaw/lib-runtime"
import {DeviceSchemaBox, Propagation, Update} from "@opendaw/lib-box"
import {DeviceBoxAdapter, PluginBoxNames, PluginDeviceKey, PluginPreset, PluginPresetFile, PluginPresets} from "@opendaw/studio-adapters"
import {PluginPresetFiles, PresetEntry, Project} from "@opendaw/studio-core"
import {DeviceStates} from "@/ui/browse/DeviceStates"
import type {PresetService} from "@/ui/browse/PresetService"

// The presets of an installed plugin's device for the step buttons in its header, in the order of the preset menu: those the
// user saved and those shared with everybody, then those the plugin brings along. The plugin's are in no list of the PresetService, so neither the Device Browser
// nor the Spotlight shows them. Each one is one undo step
export namespace PluginPresetChoice {
    type Saved = Pick<PresetService, "presetsFor" | "applyPresetTo" | "beforePreset" | "clearCursor" | "userIndex" | "cloudIndex" | "communityIndex">

    export type Construct = { readonly project: Project, readonly presets: Saved, readonly adapter: DeviceBoxAdapter, readonly box: DeviceSchemaBox }

    type Identity = Pick<PresetEntry, "uuid" | "source">

    type Choice =
        | { readonly type: "none" }
        | { readonly type: "saved", readonly entry: Identity }
        | { readonly type: "brought", readonly preset: PluginPreset }

    type Current = { readonly index: number, readonly name: string, readonly changed: boolean }

    const choices: DeviceStates<Choice> = new DeviceStates()
    // a saved preset is read first, the clicks meanwhile wait for it
    const queues: WeakMap<DeviceSchemaBox, Promise<void>> = new WeakMap()
    const notifier: Notifier<DeviceSchemaBox> = new Notifier()
    const broughtPresets: WeakMap<DeviceSchemaBox, MutableObservableOption<PluginPreset>> = new WeakMap()

    const fileOf = (box: DeviceSchemaBox): Optional<PluginPresetFile> => PluginPresetFiles.of(box.name).unwrapOrUndefined()

    // a preset is about to be loaded into the device, which keeps its box
    export const begin = (box: DeviceSchemaBox): void => choices.begin(box, {type: "none"})

    // the device has just been given this preset, or was saved as it
    export const choose = (box: DeviceSchemaBox, entry: Identity): void => {
        choices.put(box, {type: "saved", entry})
        broughtPresets.get(box)?.clear()
        notifier.notify(box)
    }

    export const apply = ({project: {editing}, presets, adapter, box}: Construct, file: PluginPresetFile, preset: PluginPreset): void => {
        presets.beforePreset(adapter)
        const {status, error} = tryCatch(() => editing.modify(() => PluginPresets.apply(box, file, preset)))
        if (status === "failure") {
            console.warn(error)
            RuntimeNotifier.notify({message: "Cannot apply preset.", icon: "Warning"})
        } else {
            choices.put(box, {type: "brought", preset})
            broughtPresets.get(box)?.clear()
            presets.clearCursor(adapter)
            notifier.notify(box)
        }
    }

    const savedOf = ({presets, adapter: {type}, box}: Construct): ReadonlyArray<PresetEntry> =>
        type === "instrument" || type === "audio-effect" || type === "midi-effect"
            ? PluginDeviceKey.ofBox(box).mapOr(key => presets.presetsFor(type, key), []) : []

    const listOf = (construct: Construct): ReadonlyArray<PresetEntry | PluginPreset> => {
        const file = fileOf(construct.box)
        return [...savedOf(construct), ...(isDefined(file) ? PluginPresets.ordered(file) : [])]
    }

    export const isEmpty = (construct: Construct): boolean => listOf(construct).length === 0

    // the chosen one while the device has its values, else one of the plugin's that fits, else the chosen one as changed
    const currentOf = (construct: Construct): Option<Current> => {
        const {box} = construct
        const file = fileOf(box)
        const saved = savedOf(construct)
        const {state: choice, changed} = choices.nearest(box) ?? {state: {type: "none"}, changed: false}
        const brought = (preset: Optional<PluginPreset>): Option<Current> => isDefined(file)
            ? PluginPresets.current(box, file, preset).map(({preset, changed}) =>
                ({index: saved.length + PluginPresets.ordered(file).indexOf(preset), name: preset.name, changed}))
            : Option.None
        if (choice.type === "none") {return brought(undefined)}
        if (choice.type === "brought") {return brought(choice.preset)}
        const index = saved.findIndex(({source, uuid}) => source === choice.entry.source && uuid === choice.entry.uuid)
        // deleted meanwhile, or a rack the device came with
        if (index === -1) {return brought(undefined)}
        const current: Current = {index, name: saved[index].name, changed}
        return changed ? brought(undefined).match({none: () => Option.wrap(current), some: other => Option.wrap(other)}) : Option.wrap(current)
    }

    // the preset of the plugin's own the device has, also when a value was changed since. Cheap enough for every frame
    export const broughtOf = (box: DeviceSchemaBox): Option<PluginPreset> => {
        const known = broughtPresets.get(box) ?? watchBrought(box)
        if (known.isEmpty()) {findBrought(box).ifSome(preset => known.wrap(preset))}
        return known
    }

    const findBrought = (box: DeviceSchemaBox): Option<PluginPreset> => PluginPresetFiles.of(box.name).flatMap(file => {
        const choice = choices.nearest(box)?.state
        return PluginPresets.current(box, file, choice?.type === "brought" ? choice.preset : undefined).map(({preset}) => preset)
    })

    // until the project is closed
    const watchBrought = (box: DeviceSchemaBox): MutableObservableOption<PluginPreset> => {
        const option = new MutableObservableOption<PluginPreset>()
        box.graph.subscribeToAllUpdates({onUpdate: () => option.clear()})
        broughtPresets.set(box, option)
        return option
    }

    // after (1) or before (-1) the current one in the order of the menu, none at the ends
    export const next = (construct: Construct, direction: -1 | 1): Option<PresetEntry | PluginPreset> =>
        Option.wrap(listOf(construct)[currentOf(construct).mapOr(({index}) => index, -1) + direction])

    export const step = (construct: Construct, direction: -1 | 1): Promise<void> => {
        const {presets, adapter, box} = construct
        const stepped = (queues.get(box) ?? Promise.resolve()).then(async () => {
            if (!box.isAttached()) {return}
            const preset = next(construct, direction).unwrapOrUndefined()
            if (!isDefined(preset)) {return}
            if ("uuid" in preset) {return presets.applyPresetTo(adapter, preset)}
            PluginPresetFiles.of(box.name).ifSome(file => apply(construct, file, preset))
        }).catch(reason => console.warn(reason))
        queues.set(box, stepped)
        return stepped
    }

    // of the preset the device has, with a star once a value differs from it
    export const nameOf = (construct: Construct): Option<string> =>
        currentOf(construct).map(({name, changed}) => changed ? `${name} *` : name)

    // when the current preset or the list may have changed, once per frame
    export const catchupAndSubscribe = ({presets, box}: Construct, observer: Exec): Subscription => {
        const deferred = deferNextFrame(observer)
        // comparing thousands of boxes takes long, so it waits for the end of a drag
        const settled = Runtime.debounce(() => {if (box.isAttached()) {deferred.request()}}, 100)
        observer()
        return Terminable.many(
            box.graph.subscribeVertexUpdates(Propagation.Children, box.address, () => deferred.request()),
            // the plugin's other boxes are part of the sound, one that is gone is told by its name
            box.graph.subscribeToAllUpdates({
                onUpdate: (update: Update) => {
                    const name = update.type === "new" || update.type === "delete" ? update.name
                        : box.graph.findBox(update.address.uuid).mapOr(other => other.name, "")
                    if (name !== box.name && name.includes(":") && PluginBoxNames.pluginIdOf(name) === PluginBoxNames.pluginIdOf(box.name)) {settled()}
                }
            }),
            notifier.subscribe(other => {if (other === box) {deferred.request()}}),
            ...[presets.userIndex, presets.cloudIndex, presets.communityIndex].map(index => index.subscribe(() => deferred.request())),
            deferred)
    }
}
