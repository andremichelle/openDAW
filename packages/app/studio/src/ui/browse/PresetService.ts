import {
    DefaultObservableValue,
    Errors,
    isAbsent,
    isDefined,
    Lifecycle,
    Nullable,
    ObservableValue,
    Option,
    panic,
    RuntimeNotifier,
    Strings,
    UUID
} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {CommunityConnection} from "@/community/CommunityConnection"
import {CommunityPresetAPI} from "@/community/CommunityPresetAPI"
import {CommunityPresetShare} from "@/community/CommunityPresetShare"
import {Files} from "@opendaw/lib-dom"
import {Box, DeviceSchemaBox, IndexedBox} from "@opendaw/lib-box"
import {DeviceBoxAdapter, DeviceBoxUtils, DeviceHost, Devices, EffectDeviceBoxAdapter, InstrumentCompositeCellBoxAdapter, InstrumentFactories, PluginBoxNames, PluginDeviceKey, PluginPresets, PresetDecoder, PresetEncoder, PresetHeader, TransferUtils} from "@opendaw/studio-adapters"
import {
    AudioEffectChainPresetMeta,
    AudioEffectPresetMeta,
    EffectFactories,
    FilePickerAcceptTypes,
    InstrumentPresetKey,
    InstrumentPresetMeta,
    MidiEffectChainPresetMeta,
    MidiEffectPresetMeta,
    PluginFactories,
    PluginPresetFiles,
    PluginUpdates,
    PresetBundle,
    PresetCategory,
    PresetEntry,
    PresetInspector,
    PresetMeta,
    PresetStorage,
    Project,
    RackPresetMeta
} from "@opendaw/studio-core"
import {OpenPresetAPI} from "@/opendaw-api"
import {AudioUnitBox} from "@opendaw/studio-boxes"
import {DefaultInstrumentFactory} from "@/ui/defaults/DefaultInstrumentFactory"
import {PresetDialogs} from "@/ui/browse/PresetDialogs"
import {PresetApplication} from "@/ui/browse/PresetApplication"
import {PresetOrigins} from "@/ui/browse/PresetOrigins"
import {PluginPresetChoice} from "@/ui/plugins/PluginPresetChoice"
import {PluginActions} from "@/ui/plugins/PluginActions"
import type {StudioService} from "@/service/StudioService"

export type PresetCategoryKey = "instrument" | "audio-effect" | "midi-effect"
export type PresetEffectKind = "audio-effect" | "midi-effect"

// Returns the device key a preset entry resolves to in the per-device pager
// (e.g. "Vaporisateur", "Delay"). Chain presets carry no device key.
export const deviceKeyOf = (entry: PresetMeta): string => {
    switch (entry.category) {
        case "instrument":
        case "audio-effect":
        case "midi-effect":
            return entry.device
        case "audio-unit":
            return entry.instrument
        case "audio-effect-chain":
        case "midi-effect-chain":
            return ""
    }
}

// Per-device pager cursor key. Keyed by audio-unit UUID + device-slot rather
// than the device-box UUID so the cursor survives in-place replacement
// (replaceAudioUnit / delete + insertEffectChain assign new box UUIDs but
// keep the same slot).
const cursorKeyFor = (adapter: DeviceBoxAdapter): string => {
    // layers of one unit must not share a cursor
    const host = adapter.deviceHost()
    const owner = host instanceof InstrumentCompositeCellBoxAdapter ? host.box : host.audioUnitBoxAdapter().box
    const auKey = UUID.toString(owner.address.uuid)
    if (Devices.isEffect(adapter)) {
        return `${auKey}:${adapter.type}:${adapter.indexField.getValue()}`
    }
    return `${auKey}:${adapter.type}`
}

// Pager identity for an entry. UUID alone isn't unique — a user-saved preset
// can share its UUID with the stock one it was downloaded from. Disambiguating
// by source ensures findIndex lands on the actual entry we just applied.
type PresetIdentity = string
const identityOf = (entry: PresetEntry): PresetIdentity => `${entry.source}:${entry.uuid}`

// the order of the sources in a device's preset pager
const SourceOrder: Record<PresetEntry["source"], number> = {user: 0, stock: 1, community: 2}

export class PresetService {
    readonly #cloudIndex = new DefaultObservableValue<ReadonlyArray<PresetMeta>>([])
    // the presets members shared on the openDAW Community, while this studio is connected to it
    readonly #communityIndex = new DefaultObservableValue<ReadonlyArray<PresetMeta>>([])
    readonly #cloudReady: Promise<void>
    readonly #cursors = new Map<string, PresetIdentity>()

    constructor(readonly service: StudioService) {
        PresetStorage.readIndex().catch(reason => console.warn("PresetStorage.readIndex failed", reason))
        this.#cloudReady = OpenPresetAPI.get().list().then(
            value => {this.#cloudIndex.setValue(value)},
            reason => {console.warn("OpenPresetAPI.list failed", reason)})
        CommunityConnection.current.catchupAndSubscribe(() => this.refreshCommunity())
    }

