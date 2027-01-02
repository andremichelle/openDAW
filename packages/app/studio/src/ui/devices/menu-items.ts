import {
    AudioUnitBoxAdapter,
    AudioUnitGroups,
    DeviceBoxAdapter,
    DeviceHost,
    Devices,
    EffectDeviceBoxAdapter,
    InstrumentBox,
    InstrumentCompositeBoxAdapter,
    InstrumentCompositeCellBoxAdapter,
    InstrumentFactories,
    PluginDeviceKey,
    PlayfieldDeviceBoxAdapter
} from "@opendaw/studio-adapters"
import {
    AudioUnitAsLayer, AudioUnitsClipboard, ClipboardManager, DevicesClipboard, EffectBox, EffectFactories, InstrumentPresetKey, MenuItem, PluginFactories, NestedHostExit, PadsClipboard,
    PresetEntry
} from "@opendaw/studio-core"
import {Dialogs} from "@/ui/components/dialogs"
import {Box, IndexedBox, PrimitiveField, PrimitiveValues, Vertex} from "@opendaw/lib-box"
import {Editing, int, isDefined, isInstanceOf, Option, Optional, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {Clipboard} from "@opendaw/lib-dom"
import {InstrumentCompositeBox, InstrumentCompositeCellBox} from "@opendaw/studio-boxes"
import {Pointers} from "@opendaw/studio-enums"
import {StudioService} from "@/service/StudioService"
import {openManual} from "@/ui/manuals"
import {PresetEffectKind} from "@/ui/browse/PresetService"
import {GlobalShortcuts} from "@/ui/shortcuts/GlobalShortcuts"
import {DeviceDialog} from "@/ui/browse/DeviceDialog"
import {DeviceSlot} from "@/ui/browse/DeviceSlot"
import {DeviceUpdates} from "@/service/DeviceUpdates"
import {CommunityConnection} from "@/community/CommunityConnection"

export namespace MenuItems {
    export const movePadToUnit = (service: StudioService, pad: InstrumentCompositeCellBoxAdapter): MenuItem =>
        MenuItem.default({label: "Move to Own Track", hidden: !pad.isPad, selectable: pad.inputAdapter.nonEmpty()})
            .setTriggerProcedure(() => {
                const {editing, api, userEditingManager} = service.project
                editing.modify(() => api.movePadToUnit(pad.box).match({
                    ok: unit => userEditingManager.audioUnit.edit(unit.editing),
                    err: reason => console.warn(reason)
                }))
            })

    // a pad copies as an audio unit, so a pad also takes any copied audio unit
    export const padClipboard = (service: StudioService, playfield: PlayfieldDeviceBoxAdapter, key: int,
                                 pad: Option<InstrumentCompositeCellBox>): ReadonlyArray<MenuItem> => {
        const {editing, api} = service.project
        const copy = (cell: InstrumentCompositeCellBox) => PadsClipboard.copyEntry(cell, playfield.audioUnitBoxAdapter().box)
        return [
            MenuItem.default({label: "Copy", selectable: pad.nonEmpty(), separatorBefore: true})
                .setTriggerProcedure(() => pad.flatMap(copy).ifSome(entry => ClipboardManager.write(entry))),
            MenuItem.default({label: "Cut", selectable: pad.nonEmpty()})
                .setTriggerProcedure(() => pad.ifSome(cell => copy(cell).ifSome(entry => {
                    ClipboardManager.write(entry, true)
                    editing.modify(() => api.deleteCompositeLayer(cell))
                }))),
            MenuItem.default({label: "Paste"})
                .setTriggerProcedure(async () => {
                    const system = (await Option.async(Clipboard.readText())).flatMap(ClipboardManager.decode)
                    const entry = system.nonEmpty() ? system : ClipboardManager.peek()
                    if (!playfield.box.isAttached()) {return}
                    if (entry.mapOr(entry => entry.type !== "audio-units", true)) {
                        RuntimeNotifier.notify({message: "The clipboard holds no pad or audio unit", icon: "Warning"})
                        return
                    }
                    await AudioUnitsClipboard.prepare(entry.unwrap().data)
                    if (!playfield.box.isAttached()) {return}
                    editing.modify(() => api.pasteAudioUnitAsPad(playfield.box, key, entry.unwrap().data)
                        .match({ok: () => ClipboardManager.notifyPasted(entry.unwrap()), err: reason => RuntimeNotifier.notify({message: reason, icon: "Warning"})}))
                })
        ]
    }

    const isEdited = ({project}: StudioService, cell: InstrumentCompositeCellBoxAdapter): boolean =>
        project.userEditingManager.audioUnit.get().mapOr(({box}) => box === cell.box, false)

    // an opened cell is left for its parent first
    export const deleteCell = (service: StudioService, cell: InstrumentCompositeCellBoxAdapter): void => {
        const {editing, api, userEditingManager} = service.project
        editing.modify(() => {
            if (isEdited(service, cell)) {userEditingManager.audioUnit.edit(backTargetOfCell(cell))}
            api.deleteCompositeLayer(cell.box)
        })
    }

    export const forAudioUnitInput = (parent: MenuItem, service: StudioService, deviceHost: DeviceHost): void => {
        const {project} = service
        const {editing, api} = project
        const audioUnit = deviceHost.audioUnitBoxAdapter()
        const {manualUrl, name} = deviceHost.inputAdapter.mapOr(input => ({
            manualUrl: input.manualUrl,
            name: input.labelField.getValue()
        }), {manualUrl: "manuals", name: "Unknown"})
        parent.addMenuItem(
            populateMenuItemToNavigateToManual(manualUrl, name),
            MenuItem.default({label: "Replace…", hidden: !DeviceSlot.canReplaceInstrument(deviceHost)})
                .setTriggerProcedure(() => DeviceDialog.open(service, {type: "replace-instrument", host: deviceHost}))
        )
        deviceHost.inputAdapter.ifSome(({box}) => DeviceUpdates.populateMenu(parent, service, box))
        if (deviceHost instanceof InstrumentCompositeCellBoxAdapter) {
            populatePresetSubmenu(parent, service, deviceHost, {kind: "instrument-context"})
            parent.addMenuItem(copyAudioUnit(audioUnit, {separatorBefore: true}))
            parent.addMenuItem(MenuItem.default({label: "Duplicate layer", separatorBefore: true, hidden: deviceHost.isPad})
                .setTriggerProcedure(() => editing.modify(() => {
                    const edited = isEdited(service, deviceHost)
                    const duplicate = api.duplicateCompositeLayer(deviceHost.box)
                    if (edited) {project.userEditingManager.audioUnit.edit(duplicate)}
                })))
            parent.addMenuItem(movePadToUnit(service, deviceHost))
            parent.addMenuItem(MenuItem.default({label: deviceHost.isPad ? "Delete pad" : "Delete layer", separatorBefore: deviceHost.isPad})
                .setTriggerProcedure(() => deleteCell(service, deviceHost)))
            return
        }
        const instrumentBox = deviceHost.inputField.pointerHub.incoming().at(0)?.box
        const instrumentKey = isDefined(instrumentBox) ? InstrumentFactories.keyOfBox(instrumentBox) : undefined
        parent.addMenuItem(MenuItem.default({
            label: "Wrap into Composite",
            hidden: !isDefined(instrumentKey) || !InstrumentFactories.isLayerInstrument(InstrumentFactories.Named[instrumentKey])
        }).setTriggerProcedure(() => {
            if (!isDefined(instrumentBox)) {return}
            editing.modify(() => {
                const attempt = api.wrapInstrumentIntoComposite(instrumentBox as InstrumentBox)
                if (attempt.isFailure()) {console.debug(attempt.failureReason())}
            })
        }))
        populatePresetSubmenu(parent, service, deviceHost, {kind: "instrument-context"})
        parent.addMenuItem(copyAudioUnit(audioUnit, {separatorBefore: true}))
        deviceHost.inputAdapter.ifSome(input => {
            if (isInstanceOf(input.box, InstrumentCompositeBox)) {parent.addMenuItem(pasteAudioUnitAsLayer(service, input.box))}
        })
        parent.addMenuItem(MenuItem.default({
            label: `Delete '${audioUnit.label}'`,
            hidden: audioUnit.isOutput,
            separatorBefore: true
        }).setTriggerProcedure(() => editing.modify(() => project.api.deleteAudioUnit(audioUnit.box))))
    }

    export const copyAudioUnit = (audioUnit: AudioUnitBoxAdapter, options?: { separatorBefore?: boolean }): MenuItem =>
        MenuItem.default({label: "Copy AudioUnit",
            selectable: !AudioUnitGroups.isGroup(audioUnit.box), hidden: audioUnit.isOutput, separatorBefore: options?.separatorBefore})
            .setTriggerProcedure(() => AudioUnitsClipboard.copyEntry(audioUnit).ifSome(ClipboardManager.write))

    // the system clipboard is async, so the item is enabled by this session's last copy and reads the system
    // clipboard first when triggered
    export const pasteAudioUnitAsLayer = (service: StudioService, composite: InstrumentCompositeBox): MenuItem =>
        MenuItem.default({
            label: "Paste AudioUnit as Layer",
            selectable: ClipboardManager.peek().mapOr(entry => entry.type === "audio-units", false)
        }).setTriggerProcedure(async () => {
            const {editing, api, userEditingManager} = service.project
            const system = (await Option.async(Clipboard.readText())).flatMap(ClipboardManager.decode)
            const entry = system.nonEmpty() ? system : ClipboardManager.peek()
            if (entry.mapOr(entry => entry.type !== "audio-units", true) || !composite.isAttached()) {return}
            const {data} = entry.unwrap()
            await AudioUnitsClipboard.prepare(data)
            if (!composite.isAttached()) {return}
            const targetUnit = service.project.boxAdapters.adapterFor(composite, InstrumentCompositeBoxAdapter).audioUnitBoxAdapter().box
            const notes: Option<AudioUnitAsLayer.Notes> = AudioUnitAsLayer.clipboardHasNotes(data) && AudioUnitAsLayer.hasNotes(targetUnit)
                ? await Dialogs.choose<AudioUnitAsLayer.Notes>({
                    headline: "Both have notes",
                    message: "The copied audio unit and this track both hold notes. What should happen to the copied notes?",
                    choices: [
                        {text: "Drop copied notes", value: "keep"},
                        {text: "Replace existing notes", value: "replace"},
                        {text: "Append", value: "append"}
                    ]
                })
                : Option.wrap("append")
            if (notes.isEmpty() || !composite.isAttached()) {return}
            const attempt = editing.modify(() => api.pasteAudioUnitAsLayer(composite, data, notes.unwrap())).unwrap()
            if (attempt.isFailure()) {
                RuntimeNotifier.notify({message: attempt.failureReason(), icon: "Warning"})
            } else {
                userEditingManager.audioUnit.edit(attempt.result().cellBox)
                ClipboardManager.notifyPasted(entry.unwrap())
            }
        })

    export const backTargetOfCell = (cell: DeviceHost): Vertex<Pointers> => NestedHostExit.targetsOf(cell)[0]

    export const createForValue = <V extends PrimitiveValues>(editing: Editing,
                                                              label: string,
                                                              primitive: PrimitiveField<V, any>,
                                                              value: V) =>
        MenuItem.default({label, checked: primitive.getValue() === value})
            .setTriggerProcedure(() => editing.modify(() => primitive.setValue(value)))

    export const forCompositeCell = (parent: MenuItem, host: DeviceHost, composite: DeviceBoxAdapter): void => {
        parent.addMenuItem(
            populateMenuItemToNavigateToManual(composite.manualUrl, composite.labelField.getValue()),
            copyAudioUnit(host.audioUnitBoxAdapter(), {separatorBefore: true})
        )
    }

    export const forEffectDevice = (parent: MenuItem,
                                    service: StudioService,
                                    host: DeviceHost,
                                    device: EffectDeviceBoxAdapter): void => {
        const {project} = service
        const {editing} = project
        parent.addMenuItem(
            populateMenuItemToNavigateToManual(device.manualUrl, device.labelField.getValue()),
            MenuItem.default({label: "Replace…"})
                .setTriggerProcedure(() => DeviceDialog.open(service, DeviceSlot.forEffect(device))),
            MenuItem.default({label: "Wrap into Composite", hidden: device.type !== "audio-effect"})
                .setTriggerProcedure(() => editing.modify(() => {
                    const boxes = selectedInChain(service, device).map(({box}) => box)
                        .filter((box): box is EffectBox => box.tags.deviceType === "audio-effect")
                    const attempt = project.api.wrapEffectsIntoComposite(boxes)
                    if (attempt.isFailure()) {console.debug(attempt.failureReason())}
                })),
            MenuItem.default({label: "Wrap into FX Bundler"})
                .setTriggerProcedure(() => {
                    const boxes = selectedInChain(service, device).map(({box}) => box)
                        .filter((box): box is EffectBox => box.tags.deviceType === device.type)
                    editing.modify(() => project.api.wrapEffectsIntoBundler(boxes)).ifSome(attempt => {
                        if (attempt.isFailure()) {RuntimeNotifier.notify({message: attempt.failureReason(), icon: "Warning"})}
                    })
                })
        )
        DeviceUpdates.populateMenu(parent, service, device.box)
        populatePresetSubmenu(parent, service, host, {kind: "effect-context", device})
        parent.addMenuItem(
            copyAudioUnit(host.audioUnitBoxAdapter(), {separatorBefore: true}),
            populateMenuItemToDuplicateDevice(service, host, device),
            populateMenuItemToDeleteDevice(editing, device)
        )
    }

    const populateMenuItemToDuplicateDevice = (service: StudioService,
                                               host: DeviceHost,
                                               device: EffectDeviceBoxAdapter,
                                               options?: { separatorBefore?: boolean }) => {
        const {editing, deviceSelection, boxGraph, boxAdapters} = service.project
        return MenuItem.default({
            label: `Duplicate '${device.labelField.getValue()}'`,
            shortcut: GlobalShortcuts["copy-device"].shortcut.format(),
            separatorBefore: options?.separatorBefore
        }).setTriggerProcedure(() => {
            if (!deviceSelection.isSelected(device)) {
                deviceSelection.deselectAll()
                deviceSelection.select(device)
            }
            DevicesClipboard.duplicate({
                getEnabled: () => true,
                editing,
                selection: deviceSelection,
                boxGraph,
                boxAdapters,
                getHost: () => Option.wrap(host)
            })
        })
    }

    const populateMenuItemToNavigateToManual = (path: string, name: string) => {
        return MenuItem.default({label: `Visit '${name}' Manual...`})
            .setTriggerProcedure(() => openManual(path))
    }

    const populateMenuItemToDeleteDevice = (editing: Editing,
                                            device: EffectDeviceBoxAdapter,
                                            options?: { separatorBefore?: boolean }) => {
        const label = `Delete '${device.labelField.getValue()}'`
        return MenuItem.default({label, separatorBefore: options?.separatorBefore})
            .setTriggerProcedure(() => editing.modify(() => Devices.deleteEffectDevices([device])))
    }

    // the selected effects sharing the device's chain, the device itself always among them
    const selectedInChain = (service: StudioService, device: EffectDeviceBoxAdapter): ReadonlyArray<EffectDeviceBoxAdapter> => {
        const host = device.deviceHost()
        const sameChain = service.project.deviceSelection.selected()
            .filter((selected): selected is EffectDeviceBoxAdapter => selected.type === device.type && selected.deviceHost() === host)
        return sameChain.includes(device) ? sameChain : [...sameChain, device]
    }

    type PresetContext =
        | { kind: "instrument-context" }
        | { kind: "effect-context", device: EffectDeviceBoxAdapter }

    const resolveInstrumentTarget = (host: DeviceHost): { key: InstrumentPresetKey, uuid: UUID.String } | null => {
        const inputBox = host.hostsInstrument
            ? host.inputAdapter.map(adapter => adapter.box).unwrapOrUndefined()
            : host.audioUnitBoxAdapter().box.input.pointerHub.incoming().at(0)?.box
        if (!isDefined(inputBox)) {return null}
        const key = PluginFactories.instrumentKeyOf(inputBox).unwrapOrUndefined()
        return isDefined(key) ? {key, uuid: UUID.toString(inputBox.address.uuid)} : null
    }

    // stock or of an installed plugin
    const effectKeyOf = (box: Box): Optional<string> =>
        EffectFactories.keyOfBox(box) ?? PluginDeviceKey.ofBox(box).unwrapOrUndefined()

    const sameKindEffectsInHost = (service: StudioService,
                                   host: DeviceHost,
                                   kind: PresetEffectKind): ReadonlyArray<EffectDeviceBoxAdapter> =>
        service.project.deviceSelection.selected()
            .filter((entry): entry is EffectDeviceBoxAdapter =>
                entry.type === kind && entry.deviceHost() === host)
            .toSorted((a, b) => a.indexField.getValue() - b.indexField.getValue())

    // A host that takes no chain of `kind` (a one-sided composite entry) holds no such effects.
    const allEffectsInHost = (service: StudioService,
                              host: DeviceHost,
                              kind: PresetEffectKind): ReadonlyArray<EffectDeviceBoxAdapter> =>
        DeviceHost.chainFieldOf(host, kind === "audio-effect" ? "audio" : "midi")
            .mapOr(field => field.pointerHub.incoming()
                .map(({box}) => service.project.boxAdapters.adapterFor(box, Devices.isAny))
                .filter((adapter): adapter is EffectDeviceBoxAdapter =>
                    adapter.type === "audio-effect" || adapter.type === "midi-effect")
                .toSorted((a, b) => a.indexField.getValue() - b.indexField.getValue()), [])

    // while the studio is connected to the openDAW Community: save as usual, then share what was saved (founder,
    // 2026-12-09: finding the new preset in the Device Browser first was cumbersome)
    const shareItem = (service: StudioService, submenu: MenuItem, label: string, save: () => Promise<void>): void => {
        if (CommunityConnection.current.isEmpty()) {return}
        submenu.addMenuItem(MenuItem.default({label})
            .setTriggerProcedure(() => service.presets.saveAndShareOnCommunity(save).catch(console.warn)))
    }

    const populatePresetSubmenu = (parent: MenuItem,
                                   service: StudioService,
                                   host: DeviceHost,
                                   context: PresetContext): void => {
        const presets = service.presets
        const instrumentTarget = resolveInstrumentTarget(host)
        parent.addMenuItem(
            MenuItem.default({label: "Preset", separatorBefore: true})
                .setRuntimeChildrenProcedure(submenu => {
                    if (context.kind === "instrument-context" && isDefined(instrumentTarget)) {
                        const labeled = host.inputAdapter.mapOr(input => input.labelField.getValue(), "")
                        const deviceName = labeled.length > 0 ? labeled : PluginDeviceKey.nameOf(instrumentTarget.key)
                        const save = () => presets.saveAsInstrumentPreset(
                            instrumentTarget.key, instrumentTarget.uuid, {excludeEffects: true})
                        submenu.addMenuItem(MenuItem.default({label: `Save '${deviceName}' as Preset`})
                            .setTriggerProcedure(() => save().catch(console.warn)))
                        shareItem(service, submenu, `Share '${deviceName}' on the Community…`, save)
                    } else if (context.kind === "effect-context") {
                        const effectKind: PresetEffectKind = context.device.type === "audio-effect"
                            ? "audio-effect" : "midi-effect"
                        const effectBox = context.device.box as IndexedBox
                        const deviceKey = effectKeyOf(effectBox)
                        if (isDefined(deviceKey)) {
                            const labeled = context.device.labelField.getValue()
                            const deviceName = labeled.length > 0 ? labeled : PluginDeviceKey.nameOf(deviceKey)
                            const save = () => presets.saveAsSingleEffectPreset(effectKind, deviceKey, effectBox)
                            submenu.addMenuItem(MenuItem.default({label: `Save '${deviceName}' as Preset`})
                                .setTriggerProcedure(() => save().catch(console.warn)))
                            shareItem(service, submenu, `Share '${deviceName}' on the Community…`, save)
                        }
                    }
                    if (isDefined(instrumentTarget) && !(host instanceof InstrumentCompositeCellBoxAdapter)) {
                        const save = () => presets.saveAsRackPreset(instrumentTarget.uuid, [])
                        submenu.addMenuItem(MenuItem.default({label: "Save Entire Audio-Unit Chain"})
                            .setTriggerProcedure(() => save().catch(console.warn)))
                        shareItem(service, submenu, "Share Entire Audio-Unit Chain on the Community…", save)
                    }
                    const overwrites = overwriteItems(service, host, context, instrumentTarget)
                    submenu.addMenuItem(MenuItem.default({
                        label: "Overwrite Preset", hidden: overwrites.length === 0, separatorBefore: true
                    }).setRuntimeChildrenProcedure(items => items.addMenuItem(...overwrites)))
                })
        )
    }

    // the user presets the device, its chains or its audio unit can be written over
    const overwriteItems = (service: StudioService, host: DeviceHost, context: PresetContext,
                            instrumentTarget: ReturnType<typeof resolveInstrumentTarget>): ReadonlyArray<MenuItem> => {
        const presets = service.presets
        const userPresets = presets.presets().filter(entry => entry.source === "user")
        const items: Array<MenuItem> = []
        const addGroup = (entries: ReadonlyArray<PresetEntry>, suffix: string,
                          overwrite: (entry: PresetEntry) => Promise<void>): void =>
            entries.forEach((entry, index) => items.push(MenuItem.default({
                label: `${entry.name}${suffix}`, separatorBefore: index === 0 && items.length > 0
            }).setTriggerProcedure(() => overwrite(entry).catch(console.warn))))
        if (context.kind === "instrument-context" && isDefined(instrumentTarget)) {
            addGroup(userPresets.filter(entry => entry.category === "instrument" && entry.device === instrumentTarget.key), "",
                entry => presets.overwriteInstrumentPreset(entry, instrumentTarget.uuid))
        } else if (context.kind === "effect-context") {
            const deviceKey = effectKeyOf(context.device.box)
            if (isDefined(deviceKey)) {
                addGroup(userPresets.filter(entry => entry.category === context.device.type && entry.device === deviceKey), "",
                    entry => presets.overwriteEffectPreset(entry, [context.device.box as IndexedBox]))
            }
        }
        if (isDefined(instrumentTarget) && !(host instanceof InstrumentCompositeCellBoxAdapter)) {
            addGroup(userPresets.filter(entry => entry.category === "audio-unit"), " (Rack)",
                entry => presets.overwriteRackPreset(entry, instrumentTarget.uuid))
        }
        const kinds: ReadonlyArray<PresetEffectKind> = context.kind === "effect-context"
            ? [context.device.type === "audio-effect" ? "audio-effect" : "midi-effect"]
            : ["audio-effect", "midi-effect"]
        for (const kind of kinds) {
            const effects = context.kind === "effect-context"
                ? sameKindEffectsInHost(service, host, kind)
                : allEffectsInHost(service, host, kind)
            const chainEffects = context.kind === "effect-context" && effects.length === 0 ? [context.device] : effects
            if (chainEffects.length === 0) {continue}
            const category = kind === "audio-effect" ? "audio-effect-chain" : "midi-effect-chain"
            addGroup(userPresets.filter(entry => entry.category === category), kind === "audio-effect" ? " (Audio Chain)" : " (MIDI Chain)",
                entry => presets.overwriteEffectPreset(entry, chainEffects.map(adapter => adapter.box as IndexedBox)))
        }
        return items
    }
}