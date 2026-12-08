import {clamp} from "@opendaw/lib-std"
import type {SchemaBox} from "@opendaw/lib-box"
import type {PluginMigrationContext} from "@opendaw/studio-adapters"

// Revamp's migration: a filter order saved beyond the four slopes the filters know is clamped to the steepest
export default (context: PluginMigrationContext, box: SchemaBox): void => {
    if (box.name !== "RevampDeviceBox") {return}
    ["lowPass.order", "highPass.order"].forEach(path => {
        const order = context.field(box, path)
        const value = order.getValue()
        if (typeof value === "number") {order.setValue(clamp(value, 0, 3))}
    })
}
