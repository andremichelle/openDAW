import {BoxGraph, Field, PointerField, Vertex} from "@opendaw/lib-box"
import {asInstanceOf, isInstanceOf, Option, UUID} from "@opendaw/lib-std"
import {
    AudioFileBox,
    BoxIO,
    InstrumentCompositeCellBox,
    PlayfieldDeviceBox,
    PlayfieldSampleBox
} from "@opendaw/studio-boxes"
import {migrateAutomation} from "./MigrateAutomation"
import {PluginDevices} from "../plugins/PluginDevices"
import {NanoFields} from "../devices/instruments/Playfield/NanoFields"
import {PlayfieldPads} from "../devices/instruments/Playfield/PlayfieldPads"

const GateOff = 0
const GateLoop = 2
const SlotReleaseMax = 5.0
const NanoReleaseMax = 8.0
const ReleaseMin = 0.001

export const migrateSlotReleaseUnit = (unit: number): number => {
    const seconds = ReleaseMin * Math.pow(SlotReleaseMax / ReleaseMin, unit)
    return Math.log(seconds / ReleaseMin) / Math.log(NanoReleaseMax / ReleaseMin)
}

const retarget = (pointer: PointerField, slot: PlayfieldSampleBox, cell: InstrumentCompositeCellBox,
                  nano: NanoFields.Fields): Option<Vertex> => {
    const keys = pointer.targetAddress.unwrap("pointer target").fieldKeys
    if (keys.length === 0) {return Option.wrap(cell)}
    const fields: ReadonlyArray<[Field, Vertex]> = [
        [slot.mute, cell.mute], [slot.solo, cell.solo], [slot.exclude, cell.exclude],
        [slot.volume, cell.gain], [slot.panning, cell.pan], [slot.polyphone, nano.polyphone],
        [slot.pitch, nano.tune], [slot.sampleStart, nano.sampleStart], [slot.sampleEnd, nano.sampleEnd],
        [slot.attack, nano.attack], [slot.release, nano.release]
    ]
    return Option.wrap(fields.find(([field]) => field.fieldKey === keys[0])?.[1])
}

// a slot becomes the same pad wherever it is migrated, so clients migrating one synced project write the same boxes
const CellSalt = UUID.parse("5ca1ab1e-0000-0000-0000-00000000ce11")
const NanoSalt = UUID.parse("5ca1ab1e-0000-0000-0000-0000000004a0")
const AutomationSalt = UUID.parse("5ca1ab1e-0000-0000-0000-00000000a070")

const derive = (uuid: UUID.Bytes, salt: UUID.Bytes): UUID.Bytes => {
    const bytes = uuid.map((byte, index) => byte ^ salt[index])
    bytes[6] = (bytes[6] & 0x0f) | 0x40 // version 4
    bytes[8] = (bytes[8] & 0x3f) | 0x80 // RFC 4122 variant
    return bytes
}

const migrateSlot = (boxGraph: BoxGraph<BoxIO.TypeMap>, playfield: PlayfieldDeviceBox, slot: PlayfieldSampleBox): void => {
    const gate = slot.gate.getValue()
    const sampleStart = slot.sampleStart.getValue()
    const sampleEnd = slot.sampleEnd.getValue()
    const file = slot.file.targetVertex.map(vertex => asInstanceOf(vertex.box, AudioFileBox))
    const cell = InstrumentCompositeCellBox.create(boxGraph, derive(slot.address.uuid, CellSalt), box => {
        box.composite.refer(playfield.pads)
        box.index.setValue(slot.index.getValue())
        box.key.setValue(PlayfieldPads.DefaultKey)
        box.minimized.setValue(slot.minimized.getValue())
        box.gain.setValue(slot.volume.getValue())
        box.pan.setValue(slot.panning.getValue())
        box.mute.setValue(slot.mute.getValue())
        box.solo.setValue(slot.solo.getValue())
        box.exclude.setValue(slot.exclude.getValue())
    })
    const nanoBox = PluginDevices.createInstrument(boxGraph, NanoFields.BoxType, derive(slot.address.uuid, NanoSalt), box => {
        box.host.refer(cell.instrument)
        const nano = NanoFields.of(box)
        file.ifSome(fileBox => {
            nano.file.refer(fileBox)
            box.label.setValue(fileBox.fileName.getValue())
        })
        box.icon.setValue(slot.icon.getValue())
        box.enabled.setValue(slot.enabled.getValue())
        PlayfieldPads.applyPadMode(box)
        nano.tune.setValue(slot.pitch.getValue())
        nano.attack.setValue(slot.attack.getValue())
        nano.release.setValue(slot.release.getValue())
        nano.sampleStart.setValue(sampleStart)
        nano.sampleEnd.setValue(sampleEnd)
        nano.loop.setValue(gate === GateLoop)
        nano.polyphone.setValue(slot.polyphone.getValue())
        nano.oneShot.setValue(gate === GateOff)
    })
    slot.midiEffects.pointerHub.incoming().forEach(pointer => pointer.refer(cell.midiEffects))
    slot.audioEffects.pointerHub.incoming().forEach(pointer => pointer.refer(cell.audioEffects))
    const automationSalt = derive(slot.address.uuid, AutomationSalt)
    migrateAutomation(boxGraph, slot.release, migrateSlotReleaseUnit, source => derive(source, automationSalt))
    if (slot.gate.pointerHub.nonEmpty()) {
        console.warn(`Migrate 'PlayfieldSampleBox' gate automation on key ${slot.index.getValue()} is dropped, a pad plays one mode`)
    }
    slot.incomingEdges().forEach(pointer => {
        retarget(pointer, slot, cell, NanoFields.of(nanoBox)).ifSome(target => pointer.refer(target))
    })
    slot.delete()
}

// every slot becomes a cell hosting a Nano that plays like the slot, every pointer follows
export const migratePlayfieldDeviceBox = (boxGraph: BoxGraph<BoxIO.TypeMap>, box: PlayfieldDeviceBox): void => {
    const slots = box.samples.pointerHub.incoming()
        .map(pointer => pointer.box)
        .filter(slot => isInstanceOf(slot, PlayfieldSampleBox))
        .map(slot => asInstanceOf(slot, PlayfieldSampleBox))
    if (slots.length === 0) {return}
    console.debug(`Migrate 'PlayfieldDeviceBox' ${slots.length} slot(s) to Nano pads`)
    boxGraph.beginTransaction()
    slots.forEach(slot => {
        if (slot.file.isEmpty()) {console.warn(`Migrate 'PlayfieldSampleBox' on key ${slot.index.getValue()} has lost its sample`)}
        migrateSlot(boxGraph, box, slot)
    })
    boxGraph.endTransaction()
}