    // asks the community again (the list is a minute old at most): connected with the token, else anonymously (founder,
    // 2026-12-17: every studio shows what members shared)
    refreshCommunity(): void {
        const connection = CommunityConnection.current.unwrapOrNull()
        CommunityPresetAPI.get().list(connection).then(presets => {
            if (CommunityConnection.current.unwrapOrNull()?.token === connection?.token) {this.#communityIndex.setValue(presets)}
        })
    }

    // Live observable of the community's presets.
    get communityIndex(): ObservableValue<ReadonlyArray<PresetMeta>> {return this.#communityIndex}

    get project(): Project {return this.service.project}

    // Live observable of cloud presets (populated once OpenPresetAPI.list resolves).
    get cloudIndex(): ObservableValue<ReadonlyArray<PresetMeta>> {return this.#cloudIndex}

    // Live observable of user presets (delegates to PresetStorage's singleton).
    get userIndex(): ObservableValue<ReadonlyArray<PresetMeta>> {return PresetStorage.observable()}

    // Resolves once the cloud index has been fetched (or rejected).
    get cloudReady(): Promise<void> {return this.#cloudReady}

    // Merged user + cloud snapshot tagged with source.
    presets(): ReadonlyArray<PresetEntry> {
        const user = this.userIndex.getValue().map(meta => ({...meta, source: "user"} as PresetEntry))
        const cloud = this.#cloudIndex.getValue().map(meta => ({...meta, source: "stock"} as PresetEntry))
        const community = this.#communityIndex.getValue().map(meta => ({...meta, source: "community"} as PresetEntry))
        return [...user, ...cloud, ...community]
    }

    // Presets matching a single device (category + device key), ordered for a stable pager.
    // The per-device pager is strictly same-category: an instrument adapter
    // walks instrument presets only, an effect adapter its own effect presets.
    // Rack (audio-unit) presets and chain presets are out of scope here —
    // applying one would replace the entire audio unit / chain, not just the
    // currently-paged device.
    presetsFor(category: PresetCategory, deviceKey: string): ReadonlyArray<PresetEntry> {
        return this.presets()
            .filter(entry => entry.category === category && deviceKeyOf(entry) === deviceKey)
            .toSorted((a, b) => {
                if (a.source !== b.source) {return SourceOrder[a.source] - SourceOrder[b.source]}
                return a.name.localeCompare(b.name)
            })
    }

    hasPresetsFor(category: PresetCategory, deviceKey: string): boolean {
        return this.presets().some(entry => entry.category === category && deviceKeyOf(entry) === deviceKey)
    }

    // Boolean signal for "does this device currently have any matching presets?".
    // Recomputes when either the user or cloud index changes; subscriptions are
    // bound to the supplied lifecycle.
    observePresetAvailability(category: PresetCategory,
                              deviceKey: string,
                              lifecycle: Lifecycle): ObservableValue<boolean> {
        const signal = new DefaultObservableValue(this.hasPresetsFor(category, deviceKey))
        const update = () => signal.setValue(this.hasPresetsFor(category, deviceKey))
        lifecycle.ownAll(
            this.userIndex.subscribe(update),
            this.#cloudIndex.subscribe(update),
            this.#communityIndex.subscribe(update)
        )
        return signal
    }

    // Pager helpers. Wrap around at the ends so repeated clicks cycle the list.
    nextPresetFor(category: PresetCategory,
                  deviceKey: string,
                  current: Option<PresetIdentity>): Option<PresetEntry> {
        return this.#stepPreset(category, deviceKey, current, +1)
    }

    prevPresetFor(category: PresetCategory,
                  deviceKey: string,
                  current: Option<PresetIdentity>): Option<PresetEntry> {
        return this.#stepPreset(category, deviceKey, current, -1)
    }

    // Per-device pager cursor. Keyed by slot, not box UUID, so it survives
    // in-place replacement. Value is `${source}:${uuid}` so a user preset and
    // a stock preset that happen to share a UUID are tracked separately.
    cursorFor(adapter: DeviceBoxAdapter): Option<PresetIdentity> {
        const value = this.#cursors.get(cursorKeyFor(adapter))
        return isDefined(value) ? Option.wrap(value) : Option.None
    }

    setCursor(adapter: DeviceBoxAdapter, entry: PresetEntry): void {
        this.#cursors.set(cursorKeyFor(adapter), identityOf(entry))
    }

    // a preset is about to be loaded into the device, which keeps its box: an undo leads back to what it is now
    beforePreset({box}: DeviceBoxAdapter): void {
        PresetOrigins.begin(box)
        if (box instanceof DeviceSchemaBox) {PluginPresetChoice.begin(box)}
    }

    // the device has a preset that is in no list here (one a plugin brings along)
    clearCursor(adapter: DeviceBoxAdapter): void {
        this.#cursors.delete(cursorKeyFor(adapter))
        PresetOrigins.clear(adapter.box)
    }

    // the save dialog's fields before Share on the Community…: those of the user's preset the device came from, where it is one of
    // this kind and device. An empty dialog for a new preset
    #suggestionFor(box: Box, category: PresetCategory, deviceKey: string): Partial<PresetDialogs.SaveInput> {
        if (this.#onSaved === null) {return {}}
        const origin = PresetOrigins.find(box, this.userIndex.getValue(),
            preset => preset.category === category && deviceKeyOf(preset) === deviceKey)
        return isDefined(origin)
            ? {suggestedName: origin.name, suggestedDescription: origin.description, suggestedTags: origin.tags} : {}
    }

    // the device is the user preset it was just saved as, the step buttons of its header go on from there
    #chooseSaved(box: Box, meta: PresetMeta): void {
        PresetOrigins.save(box, meta)
        if (box instanceof DeviceSchemaBox && PluginDeviceKey.ofBox(box).nonEmpty()) {
            PluginPresetChoice.choose(box, {...meta, source: "user"} as PresetEntry)
        }
    }

    // Apply a preset to a specific device — replaces in place and updates the
    // cursor so subsequent next/prev clicks step from the newly-applied entry.
    // For "instrument" entries, keeps existing effects + timeline; for
    // "audio-unit" rack entries, replaces the whole audio unit. For effect
    // entries, deletes the target effect and inserts the preset at the same
    // index. Other categories are no-ops here (they never reach the pager).
    async applyPresetTo(adapter: DeviceBoxAdapter, entry: PresetEntry): Promise<void> {
        const loaded = await Promises.tryCatch(PresetApplication.loadBytes(entry.uuid, entry.source))
        if (loaded.status === "rejected") {
            // User cancelled the download — silent, no error popup.
            if (Errors.isAbort(loaded.error)) {return}
            console.warn(loaded.error)
            RuntimeNotifier.notify({message: "Cannot load preset.", icon: "Warning"})
            return
        }
        const bytes = loaded.value
        const host = adapter.deviceHost()
        const audioUnitBox = host.audioUnitBoxAdapter().box
        const cursorKey = cursorKeyFor(adapter)
        if (host instanceof InstrumentCompositeCellBoxAdapter && entry.category === "audio-unit") {
            RuntimeNotifier.notify({message: "A rack preset cannot be loaded into a layer.", icon: "Warning"})
            return
        }
        if (await this.#applyInPlace(adapter, entry, bytes)) {
            PresetOrigins.load(adapter.box, entry)
            if (adapter.box instanceof DeviceSchemaBox) {PluginPresetChoice.choose(adapter.box, entry)}
            this.#cursors.set(cursorKey, identityOf(entry))
            return
        }
        if (host instanceof InstrumentCompositeCellBoxAdapter && entry.category === "instrument") {
            PresetOrigins.placing(this.project.boxGraph, entry, () => this.project.editing.modify(() => {
                const attempt = PresetDecoder.replaceLayerInstrument(bytes, host.box)
                if (attempt.isFailure()) {
                    RuntimeNotifier.notify({message: "Cannot apply preset.", icon: "Warning"})
                }
            }))
            this.project.loadScriptDevices()
            this.#cursors.set(cursorKey, identityOf(entry))
            return
        }
        if (entry.category === "instrument") {
            PresetOrigins.placing(this.project.boxGraph, entry, () => this.project.editing.modify(() => {
                const attempt = PresetDecoder.replaceAudioUnit(bytes, audioUnitBox, {
                    keepMIDIEffects: true,
                    keepAudioEffects: true,
                    keepTimeline: true
                })
                if (attempt.isFailure()) {
                    RuntimeNotifier.notify({message: "Cannot apply preset.", icon: "Warning"})
                }
            }))
            this.project.loadScriptDevices()
        } else if (entry.category === "audio-unit") {
            PresetOrigins.placing(this.project.boxGraph, entry, () => this.project.editing.modify(() => {
                const attempt = PresetDecoder.replaceAudioUnit(bytes, audioUnitBox)
                if (attempt.isFailure()) {
                    RuntimeNotifier.notify({message: "Cannot apply preset.", icon: "Warning"})
                }
            }))
            this.project.loadScriptDevices()
        } else if (entry.category === "audio-effect" || entry.category === "midi-effect") {
            if (!Devices.isEffect(adapter)) {return}
            const effect = adapter as EffectDeviceBoxAdapter
            const insertIndex = effect.indexField.getValue()
            const accepts = entry.category === "midi-effect" ? "midi" : "audio"
            const chainKind = entry.category === "midi-effect"
                ? PresetHeader.ChainKind.Midi
                : PresetHeader.ChainKind.Audio
            // The effect's OWN host chain, which is the composite branch cell for a nested effect — NOT the audio
            // unit. Targeting the unit would re-home the replacement onto the parent chain and rip it out (#report).
            const targetField = DeviceHost.chainFieldOf(effect.deviceHost(), accepts)
            if (targetField.isEmpty()) {
                RuntimeNotifier.notify({message: "Cannot apply preset.", icon: "Warning"})
                return
            }
            PresetOrigins.placing(this.project.boxGraph, entry, () => this.project.editing.modify(() => {
                // Insert first, delete the replaced effect only on success. insertEffectChain validates before
                // mutating, so a corrupt preset returns a failure without touching the graph; deleting first would
                // commit the delete (modify only rolls back on a throw) and leave a detached effect behind (#1015).
                const attempt = PresetDecoder.insertEffectChain(bytes, targetField.unwrap(`${accepts} chain`), insertIndex, chainKind)
                if (attempt.isFailure()) {
                    RuntimeNotifier.notify({message: "Cannot apply preset.", icon: "Warning"})
                    return
                }
                Devices.deleteEffectDevices([effect])
            }))
            this.project.loadScriptDevices()
        } else {
            return
        }
        this.#cursors.set(cursorKey, identityOf(entry))
    }

    // A plugin whose sound lies in its values and its own boxes keeps its device, as with the presets it brings along: its window
    // stays open and its automation stays. Not when the device or the preset has more (samples, modulators)
    async #applyInPlace(adapter: DeviceBoxAdapter, {category}: PresetEntry, bytes: ArrayBuffer): Promise<boolean> {
        const {box} = adapter
        if (category !== "instrument" && category !== "audio-effect" && category !== "midi-effect") {return false}
        if (!(box instanceof DeviceSchemaBox) || PluginDeviceKey.ofBox(box).isEmpty()) {return false}
        const source = PresetDecoder.readDevice(bytes, category).unwrapOrUndefined()
        if (PluginBoxNames.isUnversioned(box.name) && source?.name !== box.name) {return false}
        if (!(source instanceof DeviceSchemaBox) || PluginBoxNames.plainOf(source.name) !== PluginBoxNames.plainOf(box.name)) {return false}
        if ([source, box].some(device => !PluginPresets.isSelfContained(device, TransferUtils.deviceDependencies(device)))) {return false}
        const converted = await Promises.tryCatch(PluginUpdates.convert(source, box.name))
        if (!box.isAttached()) {return true}
        if (converted.status === "rejected") {
            console.warn(converted.error)
            RuntimeNotifier.notify({message: "The preset was made with another version of the plugin, the device is replaced by it.", icon: "Info"})
            return false
        }
        this.beforePreset(adapter)
        this.project.editing.modify(() => PluginPresets.copy(converted.value, box, PluginPresetFiles.of(box.name).unwrapOrUndefined()))
        return true
    }

    #stepPreset(category: PresetCategory,
                deviceKey: string,
                current: Option<PresetIdentity>,
                delta: -1 | 1): Option<PresetEntry> {
        const list = this.presetsFor(category, deviceKey)
        if (list.length === 0) {return Option.None}
        const currentIndex = current.match({
            none: () => -1,
            some: identity => list.findIndex(entry => identityOf(entry) === identity)
        })
        // No cursor (or stale): both directions land on the first entry, so the
        // user ends up in a known position. From there the next press wraps —
        // prev → last, next → second — symmetric and predictable.
        if (currentIndex < 0) {return Option.wrap(list[0])}
        const next = (currentIndex + delta + list.length) % list.length
        return Option.wrap(list[next])
    }

    createInstrument(key: InstrumentFactories.Keys): void {
        const factory = InstrumentFactories.Named[key]
        this.project.editing.modify(() => DefaultInstrumentFactory.create(this.service, factory))
    }

    createEffect(kind: PresetEffectKind, key: string): void {
        const factory = EffectFactories.MergedNamed[key as keyof typeof EffectFactories.MergedNamed]
        const audioUnitOption = this.project.userEditingManager.audioUnit.get()
        if (audioUnitOption.isEmpty()) {
            RuntimeNotifier.notify({
                message: "Create an instrument or select an audio-bus first.",
                icon: "Info"
            })
            return
        }
        audioUnitOption.ifSome(vertex => {
            const deviceHost = this.project.boxAdapters.adapterFor(vertex.box, Devices.isHost)
            const accepts = kind === "audio-effect" ? "audio" : kind === "midi-effect" ? "midi" : panic(`Unknown ${kind}`)
            if (!DeviceHost.takesEffect(deviceHost, accepts)) {
                RuntimeNotifier.notify({
                    message: accepts === "midi"
                        ? "The selected target does not accept midi effects."
                        : "The selected target does not accept audio effects.",
                    icon: "Info"
                })
                return
            }
            const field = DeviceHost.chainFieldOf(deviceHost, accepts).unwrap(`${accepts} chain`)
            PluginActions.after([factory.boxName], () =>
                this.project.editing.modify(() => factory.create(this.project, field, field.pointerHub.incoming().length)))
        })
    }

    createDevice(category: PresetCategoryKey, deviceKey: string): void {
        if (category === "instrument") {
            this.createInstrument(deviceKey as InstrumentFactories.Keys)
        } else {
            this.createEffect(category, deviceKey)
        }
    }

    #effectLabelFromBox(box: IndexedBox): string {
        const adapter = this.project.boxAdapters.adapterFor(box, Devices.isAny)
        const value = adapter.labelField.getValue()
        return value.length > 0 ? value : EffectFactories.keyOfBox(box) ?? PluginDeviceKey.ofBox(box).mapOr(PluginDeviceKey.nameOf, box.name)
    }

