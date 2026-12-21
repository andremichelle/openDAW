import {clamp} from "@opendaw/lib-std"
import type {SchemaBox} from "@opendaw/lib-box"
import type {PluginMigrationContext} from "@opendaw/studio-adapters"

// Version 0 had 3 modes (Up, Down, UpDown), version 1 has 18 with those three kept at indices 0, 1, 2
const OldModeMax = 2
const NewModeMax = 17

// Arpeggio's migration: the mode's automation and the modulations aimed at it keep their modes
export default (context: PluginMigrationContext, box: SchemaBox): void => {
    if (box.name !== "ArpeggioDeviceBox") {return}
    const version = context.field(box, "version")
    if (version.getValue() !== 0) {return}
    console.debug("Migrate 'ArpeggioDeviceBox' mode automation and modulation to 18 modes")
    const mode = box.field("modeIndex").unwrap("modeIndex")
    context.remapAutomation(mode, unit => Math.round(clamp(unit, 0.0, 1.0) * OldModeMax) / NewModeMax)
    context.remapModulations(mode, depth => depth * OldModeMax / NewModeMax)
    version.setValue(1)
}
