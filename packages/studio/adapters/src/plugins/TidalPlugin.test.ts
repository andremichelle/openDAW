import {beforeAll, describe, expect, it} from "vitest"
import {BoxGraph, DeviceFields, Float32Field} from "@opendaw/lib-box"
import {UUID} from "@opendaw/lib-std"
import {BoxIO} from "@opendaw/studio-boxes"
import {PluginDevices} from "./PluginDevices"
import {PluginMigrations} from "./PluginMigrations"
import {installStockMigrations} from "./StockMigrations.test-helper"

// error 1374: a script wrote a Tidal rate of 0.5, the device editor failed to open with "Could not find index for 0.5"
const rateAfterMigration = (rate: number): number => {
    const graph = new BoxGraph<BoxIO.TypeMap>()
    graph.beginTransaction()
    const tidal = PluginDevices.createEffect(graph, "TidalDeviceBox", UUID.generate(),
        box => DeviceFields.typed(box, "rate", Float32Field).setValue(rate))
    graph.endTransaction()
    PluginMigrations.migrate(graph)
    return DeviceFields.typed(tidal, "rate", Float32Field).getValue()
}

// the migration is the Tidal plugin's migrate.js, as built by @opendaw/stock-plugins
beforeAll(installStockMigrations)

describe("Tidal's migration", () => {
    it("truncates a rate between two steps, as the engine plays it", () => {
        expect(rateAfterMigration(0.5)).toBe(0)
        expect(rateAfterMigration(2.75)).toBe(2)
    })
    it("leaves a rate on a step untouched", () => {
        expect(rateAfterMigration(3)).toBe(3)
        expect(rateAfterMigration(16)).toBe(16)
    })
    it("puts a rate beyond the steps on the last step", () => {
        expect(rateAfterMigration(40)).toBe(16)
    })
})
