import {clamp} from "@opendaw/lib-std"
import type {SchemaBox} from "@opendaw/lib-box"
import type {PluginMigrationContext} from "@opendaw/studio-adapters"

const LastRateStep = 16

// error 1374: a rate between two steps (written by a script) failed to open the editor, the engine plays it truncated
export default (context: PluginMigrationContext, box: SchemaBox): void => {
    if (box.name !== "TidalDeviceBox") {return}
    const field = context.field(box, "rate")
    const rate = field.getValue()
    if (typeof rate !== "number") {return}
    const step = Number.isFinite(rate) ? clamp(Math.trunc(rate), 0, LastRateStep) : 0
    if (step !== rate) {field.setValue(step)}
}
