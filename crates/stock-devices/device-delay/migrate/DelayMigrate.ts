import {clamp} from "@opendaw/lib-std"
import type {SchemaBox} from "@opendaw/lib-box"
import type {PluginMigrationContext} from "@opendaw/studio-adapters"

// Version 0 listed 17 note values descending (1/1 to 1/128), version 1 lists 21 ascending with 0 = off
const OldToNewIndex: ReadonlyArray<number> = [20, 19, 16, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]
const OldMaxIndex = 16
const NewMaxIndex = 20

// Delay's migration: a version 0 delay gets the note value of the new list, the old times are cleared
export default (context: PluginMigrationContext, box: SchemaBox): void => {
    if (box.name !== "DelayDeviceBox") {return}
    const version = context.field(box, "version")
    if (version.getValue() !== 0) {return}
    const musical = context.field(box, "delayMusical")
    const oldIndex = musical.getValue()
    if (typeof oldIndex !== "number") {return}
    console.debug(`Migrate 'DelayDeviceBox' delay index from ${oldIndex}`)
    musical.setValue(OldToNewIndex[Math.round(clamp(oldIndex, 0, OldMaxIndex))])
    ;["delayMillis", "preSyncTimeLeft", "preMillisTimeLeft", "preSyncTimeRight", "preMillisTimeRight"]
        .forEach(name => context.field(box, name).setValue(0))
    version.setValue(1)
    context.remapAutomation(box.field("delayMusical").unwrap("delayMusical"),
        unit => OldToNewIndex[clamp(Math.round(unit * OldMaxIndex), 0, OldMaxIndex)] / NewMaxIndex)
}
