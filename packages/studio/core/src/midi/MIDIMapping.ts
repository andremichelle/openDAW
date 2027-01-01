import {int, unitValue} from "@opendaw/lib-std"
import {MIDIControllerBox} from "@opendaw/studio-boxes"
import {MIDITakeover} from "./MIDITakeover"
import {MIDIEncoding} from "./MIDIEncoding"

/** What a mapping does, without its target. Shared by the project, the presets and the global mappings. */
export type MIDIMapping = {
    deviceId: string
    filterDeviceId: string
    channel: int
    controlId: int
    min: unitValue
    max: unitValue
    takeover: MIDITakeover
    encoding: MIDIEncoding
}

export namespace MIDIMapping {
    export const read = (box: MIDIControllerBox): MIDIMapping => ({
        deviceId: box.deviceId.getValue(),
        filterDeviceId: box.filterDeviceId.getValue(),
        channel: box.deviceChannel.getValue(),
        controlId: box.controlId.getValue(),
        min: box.min.getValue(),
        max: box.max.getValue(),
        takeover: box.takeover.getValue(),
        encoding: box.encoding.getValue()
    })

    /** Must be called inside a transaction */
    export const write = (box: MIDIControllerBox, mapping: MIDIMapping): void => {
        box.deviceId.setValue(mapping.deviceId)
        box.filterDeviceId.setValue(mapping.filterDeviceId)
        box.deviceChannel.setValue(mapping.channel)
        box.controlId.setValue(mapping.controlId)
        box.min.setValue(mapping.min)
        box.max.setValue(mapping.max)
        box.takeover.setValue(mapping.takeover)
        box.encoding.setValue(mapping.encoding)
    }
}