    async saveAsSingleEffectPreset(category: PresetEffectKind,
                                   deviceKey: string,
                                   effect: IndexedBox): Promise<void> {
        const dialog = await Promises.tryCatch(PresetDialogs.showSavePresetDialog({
            headline: `Save ${PluginDeviceKey.nameOf(deviceKey)} Preset`,
            suggestedName: this.#effectLabelFromBox(effect),
            suggestedDescription: "",
            showTimelineToggle: false,
            ...this.#suggestionFor(effect, category, deviceKey)
        }))
        if (dialog.status === "rejected") {
            if (Errors.isAbort(dialog.error)) {return}
            throw dialog.error
        }
        const kind = category === "audio-effect" ? PresetHeader.ChainKind.Audio : PresetHeader.ChainKind.Midi
        const bytes = PresetEncoder.encodeEffects([effect], kind)
        const now = Date.now()
        const meta = category === "audio-effect"
            ? {
                category: "audio-effect",
                uuid: UUID.toString(UUID.generate()),
                name: dialog.value.name,
                device: deviceKey as AudioEffectPresetMeta["device"],
                description: dialog.value.description,
                tags: dialog.value.tags,
                created: now,
                modified: now
            } satisfies AudioEffectPresetMeta
            : {
                category: "midi-effect",
                uuid: UUID.toString(UUID.generate()),
                name: dialog.value.name,
                device: deviceKey as MidiEffectPresetMeta["device"],
                description: dialog.value.description,
                tags: dialog.value.tags,
                created: now,
                modified: now
            } satisfies MidiEffectPresetMeta
        await this.#saveNew(meta, bytes)
        this.#chooseSaved(effect, meta)
    }

