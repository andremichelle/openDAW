import {Box, BoxGraph, InstrumentDeviceSchemaBox, SchemaBox} from "@opendaw/lib-box"
import {int, isInstanceOf, Option, unitValue, UUID} from "@opendaw/lib-std"
import {AudioFileBox, InstrumentCompositeCellBox, PlayfieldDeviceBox} from "@opendaw/studio-boxes"
import {BoxAdapters} from "../../../BoxAdapters"
import {InstrumentCompositeCellBoxAdapter} from "../InstrumentComposite/InstrumentCompositeCellBoxAdapter"
import {PluginDevices} from "../../../plugins/PluginDevices"
import {NanoFields} from "./NanoFields"

export type PlayfieldPadOptions = {
    sampleStart?: unitValue
    sampleEnd?: unitValue
    exclude?: boolean
}

export namespace PlayfieldPads {
    export const DefaultKey = 60
    export const ScopeKey = 1002 // WASM CONTRACT: the pad oscilloscope at the cell address
    export const ScopePoints = 128 // WASM CONTRACT: engine-env SCOPE_POINTS, followed by the peak

    export const isPad = (cell: InstrumentCompositeCellBox): boolean =>
        cell.composite.targetVertex.mapOr(({box}) => isInstanceOf(box, PlayfieldDeviceBox), false)

    // replaces any pad on `index`, plays like the former slot: one-shot, mono, no transposition
    export const create = (boxGraph: BoxGraph, playfield: PlayfieldDeviceBox, file: AudioFileBox,
                           index: int, {sampleStart = 0.0, sampleEnd = 1.0, exclude = false}: PlayfieldPadOptions = {}
    ): InstrumentCompositeCellBox => {
        padsOf(playfield).filter(pad => pad.index.getValue() === index).forEach(pad => pad.delete())
        const cell = createCell(boxGraph, playfield, index)
        cell.exclude.setValue(exclude)
        createNano(boxGraph, cell, file, sampleStart, sampleEnd)
        return cell
    }

    export const padsOf = (playfield: PlayfieldDeviceBox): ReadonlyArray<InstrumentCompositeCellBox> =>
        playfield.pads.pointerHub.incoming().map(({box}) => box)
            .filter((box): box is InstrumentCompositeCellBox => isInstanceOf(box, InstrumentCompositeCellBox))

    export const padAt = (playfield: PlayfieldDeviceBox, index: int): Option<InstrumentCompositeCellBox> =>
        Option.wrap(padsOf(playfield).find(pad => pad.index.getValue() === index))

    export const createCell = (boxGraph: BoxGraph, playfield: PlayfieldDeviceBox, index: int): InstrumentCompositeCellBox =>
        InstrumentCompositeCellBox.create(boxGraph, UUID.generate(), box => {
            box.composite.refer(playfield.pads)
            box.index.setValue(index)
            box.key.setValue(DefaultKey)
        })

    // a pad playing another instrument gets a Nano instead
    export const playSample = (boxGraph: BoxGraph, cell: InstrumentCompositeCellBox, file: AudioFileBox): void => {
        cell.instrument.pointerHub.incoming().forEach(({box}) => box.delete())
        createNano(boxGraph, cell, file, 0.0, 1.0)
    }

    const createNano = (boxGraph: BoxGraph, cell: InstrumentCompositeCellBox, file: AudioFileBox,
                        sampleStart: unitValue, sampleEnd: unitValue): InstrumentDeviceSchemaBox =>
        PluginDevices.createInstrument(boxGraph, NanoFields.BoxType, UUID.generate(), box => {
            box.host.refer(cell.instrument)
            NanoFields.of(box).file.refer(file)
            box.label.setValue(file.fileName.getValue())
            applyDefaults(box, sampleStart, sampleEnd)
        })

    export const resetParameters = (cell: InstrumentCompositeCellBox, nano: Option<InstrumentDeviceSchemaBox>): void => {
        cell.key.setValue(DefaultKey)
        cell.gain.setValue(0.0)
        cell.pan.setValue(0.0)
        cell.mute.setValue(false)
        cell.solo.setValue(false)
        cell.exclude.setValue(false)
        nano.ifSome(box => applyDefaults(box, 0.0, 1.0))
    }

    // a Nano placed on a pad starts like a sample pad
    export const preparePadInstrument = (instrument: Box): void => {
        if (NanoFields.isNano(instrument)) {applyDefaults(instrument, 0.0, 1.0)}
    }

    // the part of a pad's Nano that makes it play like the former slot
    export const applyPadMode = (nano: SchemaBox): void => {
        const box = NanoFields.of(nano)
        box.volume.setValue(0.0)
        box.rootKey.setValue(DefaultKey)
        box.loopFade.setValue(0.001)
        box.loopStart.setValue(0.0)
        box.loopEnd.setValue(1.0)
        box.fixedPitch.setValue(true)
        box.tail.setValue(true)
    }

    const applyDefaults = (nano: SchemaBox, sampleStart: unitValue, sampleEnd: unitValue): void => {
        applyPadMode(nano)
        const box = NanoFields.of(nano)
        box.octave.setValue(0)
        box.tune.setValue(0.0)
        box.attack.setValue(0.001)
        box.release.setValue(0.020)
        box.sampleStart.setValue(sampleStart)
        box.sampleEnd.setValue(sampleEnd)
        box.loop.setValue(false)
        box.panning.setValue(0.0)
        box.polyphone.setValue(false)
        box.oneShot.setValue(true)
    }

    export const nanoBoxOf = (cell: InstrumentCompositeCellBox): Option<InstrumentDeviceSchemaBox> =>
        NanoFields.asNano(cell.instrument.pointerHub.incoming().at(0)?.box)

    export const nanoOf = (boxAdapters: BoxAdapters, pad: InstrumentCompositeCellBoxAdapter): Option<NanoFields.View> =>
        nanoBoxOf(pad.box).map(box => NanoFields.viewOf(boxAdapters, box))
}
