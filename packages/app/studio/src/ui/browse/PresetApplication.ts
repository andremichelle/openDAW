import {DefaultObservableValue, isDefined, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {InstrumentFactories, PluginResolver, PresetDecoder} from "@opendaw/studio-adapters"
import {AudioUnitInsertion, PluginLoader, PresetSource, PresetStorage} from "@opendaw/studio-core"
import {OpenPresetAPI} from "@/opendaw-api"
import type {StudioService} from "@/service/StudioService"

export namespace PresetApplication {
    // a preset's plugins load before it is decoded, a preset is its 8-byte header and the box graph
    const withPlugins = async (bytes: ArrayBuffer): Promise<ArrayBuffer> => {
        await PluginResolver.resolve(bytes.slice(8))
        await PluginLoader.ensureForGraph(bytes.slice(8))
        return bytes
    }

    export const loadBytes = (uuid: UUID.String, source: PresetSource): Promise<ArrayBuffer> => {
        if (source === "user") {return PresetStorage.load(UUID.parse(uuid)).then(withPlugins)}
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
        (source === "user"
            ? PresetStorage.load(UUID.parse(uuid))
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
            if (attempt.isFailure()) {
                RuntimeNotifier.notify({message: "Cannot apply preset.", icon: "Warning"})
            }
        })
        project.loadScriptDevices()
    }
}
