import {DefaultObservableValue, Errors, isDefined, Option, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {InstrumentFactories, PluginResolver, PresetDecoder} from "@opendaw/studio-adapters"
import {AudioUnitInsertion, PluginLoader, PluginPackages, PresetSource, PresetStorage, TrackHeightDefaults} from "@opendaw/studio-core"
import {PluginInstalls} from "@/ui/plugins/PluginInstalls"
import {OpenPresetAPI} from "@/opendaw-api"
import {CommunityConnection} from "@/community/CommunityConnection"
import {CommunityPresetAPI} from "@/community/CommunityPresetAPI"
import type {StudioService} from "@/service/StudioService"

export namespace PresetApplication {
    // a preset carries no plugin file, a plugin it uses that is not installed is installed from its .odplug or nothing loads
    const installMissing: PluginResolver.Load = async ({pluginId}) => {
        if (pluginId === "" || PluginPackages.isStock(pluginId)) {return Option.None}
        const approved = await RuntimeNotifier.approve({
            headline: "Plugin Not Installed",
            message: `This preset uses the plugin ${pluginId}, which is not installed. Install it from its .odplug file?`,
            approveText: "Install", cancelText: "Cancel"
        })
        if (!approved) {throw Errors.AbortError}
        await PluginInstalls.install()
        const {manifest: {schema, boxes}} = PluginPackages.byId(pluginId)
            .unwrapOrElse(() => Errors.warn(`The preset needs the plugin ${pluginId}.`))
        return Option.wrap([schema, ...(boxes ?? [])].filter(isDefined))
    }

    // a preset's plugins load before it is decoded, a preset is its 8-byte header and the box graph
    const withPlugins = async (bytes: ArrayBuffer): Promise<ArrayBuffer> => {
        await PluginResolver.resolve(bytes.slice(8), installMissing)
        await PluginLoader.ensureForGraph(bytes.slice(8))
        return bytes
    }

    // a community preset, with the connection's token while this studio is connected, else anonymously
    const loadCommunity = (uuid: UUID.String, signal?: AbortSignal): Promise<ArrayBuffer> =>
        CommunityPresetAPI.get().load(UUID.parse(uuid), CommunityConnection.current.unwrapOrNull(), signal)

    // a preset's plugins loaded, ready for PresetDecoder (the community's headless picture, DevicePreviewPage)
    export const prepareBytes = (bytes: ArrayBuffer): Promise<ArrayBuffer> => withPlugins(bytes)

    export const loadBytes = (uuid: UUID.String, source: PresetSource): Promise<ArrayBuffer> => {
        if (source === "user") {return PresetStorage.load(UUID.parse(uuid)).then(withPlugins)}
        if (source === "community") {return loadCommunity(uuid).then(withPlugins)}
        const progress = new DefaultObservableValue(0.0)
        const controller = new AbortController()
        const dialog = RuntimeNotifier.progress({
            headline: "Downloading Preset",
            progress,
            cancel: () => controller.abort()
        })
        return OpenPresetAPI.get().load(UUID.parse(uuid), value => progress.setValue(value), controller.signal)
            .then(withPlugins)
            .finally(() => dialog.terminate())
    }

    // without a progress dialog
    export const fetchBytes = (uuid: UUID.String, source: PresetSource): Promise<ArrayBuffer> =>
        (source === "user" ? PresetStorage.load(UUID.parse(uuid))
            : source === "community" ? loadCommunity(uuid)
                : OpenPresetAPI.get().load(UUID.parse(uuid))).then(withPlugins)

    export const createNewAudioUnitFromRack = async (service: StudioService,
                                                     uuid: UUID.String,
                                                     source: PresetSource,
                                                     insertion: AudioUnitInsertion = service.project.api.insertionAfterEditing()): Promise<void> => {
        const bytes = await loadBytes(uuid, source)
        const {project} = service
        project.editing.modify(() => {
            const imported = project.api.importAudioUnitsAt(bytes, insertion)
            const first = imported.at(0)
            if (isDefined(first)) {
                project.userEditingManager.audioUnit.edit(first.editing)
            }
        })
        project.loadScriptDevices()
    }

    export const createNewAudioUnitFromInstrument = async (service: StudioService,
                                                           uuid: UUID.String,
                                                           deviceKey: InstrumentFactories.Keys,
                                                           source: PresetSource,
                                                           insertion: AudioUnitInsertion = service.project.api.insertionAfterEditing()): Promise<void> => {
        const bytes = await loadBytes(uuid, source)
        const {project} = service
        const factory = InstrumentFactories.Named[deviceKey]
        project.editing.modify(() => {
            const product = project.api.createInstrumentAt(factory, insertion)
            const attempt = PresetDecoder.replaceAudioUnit(
                bytes, product.audioUnitBox,
                {keepMIDIEffects: true, keepAudioEffects: true})
            TrackHeightDefaults.applyUnit(project.userEditingManager.viewStates, product.audioUnitBox)
            if (attempt.isFailure()) {
                RuntimeNotifier.notify({message: "Cannot apply preset.", icon: "Warning"})
            }
        })
        project.loadScriptDevices()
    }
}
