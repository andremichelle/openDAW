import {
    ApparatDeviceBox,
    AudioFileBox,
    BoxIO,
    WclapInstrumentBox,
    MIDIOutputDeviceBox,
    InstrumentCompositeBox,
    InstrumentCompositeCellBox,
    PlayfieldDeviceBox,
    SoundfontFileBox,
    TapeDeviceBox,
} from "@opendaw/studio-boxes"
import {byte, isDefined, Optional, Procedure, UUID} from "@opendaw/lib-std"
import {ClassicWaveform} from "@opendaw/lib-dsp"
import {Box, BoxGraph, DeviceFields, Field, InstrumentDeviceSchemaBox, PointerField} from "@opendaw/lib-box"
import {IconSymbol, Pointers, VoicingMode} from "@opendaw/studio-enums"
import {DeviceManualUrls} from "../DeviceManualUrls"
import {InstrumentFactory} from "./InstrumentFactory"
import {DeviceFactory} from "./DeviceFactory"
import {InstrumentBox} from "./InstrumentBox"
import {PluginCatalogue} from "../plugins/PluginCatalogue"
import {PluginDevices} from "../plugins/PluginDevices"
import {TrackType} from "../timeline/TrackType"
import {PlayfieldPads} from "../devices/instruments/Playfield/PlayfieldPads"

export namespace InstrumentFactories {
    const stockInstrument = <A, B extends InstrumentBox>(key: string, rest: Omit<InstrumentFactory<A, B>, keyof DeviceFactory>): InstrumentFactory<A, B> =>
        PluginCatalogue.stockFactory(key, rest)

    export const Tape: InstrumentFactory<void, TapeDeviceBox> = {
        defaultName: "Audio Track",
        defaultIcon: IconSymbol.Tape,
        briefDescription: "Audio Playback",
        description: "Plays audio regions & clips",
        manualPage: DeviceManualUrls.Tape,
        trackType: TrackType.Audio,
        create: (boxGraph: BoxGraph,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): TapeDeviceBox => TapeDeviceBox.create(boxGraph, UUID.generate(), box => {
            box.label.setValue(name)
            box.icon.setValue(IconSymbol.toName(icon))
            box.flutter.setValue(0.2)
            box.wow.setValue(0.05)
            box.noise.setValue(0.02)
            box.saturation.setValue(0.5)
            box.host.refer(host)
        })
    }