    async saveAsChainPreset(kind: PresetHeader.ChainKind, effects: ReadonlyArray<IndexedBox>): Promise<void> {
        const isAudio = kind === PresetHeader.ChainKind.Audio
        const defaultName = effects.length === 1
            ? this.#effectLabelFromBox(effects[0])
            : `${this.#effectLabelFromBox(effects[0])} chain`
        const dialog = await Promises.tryCatch(PresetDialogs.showSavePresetDialog({
            headline: isAudio ? "Save Audio Effect Chain" : "Save MIDI Effect Chain",
            suggestedName: defaultName,
            suggestedDescription: "",
            showTimelineToggle: false
        }))
        if (dialog.status === "rejected") {
            if (Errors.isAbort(dialog.error)) {return}
            throw dialog.error
        }
        const bytes = PresetEncoder.encodeEffects(effects, kind)
        const now = Date.now()
        const meta = isAudio
            ? {
                category: "audio-effect-chain",
                uuid: UUID.toString(UUID.generate()),
                name: dialog.value.name,
                description: dialog.value.description,
                tags: dialog.value.tags,
                created: now,
                modified: now
            } satisfies AudioEffectChainPresetMeta
            : {
                category: "midi-effect-chain",
                uuid: UUID.toString(UUID.generate()),
                name: dialog.value.name,
                description: dialog.value.description,
                tags: dialog.value.tags,
                created: now,
                modified: now
            } satisfies MidiEffectChainPresetMeta
        await this.#saveNew(meta, bytes)
    }

