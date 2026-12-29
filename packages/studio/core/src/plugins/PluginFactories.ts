import {Option} from "@opendaw/lib-std"
import {Box, BoxGraph, Field, InstrumentDeviceSchemaBox} from "@opendaw/lib-box"
import {IconSymbol, Pointers} from "@opendaw/studio-enums"
import {DeviceFactory, InstrumentFactories, InstrumentFactory, PluginDeviceKey, PluginDevices, PluginManifest, TrackType} from "@opendaw/studio-adapters"
import {BoxIO} from "@opendaw/studio-boxes"
import {EffectFactory} from "../EffectFactory"
import {InstrumentPresetKey} from "../presets/PresetMeta"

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

    // the key presets name an instrument by, stock or of an added plugin
    export const instrumentKeyOf = (box: Box): Option<InstrumentPresetKey> =>
        Option.wrap<InstrumentPresetKey>(InstrumentFactories.keyOfBox(box))
            .match({none: () => box.tags.deviceType === "instrument" ? PluginDeviceKey.ofBox(box) : Option.None, some: key => Option.wrap(key)})

    // none while the plugin is not installed
    export const instrumentByKey = (key: string): Option<InstrumentFactory> => Object.hasOwn(InstrumentFactories.Named, key)
        ? Option.wrap<InstrumentFactory>(InstrumentFactories.Named[key as InstrumentFactories.Keys])
        : PluginDeviceKey.manifestOf(key).flatMap(manifest => manifest.kind === "instrument"
            ? Option.wrap<InstrumentFactory>(instrument(manifest)) : Option.None)
}
