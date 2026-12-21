import {BoxGraph, Field, InstrumentDeviceSchemaBox} from "@opendaw/lib-box"
import {IconSymbol, Pointers} from "@opendaw/studio-enums"
import {DeviceFactory, InstrumentFactory, PluginDevices, PluginManifest, TrackType} from "@opendaw/studio-adapters"
import {BoxIO} from "@opendaw/studio-boxes"
import {EffectFactory} from "../EffectFactory"

// the device factories of a plugin installed from an .odplug, read from its manifest
export namespace PluginFactories {
    const factsOf = ({name, icon, brief, description, manual}: PluginManifest): DeviceFactory => ({
        defaultName: name, defaultIcon: IconSymbol.fromName(icon), briefDescription: brief, description, manualPage: manual
    })

    export const effect = (manifest: PluginManifest): EffectFactory => ({
        ...factsOf(manifest), separatorBefore: false, external: false,
        type: manifest.kind === "midi-effect" ? "midi" : "audio", boxName: manifest.boxType,
        create: ({boxGraph}, host, index) => PluginDevices.createStockEffect(boxGraph, manifest.boxType, host, index,
            manifest.name, PluginDevices.projectTargets(boxGraph))
    })

    export const instrument = (manifest: PluginManifest): InstrumentFactory<void, InstrumentDeviceSchemaBox> => ({
        ...factsOf(manifest),
        trackType: manifest.schema?.tags?.content === "audio" ? TrackType.Audio : TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>, host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string, icon: IconSymbol): InstrumentDeviceSchemaBox =>
            PluginDevices.createStockInstrument(boxGraph, manifest.boxType, host, name, IconSymbol.toName(icon),
                PluginDevices.projectTargets(boxGraph))
    })
}
