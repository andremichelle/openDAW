import {Exec, isDefined, Notifier, Option, Optional, RuntimeNotifier, Subscription, Terminable, tryCatch} from "@opendaw/lib-std"
import {deferNextFrame} from "@opendaw/lib-dom"
import {DeviceSchemaBox, PrimitiveValues, Propagation} from "@opendaw/lib-box"
import {DeviceBoxAdapter, PluginDeviceKey, PluginPreset, PluginPresetFile, PluginPresets} from "@opendaw/studio-adapters"
import {PluginPresetFiles, PresetEntry, Project} from "@opendaw/studio-core"
import type {PresetService} from "@/ui/browse/PresetService"

// The presets of an installed plugin's device for the step buttons in its header, in the order of the preset menu: those the
// user saved, then those the plugin brings along. The plugin's are in no list of the PresetService, so neither the Device Browser
// nor the Spotlight shows them. Each one is one undo step
export namespace PluginPresetChoice {
    type Saved = Pick<PresetService, "presetsFor" | "applyPresetTo" | "cursorFor" | "clearCursor" | "userIndex">

    export type Construct = { readonly project: Project, readonly presets: Saved, readonly adapter: DeviceBoxAdapter, readonly box: DeviceSchemaBox }

    // a saved preset with the values the device had from it, its file is not read again
    type Choice =
        | { readonly type: "saved", readonly entry: PresetEntry, readonly values: ReadonlyMap<string, PrimitiveValues> }
        | { readonly type: "brought", readonly preset: PluginPreset }

    type Current = { readonly index: number, readonly name: string, readonly changed: boolean }

    // the preset chosen last per device, until the studio closes
    const chosen: WeakMap<DeviceSchemaBox, Choice> = new WeakMap()
    // a saved preset is read first, the clicks meanwhile wait for it
    const queues: WeakMap<DeviceSchemaBox, Promise<void>> = new WeakMap()
    const notifier: Notifier<DeviceSchemaBox> = new Notifier()

    const fileOf = (box: DeviceSchemaBox): Optional<PluginPresetFile> => PluginPresetFiles.of(box.name).unwrapOrUndefined()

    // the device has just been given this preset, or was saved as it
    export const choose = (box: DeviceSchemaBox, entry: PresetEntry): void => {
        chosen.set(box, {type: "saved", entry, values: PluginPresets.valuesOf(box, fileOf(box))})
        notifier.notify(box)
    }

    export const apply = ({project: {editing}, presets, adapter, box}: Construct, file: PluginPresetFile, preset: PluginPreset): void => {
        const {status, error} = tryCatch(() => editing.modify(() => PluginPresets.apply(box, file, preset)))
        if (status === "failure") {
            console.warn(error)
            RuntimeNotifier.notify({message: "Cannot apply preset.", icon: "Warning"})
        } else {
            chosen.set(box, {type: "brought", preset})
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

    // a saved preset with samples or boxes of its own brings a new device, which knows its preset from the cursor
    const choiceOf = ({presets, adapter, box}: Construct, saved: ReadonlyArray<PresetEntry>): Optional<Choice> => {
        const known = chosen.get(box)
        if (isDefined(known)) {return known}
        const cursor = presets.cursorFor(adapter).unwrapOrUndefined()
        const entry = saved.find(({source, uuid}) => cursor === `${source}:${uuid}`)
        if (!isDefined(entry)) {return undefined}
        const choice: Choice = {type: "saved", entry, values: PluginPresets.valuesOf(box, fileOf(box))}
        chosen.set(box, choice)
        return choice
    }

    // the chosen one while the device has its values, else one of the plugin's that fits, else the chosen one as changed
    const currentOf = (construct: Construct): Option<Current> => {
        const {box} = construct
        const file = fileOf(box)
        const saved = savedOf(construct)
        const choice = choiceOf(construct, saved)
        const brought = (preset: Optional<PluginPreset>): Option<Current> => isDefined(file)
            ? PluginPresets.current(box, file, preset).map(({preset, changed}) =>
                ({index: saved.length + PluginPresets.ordered(file).indexOf(preset), name: preset.name, changed}))
            : Option.None
        if (choice?.type !== "saved") {return brought(choice?.preset)}
        const index = saved.findIndex(({source, uuid}) => source === choice.entry.source && uuid === choice.entry.uuid)
        // deleted meanwhile
        if (index === -1) {return brought(undefined)}
        const {name} = saved[index]
        if (PluginPresets.hasValues(box, choice.values)) {return Option.wrap({index, name, changed: false})}
        return brought(undefined).match({none: () => Option.wrap({index, name, changed: true}), some: current => Option.wrap(current)})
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
        observer()
        return Terminable.many(
            box.graph.subscribeVertexUpdates(Propagation.Children, box.address, () => deferred.request()),
            notifier.subscribe(other => {if (other === box) {deferred.request()}}),
            presets.userIndex.subscribe(() => deferred.request()),
            deferred)
    }
}
