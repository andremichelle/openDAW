import type {SchemaBox} from "@opendaw/lib-box"
import type {PluginMigrationContext} from "@opendaw/studio-adapters"

const Patterns = "abcdefgh"

// Euclid's migrations (plans/opendaw-plugins.md, decision 16): a lane saved between 2026-11-14 and 11-17 has one mute
// and one solo for all patterns (fields 7 and 8), they move into each of the eight patterns
export default (context: PluginMigrationContext, box: SchemaBox): void => {
    if (box.name !== "EuclidLaneBox") {return}
    const mute = context.field(box, "mute")
    const solo = context.field(box, "solo")
    const muted = mute.getValue() === true
    const soloed = solo.getValue() === true
    if (!muted && !soloed) {return}
    for (const pattern of Patterns) {
        if (muted) {context.field(box, `mute${pattern.toUpperCase()}`).setValue(true)}
        if (soloed) {context.field(box, `solo${pattern.toUpperCase()}`).setValue(true)}
    }
    mute.writeDeprecated(false)
    solo.writeDeprecated(false)
}
