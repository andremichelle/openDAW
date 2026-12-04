import {InstrumentDeviceSchemaBox} from "@opendaw/lib-box"
import {
    ApparatDeviceBox,
    MIDIOutputDeviceBox,
    InstrumentCompositeBox,
    PlayfieldDeviceBox,
    SamplerDeviceBox,
    TapeDeviceBox,
    WclapInstrumentBox
} from "@opendaw/studio-boxes"

export type InstrumentBox =
    | ApparatDeviceBox
    | InstrumentDeviceSchemaBox
    | TapeDeviceBox
    | WclapInstrumentBox
    | PlayfieldDeviceBox
    | SamplerDeviceBox
    | InstrumentCompositeBox
    | MIDIOutputDeviceBox