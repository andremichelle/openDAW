import {DefaultObservableValue, Errors, isDefined, Option, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {AudioUnitGroups, PluginResolver, PresetDecoder} from "@opendaw/studio-adapters"
import {
    AudioUnitInsertion, InstrumentPresetKey, PluginFactories, PluginLoader, PluginPackages, PluginTravel, PresetSource,
    PresetStorage, TrackHeightDefaults
} from "@opendaw/studio-core"
import {PluginInstalls} from "@/ui/plugins/PluginInstalls"
import {OpenPresetAPI} from "@/opendaw-api"
import {CommunityAPI} from "@/opendaw-api/CommunityAPI"
import {PresetOrigins} from "@/ui/browse/PresetOrigins"
import {CommunityConnection} from "@/community/CommunityConnection"
import {CommunityPresetAPI} from "@/community/CommunityPresetAPI"
import type {StudioService} from "@/service/StudioService"

export namespace PresetApplication {
    // from the openDAW Community where the plugin is shared there, else from its .odplug file
    const installPlugin = async (pluginId: string): Promise<void> => {
        const index = await Promises.tryCatch(CommunityAPI.get().odplugs())
        const entry = index.status === "resolved" ? index.value.plugins.find(({id}) => id === pluginId) : undefined
        const approved = await RuntimeNotifier.approve({
            headline: "Plugin Not Installed",
            message: isDefined(entry)
                ? `This preset uses the plugin ${entry.name} by ${entry.vendor}, which is not installed. Install it from the openDAW Community?`
                : `This preset uses the plugin ${pluginId}, which is not installed. Install it from its .odplug file?`,
            approveText: "Install", cancelText: "Cancel"
        })
        if (!approved) {throw Errors.AbortError}
        if (!isDefined(entry)) {return PluginInstalls.install()}
        await PluginInstalls.downloadAndInstall(entry)
    }

    // a preset carries no plugin file, a plugin it uses that is not installed is installed or nothing loads
    const installMissing: PluginResolver.Load = async ref => {
        const {pluginId} = ref
        if (pluginId === "" || PluginPackages.isStock(pluginId)) {return Option.None}
        const present = await PluginTravel.load(ref)
        if (present.nonEmpty()) {return present}
        if (PluginPackages.byId(pluginId).isEmpty()) {await installPlugin(pluginId)}
        const loaded = await PluginTravel.load(ref)
        return loaded.nonEmpty() ? loaded
            : Errors.warn(`The preset needs another version of the plugin ${pluginId}, which could not be loaded.`)
    }

    // a preset's plugins load before it is decoded, a preset is its 8-byte header and the box graph
    const withPlugins = async (bytes: ArrayBuffer, load: PluginResolver.Load = installMissing): Promise<ArrayBuffer> => {
        await PluginResolver.resolve(bytes.slice(8), load)
        await PluginLoader.ensureForGraph(bytes.slice(8))
        return bytes
    }

    // a community preset, with the connection's token while this studio is connected, else anonymously
    const loadCommunity = (uuid: UUID.String, signal?: AbortSignal): Promise<ArrayBuffer> =>
        CommunityPresetAPI.get().load(UUID.parse(uuid), CommunityConnection.current.unwrapOrNull(), signal)

    // a preset's plugins loaded, ready for PresetDecoder (the community's headless picture, DevicePreviewPage): nobody is there
    // to answer a dialog, a missing plugin fails
    export const prepareBytes = (bytes: ArrayBuffer): Promise<ArrayBuffer> => withPlugins(bytes, async ref => {
        if (ref.pluginId === "" || PluginPackages.isStock(ref.pluginId)) {return Option.None}
        const loaded = await PluginTravel.load(ref)
        return loaded.nonEmpty() ? loaded : Errors.warn(`The plugin ${ref.pluginId} is not installed`)
    })

    export const loadBytes = (uuid: UUID.String, source: PresetSource): Promise<ArrayBuffer> => {
        if (source === "user") {return PresetStorage.load(UUID.parse(uuid)).then(bytes => withPlugins(bytes))}
        if (source === "community") {return loadCommunity(uuid).then(bytes => withPlugins(bytes))}
        const progress = new DefaultObservableValue(0.0)
        const controller = new AbortController()
        const dialog = RuntimeNotifier.progress({
            headline: "Downloading Preset",
            progress,
            cancel: () => controller.abort()
        })
        return OpenPresetAPI.get().load(UUID.parse(uuid), value => progress.setValue(value), controller.signal)
            .then(bytes => withPlugins(bytes))
            .finally(() => dialog.terminate())
    }

    // without a progress dialog
    export const fetchBytes = (uuid: UUID.String, source: PresetSource): Promise<ArrayBuffer> =>
        (source === "user" ? PresetStorage.load(UUID.parse(uuid))
            : source === "community" ? loadCommunity(uuid)
                : OpenPresetAPI.get().load(UUID.parse(uuid))).then(bytes => withPlugins(bytes))

    export const createNewAudioUnitFromRack = async (service: StudioService,
                                                     uuid: UUID.String,
                                                     source: PresetSource,
                                                     insertion: AudioUnitInsertion = service.project.api.insertionAfterEditing()): Promise<void> => {
        const bytes = await loadBytes(uuid, source)
        const {project} = service
        PresetOrigins.placing(project.boxGraph, {uuid, source}, () => project.editing.modify(() => {
            const imported = project.api.importAudioUnitsAt(bytes, insertion)
            const first = AudioUnitGroups.roots(imported).at(0)
            if (isDefined(first)) {
                project.userEditingManager.audioUnit.edit(first.editing)
            }
        }))
        project.loadScriptDevices()
    }

    export const createNewAudioUnitFromInstrument = async (service: StudioService,
                                                           uuid: UUID.String,
                                                           deviceKey: InstrumentPresetKey,
                                                           source: PresetSource,
                                                           insertion: AudioUnitInsertion = service.project.api.insertionAfterEditing()): Promise<void> => {
        const bytes = await loadBytes(uuid, source)
        const {project} = service
        const factory = PluginFactories.instrumentByKey(deviceKey).unwrap(`${deviceKey} is not installed`)
        PresetOrigins.placing(project.boxGraph, {uuid, source}, () => project.editing.modify(() => {
            const product = project.api.createInstrumentAt(factory, insertion)
            const attempt = PresetDecoder.replaceAudioUnit(
                bytes, product.audioUnitBox,
                {keepMIDIEffects: true, keepAudioEffects: true})
            TrackHeightDefaults.applyUnit(project.userEditingManager.viewStates, product.audioUnitBox)
            if (attempt.isFailure()) {
                RuntimeNotifier.notify({message: "Cannot apply preset.", icon: "Warning"})
            }
        }))
        project.loadScriptDevices()
    }
}
