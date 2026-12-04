import {InstrumentDeviceSchemaBox} from "@opendaw/lib-box"
import {
    ApparatDeviceBox,
    TubularDeviceBox,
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
    | TubularDeviceBox
    | PlayfieldDeviceBox
    | SamplerDeviceBox
    | InstrumentCompositeBox
    | MIDIOutputDeviceBox