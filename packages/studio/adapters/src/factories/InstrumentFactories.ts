import {
    ApparatDeviceBox,
    AudioFileBox,
    BoxIO,
    CubedDeviceBox,
    GuitarDeviceBox,
    NeonDeviceBox,
    WclapInstrumentBox,
    TubularDeviceBox,
    SurgeonDeviceBox,
    OpenDrumKickDeviceBox,
    OpenDrumPercDeviceBox,
    OpenDrumBellDeviceBox,
    OpenDrumCymbalDeviceBox,
    OpenDrumShakerDeviceBox,
    OpenDrumHatDeviceBox,
    OpenDrumRimDeviceBox,
    OpenDrumTomDeviceBox,
    OpenDrumClapDeviceBox,
    OpenDrumSnareDeviceBox,
    MIDIOutputDeviceBox,
    InstrumentCompositeBox,
    InstrumentCompositeCellBox,
    PlayfieldDeviceBox,
    SamplerDeviceBox,
    SamplerModulationBox,
    SoundfontFileBox,
    TapeDeviceBox,
    VaporisateurDeviceBox
} from "@opendaw/studio-boxes"
import {byte, isDefined, Optional, Procedure, UUID} from "@opendaw/lib-std"
import {ClassicWaveform} from "@opendaw/lib-dsp"
import {Box, BoxGraph, DeviceFields, Field, InstrumentDeviceSchemaBox, PointerField} from "@opendaw/lib-box"
import {IconSymbol, Pointers, VoicingMode} from "@opendaw/studio-enums"
import {DeviceManualUrls} from "../DeviceManualUrls"
import {InstrumentFactory} from "./InstrumentFactory"
import {InstrumentBox} from "./InstrumentBox"
import {PluginCatalogue} from "../plugins/PluginCatalogue"
import {PluginDevices} from "../plugins/PluginDevices"
import {TrackType} from "../timeline/TrackType"
import {GuitarPatterns} from "../devices/instruments/GuitarPatterns"
import {PlayfieldPads} from "../devices/instruments/Playfield/PlayfieldPads"
import {SamplerModulation} from "../devices/instruments/Sampler/SamplerModulation"
import {SamplerZones} from "../devices/instruments/Sampler/SamplerZones"
import {Surgeon as SurgeonDevice} from "../devices/instruments/SurgeonDeviceBoxAdapter"
import {SurgeonModel} from "../devices/instruments/Surgeon/SurgeonModel"

export namespace InstrumentFactories {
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

