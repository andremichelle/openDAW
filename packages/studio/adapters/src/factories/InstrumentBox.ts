import {InstrumentDeviceSchemaBox} from "@opendaw/lib-box"
import {
    ApparatDeviceBox,
    CubedDeviceBox,
    GuitarDeviceBox,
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
    | CubedDeviceBox
    | InstrumentDeviceSchemaBox
    | GuitarDeviceBox
    | TapeDeviceBox
    | WclapInstrumentBox
    | TubularDeviceBox
    | PlayfieldDeviceBox
    | SamplerDeviceBox
    | InstrumentCompositeBox
    | MIDIOutputDeviceBox