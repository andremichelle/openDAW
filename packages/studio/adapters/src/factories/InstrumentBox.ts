import {InstrumentDeviceSchemaBox} from "@opendaw/lib-box"
import {
    ApparatDeviceBox,
    CubedDeviceBox,
    GuitarDeviceBox,
    NeonDeviceBox,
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
    PlayfieldDeviceBox,
    SamplerDeviceBox,
    SoundfontDeviceBox,
    TapeDeviceBox,
    VaporisateurDeviceBox,
    WclapInstrumentBox
} from "@opendaw/studio-boxes"

export type InstrumentBox =
    | ApparatDeviceBox
    | CubedDeviceBox
    | InstrumentDeviceSchemaBox
    | GuitarDeviceBox
    | TapeDeviceBox
    | VaporisateurDeviceBox
    | NeonDeviceBox
    | WclapInstrumentBox
    | TubularDeviceBox
    | SurgeonDeviceBox
    | OpenDrumKickDeviceBox
    | OpenDrumPercDeviceBox
    | OpenDrumBellDeviceBox
    | OpenDrumCymbalDeviceBox
    | OpenDrumShakerDeviceBox
    | OpenDrumHatDeviceBox
    | OpenDrumRimDeviceBox
    | OpenDrumTomDeviceBox
    | OpenDrumClapDeviceBox
    | OpenDrumSnareDeviceBox
    | PlayfieldDeviceBox
    | SamplerDeviceBox
    | InstrumentCompositeBox
    | SoundfontDeviceBox
    | MIDIOutputDeviceBox