    export const Nano: InstrumentFactory<AudioFileBox, InstrumentDeviceSchemaBox> = {
        ...PluginCatalogue.factoryOf("Nano"),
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
    }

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
    export const Neon: InstrumentFactory<void, NeonDeviceBox> = {
        ...PluginCatalogue.factoryOf("Neon"),
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): NeonDeviceBox =>
            NeonDeviceBox.create(boxGraph, UUID.generate(), box => {
                box.label.setValue(name)
                box.icon.setValue(IconSymbol.toName(icon))
                // The init tone: line 1 saw, DCW fully open, organ-style DCA (full until note-off, short
                // release stage). Envelope array order: line1 pitch/DCW/DCA, line2 pitch/DCW/DCA.
                for (const line of [0, 1]) {
                    const dcw = box.envelopes.fields()[line * 3 + 1]
                    dcw.rate1.setInitValue(99)
                    dcw.level1.setInitValue(99)
                    dcw.sustain.setInitValue(1)
                    dcw.end.setInitValue(2)
                    dcw.rate2.setInitValue(99)
                    const dca = box.envelopes.fields()[line * 3 + 2]
                    dca.rate1.setInitValue(99)
                    dca.level1.setInitValue(99)
                    dca.sustain.setInitValue(1)
                    dca.end.setInitValue(2)
                    dca.rate2.setInitValue(70)
                }
                box.host.refer(host)
            })
    }

    export const Cubed: InstrumentFactory<void, CubedDeviceBox> = {
        ...PluginCatalogue.factoryOf("Cubed"),
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): CubedDeviceBox =>
            CubedDeviceBox.create(boxGraph, UUID.generate(), box => {
                box.label.setValue(name)
                box.icon.setValue(IconSymbol.toName(icon))
                box.host.refer(host)
            })
    }


    export const Korpus: InstrumentFactory<void, InstrumentDeviceSchemaBox> = {
        ...PluginCatalogue.factoryOf("Korpus"),
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): InstrumentDeviceSchemaBox =>
            PluginDevices.createStockInstrument(boxGraph, "KorpusDeviceBox", host, name, IconSymbol.toName(icon),
                PluginDevices.projectTargets(boxGraph))
    }

    export const Guitar: InstrumentFactory<void, GuitarDeviceBox> = {
        ...PluginCatalogue.factoryOf("Guitar"),
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): GuitarDeviceBox =>
            GuitarDeviceBox.create(boxGraph, UUID.generate(), box => {
                box.label.setValue(name)
                box.icon.setValue(IconSymbol.toName(icon))
                box.host.refer(host)
                GuitarPatterns.seed(box)
            })
    }

    export const Vaporisateur: InstrumentFactory<void, VaporisateurDeviceBox> = {
        ...PluginCatalogue.factoryOf("Vaporisateur"),
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): VaporisateurDeviceBox =>
            VaporisateurDeviceBox.create(boxGraph, UUID.generate(), box => {
                box.label.setValue(name)
                box.icon.setValue(IconSymbol.toName(icon))
                box.cutoff.setInitValue(8000.0)
                box.resonance.setInitValue(0.1)
                box.attack.setInitValue(0.005)
                box.decay.setInitValue(0.100)
                box.sustain.setInitValue(0.5)
                box.release.setInitValue(0.5)
                box.voicingMode.setInitValue(VoicingMode.Polyphonic)
                box.lfo.rate.setInitValue(1.0)
                box.oscillators.fields()[0].waveform.setInitValue(ClassicWaveform.saw)
                box.oscillators.fields()[0].volume.setInitValue(-6.0)
                box.oscillators.fields()[1].volume.setInitValue(Number.NEGATIVE_INFINITY)
                box.oscillators.fields()[1].waveform.setInitValue(ClassicWaveform.square)
                box.host.refer(host)
                box.version.setValue(2) // for removing the -15db in voice and extended osc
            })
    }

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

    export const Soundfont: InstrumentFactory<SoundfontFileBox, InstrumentDeviceSchemaBox> = {
        ...PluginCatalogue.factoryOf("Soundfont"),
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
    }

    export const Apparat: InstrumentFactory<void, ApparatDeviceBox> = {
        ...PluginCatalogue.factoryOf("Apparat"),
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol): ApparatDeviceBox => ApparatDeviceBox.create(boxGraph, UUID.generate(), box => {
            box.label.setValue(name)
            box.icon.setValue(IconSymbol.toName(icon))
            box.host.refer(host)
        })
    }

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

    export const Tubular: InstrumentFactory<void, TubularDeviceBox> = {
        ...PluginCatalogue.factoryOf("Tubular"),
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): TubularDeviceBox =>
            TubularDeviceBox.create(boxGraph, UUID.generate(), box => {
                box.label.setValue(name)
                box.icon.setValue(IconSymbol.toName(icon))
                // The INIT VOICE: OP1 is the only sounding carrier (operators are OP1..OP6 in panel order).
                box.operators.fields()[0].outputLevel.setInitValue(99)
                box.host.refer(host)
            })
    }

    export const Sampler: InstrumentFactory<void, SamplerDeviceBox> = {
        ...PluginCatalogue.factoryOf("Sampler"),
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): SamplerDeviceBox => {
            const device = SamplerDeviceBox.create(boxGraph, UUID.generate(), box => {
                box.label.setValue(name)
                box.icon.setValue(IconSymbol.toName(icon))
                box.host.refer(host)
            })
            SamplerZones.createGroup(boxGraph, device, "Group 1")
            // velocity sets the level unless the user takes the slot away
            SamplerModulationBox.create(boxGraph, UUID.generate(), box => {
                box.device.refer(device.modulations)
                box.source.setValue(SamplerModulation.Source.Velocity)
                box.target.setValue(SamplerModulation.Target.Gain)
                box.amount.setValue(1.0)
            })
            return device
        }
    }

    export const isPadInstrument = (factory: InstrumentFactory<any, any>): boolean =>
        isLayerInstrument(factory) && factory !== Playfield && factory !== InstrumentComposite

    export const fitsCell = (cell: InstrumentCompositeCellBox, factory: InstrumentFactory<any, any>): boolean =>
        PlayfieldPads.isPad(cell) ? isPadInstrument(factory) : isLayerInstrument(factory)

    export const Surgeon: InstrumentFactory<void, SurgeonDeviceBox> = {
        ...PluginCatalogue.factoryOf("Surgeon"),
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol,
                 _attachment?: void): SurgeonDeviceBox =>
            SurgeonDeviceBox.create(boxGraph, UUID.generate(), box => {
                box.label.setValue(name)
                box.icon.setValue(IconSymbol.toName(icon))
                // pattern 1 is the locked default loop, the others start as rolled patterns
                const first = SurgeonDevice.readPattern(box.patterns.fields()[0])
                box.patterns.fields().forEach((pattern, index) => {
                    if (index > 0) {SurgeonDevice.writePattern(pattern, SurgeonModel.rollAll(first, index))}
                })
                box.host.refer(host)
            })
    }
    const openDrum = <B extends InstrumentBox>(
        create: (graph: BoxGraph, uuid: UUID.Bytes, constructor: Procedure<B>) => B,
        key: string): InstrumentFactory<void, B> => ({
        ...PluginCatalogue.factoryOf(key),
        trackType: TrackType.Notes,
        create: (boxGraph: BoxGraph<BoxIO.TypeMap>,
                 host: Field<Pointers.InstrumentHost | Pointers.AudioOutput>,
                 name: string,
                 icon: IconSymbol): B =>
            create(boxGraph, UUID.generate(), box => {
                box.label.setValue(name)
                box.icon.setValue(IconSymbol.toName(icon))
                box.host.refer(host)
            })
    })
    export const OpenDrumKick = openDrum(OpenDrumKickDeviceBox.create, "OpenDrumKick")
    export const OpenDrumSnare = openDrum(OpenDrumSnareDeviceBox.create, "OpenDrumSnare")
    export const OpenDrumClap = openDrum(OpenDrumClapDeviceBox.create, "OpenDrumClap")
    export const OpenDrumTom = openDrum(OpenDrumTomDeviceBox.create, "OpenDrumTom")
    export const OpenDrumRim = openDrum(OpenDrumRimDeviceBox.create, "OpenDrumRim")
    export const OpenDrumHat = openDrum(OpenDrumHatDeviceBox.create, "OpenDrumHat")
    export const OpenDrumShaker = openDrum(OpenDrumShakerDeviceBox.create, "OpenDrumShaker")
    export const OpenDrumCymbal = openDrum(OpenDrumCymbalDeviceBox.create, "OpenDrumCymbal")
    export const OpenDrumBell = openDrum(OpenDrumBellDeviceBox.create, "OpenDrumBell")
    export const OpenDrumPerc = openDrum(OpenDrumPercDeviceBox.create, "OpenDrumPerc")
    export const Named = {Apparat, Cubed, InstrumentComposite, Korpus, Neon, Tubular, Guitar, Surgeon, OpenDrumKick, OpenDrumPerc, OpenDrumBell, OpenDrumCymbal, OpenDrumShaker, OpenDrumHat, OpenDrumRim, OpenDrumTom, OpenDrumClap, OpenDrumSnare, MIDIOutput, Nano, Playfield, Sampler, Soundfont, Tape, Vaporisateur, Wclap}
    export type Keys = keyof typeof Named
    export const Sorted: ReadonlyArray<[Keys, InstrumentFactory]> = (Object.entries(Named) as Array<[Keys, InstrumentFactory]>)
        .sort(([, a], [, b]) => a.defaultName.localeCompare(b.defaultName))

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