    export const Nano: InstrumentFactory<AudioFileBox, InstrumentDeviceSchemaBox> = stockInstrument("Nano", {
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 attachment?: AudioFileBox): InstrumentDeviceSchemaBox =>
            PluginDevices.createStockInstrument(boxGraph, "NanoDeviceBox", host, name, IconSymbol.toName(icon),
                PluginDevices.projectTargets(boxGraph), box => {
                    if (isDefined(attachment)) {DeviceFields.typed(box, "file", PointerField).refer(attachment)}
                })
    })

    export type PlayfieldAttachment = ReadonlyArray<{
        note: byte
        uuid: UUID.Bytes
        name: string
        durationInSeconds: number
        exclude: boolean
    }>

    export const Playfield: InstrumentFactory<PlayfieldAttachment, PlayfieldDeviceBox> = {
        defaultName: "Playfield",
        defaultIcon: IconSymbol.Playfield,
        briefDescription: "Drum Machine",
        description: "Drum computer",
        manualPage: DeviceManualUrls.Playfield,
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 attachment?: PlayfieldAttachment): PlayfieldDeviceBox => {
            const deviceBox = PlayfieldDeviceBox.create(boxGraph, UUID.generate(), box => {
                box.label.setValue(name)
                box.icon.setValue(IconSymbol.toName(icon))
                box.host.refer(host)
            })
            if (isDefined(attachment)) {
                attachment.forEach(({note, uuid, name, durationInSeconds, exclude}) =>
                    PlayfieldPads.create(boxGraph, deviceBox, useAudioFile(boxGraph, uuid, name, durationInSeconds), note, {exclude}))
            }
            return deviceBox
        }
    }

    export const Wclap: InstrumentFactory<void, WclapInstrumentBox> = {
        defaultName: "WebCLAP",
        defaultIcon: IconSymbol.WebClap,
        briefDescription: "WebCLAP Plugin",
        description: "Hosts a CLAP instrument compiled to WebAssembly (WebCLAP bundle)",
        manualPage: DeviceManualUrls.Wclap,
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): WclapInstrumentBox =>
            WclapInstrumentBox.create(boxGraph, UUID.generate(), box => {
                box.label.setValue(name)
                box.icon.setValue(IconSymbol.toName(icon))
                box.host.refer(host)
            })
    }
    export const Neon: InstrumentFactory<void, InstrumentDeviceSchemaBox> = stockInstrument("Neon", {
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): InstrumentDeviceSchemaBox =>
            PluginDevices.createStockInstrument(boxGraph, "NeonDeviceBox", host, name, IconSymbol.toName(icon),
                PluginDevices.projectTargets(boxGraph))
    })

    export const Cubed: InstrumentFactory<void, InstrumentDeviceSchemaBox> = stockInstrument("Cubed", {
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): InstrumentDeviceSchemaBox =>
            PluginDevices.createStockInstrument(boxGraph, "CubedDeviceBox", host, name, IconSymbol.toName(icon),
                PluginDevices.projectTargets(boxGraph))
    })


    export const Korpus: InstrumentFactory<void, InstrumentDeviceSchemaBox> = stockInstrument("Korpus", {
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): InstrumentDeviceSchemaBox =>
            PluginDevices.createStockInstrument(boxGraph, "KorpusDeviceBox", host, name, IconSymbol.toName(icon),
                PluginDevices.projectTargets(boxGraph))
    })

    export const Guitar: InstrumentFactory<void, InstrumentDeviceSchemaBox> = stockInstrument("Guitar", {
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): InstrumentDeviceSchemaBox =>
            PluginDevices.createStockInstrument(boxGraph, "GuitarDeviceBox", host, name, IconSymbol.toName(icon),
                PluginDevices.projectTargets(boxGraph))
    })

    export const Vaporisateur: InstrumentFactory<void, InstrumentDeviceSchemaBox> = stockInstrument("Vaporisateur", {
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): InstrumentDeviceSchemaBox =>
            PluginDevices.createStockInstrument(boxGraph, "VaporisateurDeviceBox", host, name, IconSymbol.toName(icon),
                PluginDevices.projectTargets(boxGraph))
    })

    export const MIDIOutput: InstrumentFactory<void, MIDIOutputDeviceBox> = {
        defaultName: "MIDIOutput",
        defaultIcon: IconSymbol.Midi,
        briefDescription: "Send MIDI",
        description: "MIDI Output",
        manualPage: DeviceManualUrls.MIDIOutput,
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): MIDIOutputDeviceBox =>
            MIDIOutputDeviceBox.create(boxGraph, UUID.generate(), box => {
                box.label.setValue(name)
                box.icon.setValue(IconSymbol.toName(icon))
                box.host.refer(host)
            })
    }

    export const Soundfont: InstrumentFactory<SoundfontFileBox, InstrumentDeviceSchemaBox> = stockInstrument("Soundfont", {
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 attachment?: SoundfontFileBox): InstrumentDeviceSchemaBox =>
            PluginDevices.createStockInstrument(boxGraph, "SoundfontDeviceBox", host, name, IconSymbol.toName(icon),
                PluginDevices.projectTargets(boxGraph), box => {
                    if (isDefined(attachment)) {DeviceFields.typed(box, "file", PointerField).refer(attachment)}
                })
    })

    export const Apparat: InstrumentFactory<void, ApparatDeviceBox> = stockInstrument("Apparat", {
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol): ApparatDeviceBox => ApparatDeviceBox.create(boxGraph, UUID.generate(), box => {
            box.label.setValue(name)
            box.icon.setValue(IconSymbol.toName(icon))
            box.host.refer(host)
        })
    })

    export const InstrumentComposite: InstrumentFactory<void, InstrumentCompositeBox> = {
        defaultName: "Composite",
        defaultIcon: IconSymbol.Stack,
        briefDescription: "Layered instruments",
        description: "Plays several instruments at once, each layer with its own effects, volume and panning",
        manualPage: DeviceManualUrls.InstrumentComposite,
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol): InstrumentCompositeBox => {
            return InstrumentCompositeBox.create(boxGraph, UUID.generate(), box => {
                box.label.setValue(name)
                box.icon.setValue(IconSymbol.toName(icon))
                box.host.refer(host)
            })
        }
    }

    export const isLayerInstrument = (factory: InstrumentFactory<any, any>): boolean =>
        factory.trackType === TrackType.Notes

    export const Tubular: InstrumentFactory<void, InstrumentDeviceSchemaBox> = stockInstrument("Tubular", {
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): InstrumentDeviceSchemaBox =>
            PluginDevices.createStockInstrument(boxGraph, "TubularDeviceBox", host, name, IconSymbol.toName(icon),
                PluginDevices.projectTargets(boxGraph))
    })

    export const Sampler: InstrumentFactory<void, InstrumentDeviceSchemaBox> = stockInstrument("Sampler", {
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): InstrumentDeviceSchemaBox =>
            PluginDevices.createStockInstrument(boxGraph, "SamplerDeviceBox", host, name, IconSymbol.toName(icon),
                PluginDevices.projectTargets(boxGraph))
    })

    export const isPadInstrument = (factory: InstrumentFactory<any, any>): boolean =>
        isLayerInstrument(factory) && factory !== Playfield && factory !== InstrumentComposite

    export const fitsCell = (cell: InstrumentCompositeCellBox, factory: InstrumentFactory<any, any>): boolean =>
        PlayfieldPads.isPad(cell) ? isPadInstrument(factory) : isLayerInstrument(factory)

    export const Surgeon: InstrumentFactory<void, InstrumentDeviceSchemaBox> = stockInstrument("Surgeon", {
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): InstrumentDeviceSchemaBox =>
            PluginDevices.createStockInstrument(boxGraph, "SurgeonDeviceBox", host, name, IconSymbol.toName(icon),
                PluginDevices.projectTargets(boxGraph))
    })
    // an instrument of its plugin, started as its plugin.json says
    const pluginInstrument = (key: string): InstrumentFactory<void, InstrumentDeviceSchemaBox> => stockInstrument(key, {
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol): InstrumentDeviceSchemaBox =>
            PluginDevices.createStockInstrument(boxGraph, `${key}DeviceBox`, host, name, IconSymbol.toName(icon),
                PluginDevices.projectTargets(boxGraph))
    })
    export const Kessel = pluginInstrument("Kessel")
    export const Bernstein = pluginInstrument("Bernstein")
    export const Didgeridoo = pluginInstrument("Didgeridoo")
    export const Handpan = pluginInstrument("Handpan")
    export const Klangkreis = pluginInstrument("Klangkreis")
    export const Obertongesang = pluginInstrument("Obertongesang")
    export const Murmel = pluginInstrument("Murmel")
    export const Knarz = pluginInstrument("Knarz")
    export const Schnipsel = pluginInstrument("Schnipsel")
    export const Wumms = pluginInstrument("Wumms")
    export const Zappel = pluginInstrument("Zappel")
    export const OpenDrumKick = pluginInstrument("OpenDrumKick")
    export const OpenDrumSnare = pluginInstrument("OpenDrumSnare")
    export const OpenDrumClap = pluginInstrument("OpenDrumClap")
    export const OpenDrumTom = pluginInstrument("OpenDrumTom")
    export const OpenDrumRim = pluginInstrument("OpenDrumRim")
    export const OpenDrumHat = pluginInstrument("OpenDrumHat")
    export const OpenDrumShaker = pluginInstrument("OpenDrumShaker")
    export const OpenDrumCymbal = pluginInstrument("OpenDrumCymbal")
    export const OpenDrumBell = pluginInstrument("OpenDrumBell")
    export const OpenDrumPerc = pluginInstrument("OpenDrumPerc")
    export const Named = {Apparat, Bernstein, Cubed, Didgeridoo, Handpan, InstrumentComposite, Kessel, Klangkreis, Knarz, Korpus, Neon, Tubular, Guitar, Surgeon, OpenDrumKick, OpenDrumPerc, OpenDrumBell, OpenDrumCymbal, OpenDrumShaker, OpenDrumHat, OpenDrumRim, OpenDrumTom, OpenDrumClap, OpenDrumSnare, MIDIOutput, Murmel, Nano, Obertongesang, Playfield, Sampler, Schnipsel, Soundfont, Tape, Vaporisateur, Wclap, Wumms, Zappel}
    export type Keys = keyof typeof Named
    // no longer offered, projects that have them still play
    const Retired: ReadonlySet<string> = new Set(["Didgeridoo", "Obertongesang"])
    // by name, the names come from the served catalogue
    export const sorted = (): ReadonlyArray<[Keys, InstrumentFactory]> => (Object.entries(Named) as Array<[Keys, InstrumentFactory]>)
        .filter(([key]) => !Retired.has(key))
        .sort(([, left], [, right]) => left.defaultName.localeCompare(right.defaultName))

    export const keyOfBox = (box: Box): Optional<Keys> => {
        const stripped = box.name.replace(/(Device|Instrument)?Box$/, "")
        return Object.hasOwn(Named, stripped) ? stripped as Keys : undefined
    }

    const useAudioFile = (boxGraph: BoxGraph, fileUUID: UUID.Bytes, name: string, duration: number) =>
        boxGraph.findBox<AudioFileBox>(fileUUID)
            .unwrapOrElse(() => AudioFileBox.create(boxGraph, fileUUID, box => {
                box.fileName.setValue(name)
                box.endInSeconds.setValue(duration)
            }))

    const useSoundfontFile = (boxGraph: BoxGraph, fileUUID: UUID.Bytes, name: string) =>
        boxGraph.findBox<SoundfontFileBox>(fileUUID)
            .unwrapOrElse(() => SoundfontFileBox.create(boxGraph, fileUUID, box => box.fileName.setValue(name)))
}