    async saveAsInstrumentPreset(deviceKey: InstrumentPresetKey,
                                 sourceUuid: UUID.String,
                                 options?: {excludeEffects?: boolean}): Promise<void> {
        const layerInstrument = this.#layerInstrumentForUuid(sourceUuid)
        if (layerInstrument.nonEmpty()) {return this.#saveLayerInstrumentPreset(deviceKey, layerInstrument.unwrap())}
        const audioUnitBox = this.#audioUnitBoxForInstrumentUuid(sourceUuid)
        if (isAbsent(audioUnitBox)) {return}
        const inputBox = audioUnitBox.input.pointerHub.incoming().at(0)?.box
        if (isAbsent(inputBox)) {return}
        const adapter = this.project.boxAdapters.adapterFor(inputBox, Devices.isAny)
        const labeled = adapter.labelField.getValue()
        const suggestedName = labeled.length > 0 ? labeled : PluginDeviceKey.nameOf(deviceKey)
        const dialog = await Promises.tryCatch(PresetDialogs.showSavePresetDialog({
            headline: `Save ${PluginDeviceKey.nameOf(deviceKey)} Preset`,
            suggestedName,
            suggestedDescription: "",
            ...this.#suggestionFor(inputBox, "instrument", deviceKey)
        }))
        if (dialog.status === "rejected") {
            if (Errors.isAbort(dialog.error)) {return}
            throw dialog.error
        }
        const now = Date.now()
        const meta: InstrumentPresetMeta = {
            category: "instrument",
            uuid: UUID.toString(UUID.generate()),
            name: dialog.value.name,
            device: deviceKey,
            description: dialog.value.description,
            tags: dialog.value.tags,
            created: now,
            modified: now,
            hasTimeline: dialog.value.includeTimeline
        }
        const encodeOptions: Parameters<typeof PresetEncoder.encode>[1] =
            options?.excludeEffects === true
                ? {
                    includeTimeline: dialog.value.includeTimeline,
                    excludeEffect: (box: Box) => DeviceBoxUtils.isChainEffectOf(box, audioUnitBox)
                }
                : {includeTimeline: dialog.value.includeTimeline}
        await this.#saveNew(meta, PresetEncoder.encode(audioUnitBox, encodeOptions))
        this.#chooseSaved(inputBox, meta)
    }

    async saveAsRackPreset(instrumentUuid: UUID.String,
                           effectUuids: ReadonlyArray<UUID.String>): Promise<void> {
        const audioUnitBox = this.#audioUnitBoxForInstrumentUuid(instrumentUuid)
        if (isAbsent(audioUnitBox)) {return}
        const inputBox = audioUnitBox.input.pointerHub.incoming().at(0)?.box
        if (isAbsent(inputBox)) {return}
        const instrument = PluginFactories.instrumentKeyOf(inputBox).unwrapOrUndefined()
        if (!isDefined(instrument)) {return}
        const adapter = this.project.boxAdapters.adapterFor(inputBox, Devices.isAny)
        const labeled = adapter.labelField.getValue()
        const suggestedName = labeled.length > 0 ? labeled : PluginDeviceKey.nameOf(instrument)
        const dialog = await Promises.tryCatch(PresetDialogs.showSavePresetDialog({
            headline: "Save as Rack",
            suggestedName,
            suggestedDescription: "",
            ...this.#suggestionFor(inputBox, "audio-unit", instrument)
        }))
        if (dialog.status === "rejected") {
            if (Errors.isAbort(dialog.error)) {return}
            throw dialog.error
        }
        const now = Date.now()
        const includeTimeline = dialog.value.includeTimeline
        const meta: RackPresetMeta = {
            category: "audio-unit",
            uuid: UUID.toString(UUID.generate()),
            name: dialog.value.name,
            instrument,
            description: dialog.value.description,
            tags: dialog.value.tags,
            created: now,
            modified: now,
            hasTimeline: includeTimeline
        }
        const keep = new Set(effectUuids)
        const bytes = effectUuids.length === 0
            ? PresetEncoder.encode(audioUnitBox, {includeTimeline})
            : PresetEncoder.encode(audioUnitBox, {
                includeTimeline,
                excludeEffect: (box: Box) =>
                    DeviceBoxUtils.isChainEffectOf(box, audioUnitBox) && !keep.has(UUID.toString(box.address.uuid))
            })
        await this.#saveNew(meta, bytes)
        PresetOrigins.save(inputBox, meta)
    }

    async overwriteEffectPreset(entry: PresetEntry, effects: ReadonlyArray<IndexedBox>): Promise<void> {
        if (entry.source !== "user" || effects.length === 0) {return}
        const {source: _source, ...meta} = entry
        const isAudio = entry.category === "audio-effect" || entry.category === "audio-effect-chain"
        if (!isAudio && entry.category !== "midi-effect" && entry.category !== "midi-effect-chain") {return}
        const approved = await RuntimeNotifier.approve({
            headline: "Overwrite Preset?",
            message: `Overwrite '${entry.name}' with ${effects.length === 1 ? "this effect" : `${effects.length} effects`}?`,
            approveText: "Overwrite",
            cancelText: "Cancel"
        })
        if (!approved) {return}
        const kind = isAudio ? PresetHeader.ChainKind.Audio : PresetHeader.ChainKind.Midi
        await PresetStorage.save({...meta, modified: Date.now()}, PresetEncoder.encodeEffects(effects, kind))
        if (entry.category === "audio-effect" || entry.category === "midi-effect") {this.#chooseSaved(effects[0], meta)}
    }

    async overwriteInstrumentPreset(entry: PresetEntry, instrumentUuid: UUID.String): Promise<void> {
        if (entry.source !== "user" || entry.category !== "instrument") {return}
        const {source: _source, ...meta} = entry
        const layerInstrument = this.#layerInstrumentForUuid(instrumentUuid)
        if (layerInstrument.nonEmpty()) {
            const approved = await RuntimeNotifier.approve({
                headline: "Overwrite Preset?",
                message: `Overwrite '${entry.name}' with this instrument?`,
                approveText: "Overwrite",
                cancelText: "Cancel"
            })
            if (!approved) {return}
            await PresetStorage.save({...meta, hasTimeline: false, modified: Date.now()},
                PresetEncoder.encodeLayerInstrument(layerInstrument.unwrap().box))
            this.#chooseSaved(layerInstrument.unwrap().box, meta)
            return
        }
        const audioUnitBox = this.#audioUnitBoxForInstrumentUuid(instrumentUuid)
        if (isAbsent(audioUnitBox)) {return}
        const includeTimeline = await this.#confirmOverwrite(entry, "this instrument")
        if (includeTimeline.isEmpty()) {return}
        const timeline = includeTimeline.unwrap()
        await PresetStorage.save({...meta, hasTimeline: timeline, modified: Date.now()},
            PresetEncoder.encode(audioUnitBox, {
                includeTimeline: timeline,
                excludeEffect: (box: Box) => DeviceBoxUtils.isChainEffectOf(box, audioUnitBox)
            }))
        const instrument = audioUnitBox.input.pointerHub.incoming().at(0)?.box
        if (isDefined(instrument)) {this.#chooseSaved(instrument, meta)}
    }

    async overwriteRackPreset(entry: PresetEntry, instrumentUuid: UUID.String): Promise<void> {
        if (entry.source !== "user" || entry.category !== "audio-unit") {return}
        const {source: _source, ...meta} = entry
        const audioUnitBox = this.#audioUnitBoxForInstrumentUuid(instrumentUuid)
        if (isAbsent(audioUnitBox)) {return}
        const inputBox = audioUnitBox.input.pointerHub.incoming().at(0)?.box
        const instrument = isDefined(inputBox) ? PluginFactories.instrumentKeyOf(inputBox).unwrapOrUndefined() : undefined
        if (!isDefined(instrument)) {return}
        const includeTimeline = await this.#confirmOverwrite(entry, "the entire audio unit")
        if (includeTimeline.isEmpty()) {return}
        const timeline = includeTimeline.unwrap()
        await PresetStorage.save({...meta, instrument, hasTimeline: timeline, modified: Date.now()},
            PresetEncoder.encode(audioUnitBox, {includeTimeline: timeline}))
        if (isDefined(inputBox)) {PresetOrigins.save(inputBox, meta)}
    }

    async #confirmOverwrite(entry: PresetEntry, what: string): Promise<Option<boolean>> {
        const confirm = await Promises.tryCatch(PresetDialogs.showReplacePresetDialog({
            headline: "Overwrite Preset?",
            message: `Overwrite '${entry.name}' with ${what}?`,
            initialIncludeTimeline: entry.hasTimeline === true
        }))
        if (confirm.status === "rejected") {
            if (Errors.isAbort(confirm.error)) {return Option.None}
            throw confirm.error
        }
        return Option.wrap(confirm.value.includeTimeline)
    }

    async editPreset(entry: PresetEntry): Promise<void> {
        if (entry.source !== "user") {return}
        const dialog = await Promises.tryCatch(PresetDialogs.showSavePresetDialog({
            headline: "Edit Preset",
            suggestedName: entry.name,
            suggestedDescription: entry.description,
            suggestedTags: entry.tags,
            showTimelineToggle: false
        }))
        if (dialog.status === "rejected") {
            if (Errors.isAbort(dialog.error)) {return}
            throw dialog.error
        }
        await PresetStorage.updateMeta(UUID.parse(entry.uuid),
            {name: dialog.value.name, description: dialog.value.description, tags: dialog.value.tags})
    }

    async deletePreset(entry: PresetEntry): Promise<void> {
        if (entry.source !== "user") {return}
        const approved = await RuntimeNotifier.approve({
            headline: "Delete Preset",
            message: `Delete '${entry.name}'?`,
            approveText: "Delete",
            cancelText: "Cancel"
        })
        if (!approved) {return}
        await PresetStorage.remove(UUID.parse(entry.uuid))
    }

    async savePresetToDisk(entry: PresetEntry): Promise<void> {
        if (entry.source !== "user") {return}
        const loaded = await Promises.tryCatch(PresetStorage.load(UUID.parse(entry.uuid)))
        if (loaded.status === "rejected") {
            console.warn(loaded.error)
            RuntimeNotifier.notify({message: "Cannot load preset.", icon: "Warning"})
            return
        }
        const {source: _source, ...meta} = entry
        const bundle = await Promises.tryCatch(PresetBundle.encode(meta, loaded.value))
        if (bundle.status === "rejected") {return}
        const saved = await Promises.tryCatch(Files.save(bundle.value, {
            suggestedName: `${entry.name}.opb`,
            types: [FilePickerAcceptTypes.PresetBundleFileType]
        }))
        if (saved.status === "rejected" && !Errors.isAbort(saved.error)) {console.warn(saved.error)}
    }

    // a preset made by one of the save-as methods: stored, and told to Share on the Community… when it waits for one
    #onSaved: Nullable<(meta: PresetMeta, bytes: ArrayBufferLike) => void> = null

    async #saveNew(meta: PresetMeta, bytes: ArrayBufferLike): Promise<void> {
        await PresetStorage.save(meta, bytes)
        this.#onSaved?.(meta, bytes)
    }

    // Share '…' on the Community… in a device's Preset menu (founder, 2026-12-09): the usual save dialog, then the
    // new preset straight to the community, without looking for it in the Device Browser
    async saveAndShareOnCommunity(save: () => Promise<void>): Promise<void> {
        const connection = CommunityConnection.current.unwrapOrNull()
        if (connection === null) {return}
        const saved: Array<{ meta: PresetMeta, bytes: ArrayBufferLike }> = []
        this.#onSaved = (meta, bytes) => saved.push({meta, bytes})
        try {
            await save()
        } finally {
            this.#onSaved = null
        }
        const shared = saved.at(0)
        if (shared === undefined) {return}
        await CommunityPresetShare.share(shared.meta, shared.bytes as ArrayBuffer, connection)
    }

    // to the openDAW Community this studio is connected to: checked here, a draft there (plans/21-presets.md)
    async sharePresetOnCommunity(entry: PresetEntry): Promise<void> {
        if (entry.source !== "user") {return}
        const connection = CommunityConnection.current.unwrapOrNull()
        if (connection === null) {return}
        const loaded = await Promises.tryCatch(PresetStorage.load(UUID.parse(entry.uuid)))
        if (loaded.status === "rejected") {
            console.warn(loaded.error)
            RuntimeNotifier.notify({message: "Cannot load preset.", icon: "Warning"})
            return
        }
        const {source: _source, ...meta} = entry
        await CommunityPresetShare.share(meta, loaded.value, connection)
    }

    async duplicatePreset(entry: PresetEntry): Promise<void> {
        if (entry.source !== "user") {return}
        const loaded = await Promises.tryCatch(PresetStorage.load(UUID.parse(entry.uuid)))
        if (loaded.status === "rejected") {
            console.warn(loaded.error)
            RuntimeNotifier.notify({message: "Cannot load preset.", icon: "Warning"})
            return
        }
        const {source: _source, ...meta} = entry
        const now = Date.now()
        await PresetStorage.save({
            ...meta,
            uuid: UUID.toString(UUID.generate()),
            name: Strings.getUniqueName(this.#existingUserNamesFor(meta), entry.name),
            created: now,
            modified: now
        }, loaded.value)
    }

    // User preset names within the same category and device as the given meta —
    // the slice the browser groups together, used to derive a unique copy name.
    #existingUserNamesFor(meta: PresetMeta): ReadonlyArray<string> {
        const deviceKey = deviceKeyOf(meta)
        return this.userIndex.getValue()
            .filter(preset => preset.category === meta.category && deviceKeyOf(preset) === deviceKey)
            .map(preset => preset.name)
    }

    async loadBundleFromDisk(): Promise<void> {
        const opened = await Promises.tryCatch(Files.open({
            types: [FilePickerAcceptTypes.PresetBundleFileType, FilePickerAcceptTypes.PresetFileType]
        }))
        if (opened.status === "rejected") {return}
        const file = opened.value.at(0)
        if (isAbsent(file)) {return}
        const arrayBuffer = await file.arrayBuffer()
        if (PresetInspector.isPresetBinary(new Uint8Array(arrayBuffer))) {
            await this.#importPresetBinary(file.name, arrayBuffer)
            return
        }
        const decoded = await Promises.tryCatch(PresetBundle.decode(arrayBuffer))
        if (decoded.status === "rejected") {
            console.warn(decoded.error)
            RuntimeNotifier.notify({message: "Cannot load preset.", icon: "Warning"})
            return
        }
        const {meta, data} = decoded.value
        const existing = await PresetStorage.readIndex()
        if (existing.some(entry => entry.uuid === meta.uuid)) {
            const choice = await Promises.tryCatch(PresetDialogs.showPresetConflictDialog(meta.name))
            if (choice.status === "rejected") {return}
            if (choice.value === "copy") {
                await PresetStorage.save({
                    ...meta,
                    uuid: UUID.toString(UUID.generate()),
                    name: Strings.getUniqueName(this.#existingUserNamesFor(meta), meta.name)
                }, data)
                return
            }
        }
        await PresetStorage.save(meta, data)
    }

    // Legacy single-preset files (.odp) carry no metadata: category and device are recovered from the
    // graph, the name comes from the file, and the entry always gets a fresh uuid (nothing to collide).
    async #importPresetBinary(fileName: string, arrayBuffer: ArrayBuffer): Promise<void> {
        const inspected = PresetInspector.inspect(new Uint8Array(arrayBuffer))
        if (inspected.isEmpty()) {
            RuntimeNotifier.notify({message: "Cannot load preset.", icon: "Warning"})
            return
        }
        const inspection = inspected.unwrap()
        const stripped = fileName.replace(/\.odp$/i, "")
        const now = Date.now()
        const common = {
            uuid: UUID.toString(UUID.generate()),
            name: stripped.length > 0 ? stripped : inspection.name,
            description: "",
            created: now,
            modified: now,
            hasTimeline: PresetDecoder.peekHasTimeline(arrayBuffer)
        }
        const probe = PresetInspector.toMeta(inspection, common)
        await PresetStorage.save(PresetInspector.toMeta(inspection, {
            ...common,
            name: Strings.getUniqueName(this.#existingUserNamesFor(probe), common.name)
        }), arrayBuffer)
    }

    #layerInstrumentForUuid(uuid: UUID.String): Option<DeviceBoxAdapter> {
        return this.project.boxGraph.findBox(UUID.parse(uuid))
            .map(box => this.project.boxAdapters.adapterFor(box, Devices.isAny))
            .flatMap(adapter => Devices.isInstrument(adapter) && adapter.deviceHost() instanceof InstrumentCompositeCellBoxAdapter
                ? Option.wrap(adapter) : Option.None)
    }

    async #saveLayerInstrumentPreset(deviceKey: InstrumentPresetKey, adapter: DeviceBoxAdapter): Promise<void> {
        const labeled = adapter.labelField.getValue()
        const dialog = await Promises.tryCatch(PresetDialogs.showSavePresetDialog({
            headline: `Save ${PluginDeviceKey.nameOf(deviceKey)} Preset`,
            suggestedName: labeled.length > 0 ? labeled : PluginDeviceKey.nameOf(deviceKey),
            suggestedDescription: "",
            ...this.#suggestionFor(adapter.box, "instrument", deviceKey)
        }))
        if (dialog.status === "rejected") {
            if (Errors.isAbort(dialog.error)) {return}
            throw dialog.error
        }
        const now = Date.now()
        const meta: InstrumentPresetMeta = {
            category: "instrument",
            uuid: UUID.toString(UUID.generate()),
            name: dialog.value.name,
            device: deviceKey,
            description: dialog.value.description,
            tags: dialog.value.tags,
            created: now,
            modified: now,
            hasTimeline: false
        }
        await this.#saveNew(meta, PresetEncoder.encodeLayerInstrument(adapter.box))
        this.#chooseSaved(adapter.box, meta)
    }

