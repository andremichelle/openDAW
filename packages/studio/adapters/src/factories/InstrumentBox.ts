import {InstrumentDeviceSchemaBox} from "@opendaw/lib-box"
import {
    ApparatDeviceBox,
    MIDIOutputDeviceBox,
    InstrumentCompositeBox,
    PlayfieldDeviceBox,
    TapeDeviceBox,
    WclapInstrumentBox
} from "@opendaw/studio-boxes"

export type InstrumentBox =
    | ApparatDeviceBox
    | InstrumentDeviceSchemaBox
    | TapeDeviceBox
    | WclapInstrumentBox
    | PlayfieldDeviceBox
    | InstrumentCompositeBox
    | MIDIOutputDeviceBox