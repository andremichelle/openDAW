import {InstrumentDeviceSchemaBox} from "@opendaw/lib-box"
import {
    ApparatDeviceBox,
    CubedDeviceBox,
    GuitarDeviceBox,
    TubularDeviceBox,
    SurgeonDeviceBox,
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
    | SurgeonDeviceBox
    | PlayfieldDeviceBox
    | SamplerDeviceBox
    | InstrumentCompositeBox
    | MIDIOutputDeviceBox