    #audioUnitBoxForInstrumentUuid(uuid: UUID.String): Nullable<AudioUnitBox> {
        const boxOpt = this.project.boxGraph.findBox(UUID.parse(uuid))
        if (boxOpt.isEmpty()) {return null}
        const box = boxOpt.unwrap()
        const adapter = this.project.boxAdapters.adapterFor(box, Devices.isAny)
        const host = adapter.deviceHost()
        // a rack preset encodes the audio unit, from a layer that is the whole composite
        if (!host.isAudioUnit) {
            RuntimeNotifier.notify({message: "A rack preset cannot be saved from inside a layer.", icon: "Warning"})
            return null
        }
        return host.audioUnitBoxAdapter().box
    }

    async activatePreset(entry: PresetEntry): Promise<void> {
        if (entry.category === "audio-unit") {
            const result = await Promises.tryCatch(
                PresetApplication.createNewAudioUnitFromRack(this.service, entry.uuid, entry.source))
            if (result.status === "rejected") {
                if (Errors.isAbort(result.error)) {return}
                console.warn(result.error)
                RuntimeNotifier.notify({message: "Cannot load preset.", icon: "Warning"})
            }
            return
        }
        if (entry.category === "instrument") {
            const result = await Promises.tryCatch(
                PresetApplication.createNewAudioUnitFromInstrument(
                    this.service, entry.uuid, entry.device, entry.source))
            if (result.status === "rejected") {
                if (Errors.isAbort(result.error)) {return}
                console.warn(result.error)
                RuntimeNotifier.notify({message: "Cannot load preset.", icon: "Warning"})
            }
            return
        }
        if (entry.category === "audio-effect" || entry.category === "midi-effect"
            || entry.category === "audio-effect-chain" || entry.category === "midi-effect-chain") {
            const loaded = await Promises.tryCatch(PresetApplication.loadBytes(entry.uuid, entry.source))
            if (loaded.status === "rejected") {
                if (Errors.isAbort(loaded.error)) {return}
                console.warn(loaded.error)
                RuntimeNotifier.notify({message: "Cannot load preset.", icon: "Warning"})
                return
            }
            const editing = this.project.userEditingManager.audioUnit.get()
            if (editing.isEmpty()) {
                RuntimeNotifier.notify({message: "Please select an audio unit first.", icon: "Info"})
                return
            }
            const host = this.project.boxAdapters.adapterFor(editing.unwrap().box, Devices.isHost)
            const isMidi = entry.category === "midi-effect" || entry.category === "midi-effect-chain"
            const accepts = isMidi ? "midi" : "audio"
            if (!DeviceHost.takesEffect(host, accepts)) {
                RuntimeNotifier.notify({
                    message: isMidi
                        ? "The selected target does not accept MIDI."
                        : "The selected target does not accept audio effects.",
                    icon: "Info"
                })
                return
            }
            const field = DeviceHost.chainFieldOf(host, accepts).unwrap(`${accepts} chain`)
            const insertIndex = field.pointerHub.incoming().length
            const chainKind = isMidi ? PresetHeader.ChainKind.Midi : PresetHeader.ChainKind.Audio
            PresetOrigins.placing(this.project.boxGraph, entry, () => this.project.editing.modify(() => {
                const attempt = PresetDecoder.insertEffectChain(
                    loaded.value, field, insertIndex, chainKind)
                if (attempt.isFailure()) {
                    RuntimeNotifier.notify({message: "Cannot apply preset.", icon: "Warning"})
                }
            }))
            this.project.loadScriptDevices()
        }
    }
}