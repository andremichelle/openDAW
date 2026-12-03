import {BoxForge} from "@opendaw/lib-box-forge"
import {Pointers} from "@opendaw/studio-enums"
import {DeviceDefinitions} from "./schema/devices"
import {DeviceFactory} from "./schema/std/DeviceFactory"
import {ParameterPointerRules} from "./schema/std/Defaults"
import {ModuleDefinitions} from "./schema/std/modular"
import {Definitions} from "./schema/std"

BoxForge.gen<Pointers>({
    path: "../boxes/src/",
    pointers: {
        from: "@opendaw/studio-enums",
        enum: "Pointers",
        print: pointer => `Pointers.${Pointers[pointer]}`
    },
    rust: {path: "../../../crates/studio-boxes/src/registry.rs"},
    // the fields every device of a kind shares: a missing plugin's placeholder reads these (plans/opendaw-plugins.md)
    constants: {
        DeviceBaseSchemas: {
            "audio-effect": DeviceFactory.createAudioEffect("", {}),
            "midi-effect": DeviceFactory.createMidiEffect("", {}),
            "instrument": DeviceFactory.createInstrument("", "notes", {})
        },
        ParameterPointerRules
    },
    boxes: [
        ...Definitions,
        ...DeviceDefinitions,
        ...ModuleDefinitions
    ]
}).then(() => console.debug("forged."))