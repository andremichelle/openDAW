import {beforeAll, describe, expect, it} from "vitest"
import {BoxGraph, DeviceFields, EffectDeviceSchemaBox, Field, Float32Field, Int32Field} from "@opendaw/lib-box"
import {asInstanceOf, Option, UUID} from "@opendaw/lib-std"
import {BoxIO, TrackBox, ValueEventBox, ValueEventCollectionBox, ValueRegionBox} from "@opendaw/studio-boxes"
import {PluginDevices} from "./PluginDevices"
import {PluginMigrations} from "./PluginMigrations"
import {installStockMigrations} from "./StockMigrations.test-helper"

// Old descending rate list (17 entries) mapped onto the new ascending one (21 entries, 0 = off).
const OLD_TO_NEW = [20, 19, 16, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1]

const musicalOf = (box: EffectDeviceSchemaBox) => DeviceFields.typed(box, "delayMusical", Float32Field)
const versionOf = (box: EffectDeviceSchemaBox) => DeviceFields.typed(box, "version", Int32Field)

const createDelay = (boxGraph: BoxGraph<BoxIO.TypeMap>, musical: number): EffectDeviceSchemaBox => {
    boxGraph.beginTransaction()
    const box = PluginDevices.createEffect(boxGraph, "DelayDeviceBox", UUID.generate(), box => {
        musicalOf(box).setValue(musical)
        versionOf(box).setValue(0)
    })
    boxGraph.endTransaction()
    return box
}

const automate = (boxGraph: BoxGraph<BoxIO.TypeMap>, target: Field, values: ReadonlyArray<number>) => {
    boxGraph.beginTransaction()
    const track = TrackBox.create(boxGraph, UUID.generate(), box => {box.target.targetAddress = Option.wrap(target.address)})
    const collection = ValueEventCollectionBox.create(boxGraph, UUID.generate())
    ValueRegionBox.create(boxGraph, UUID.generate(), box => {
        box.regions.refer(track.regions)
        box.events.refer(collection.owners)
        box.duration.setValue(3840)
    })
    values.forEach((value, index) => ValueEventBox.create(boxGraph, UUID.generate(), box => {
        box.events.refer(collection.events)
        box.position.setValue(index * 960)
        box.value.setValue(value)
    }))
    boxGraph.endTransaction()
    return collection
}

const eventValues = (collection: ValueEventCollectionBox): Array<number> => collection.events.pointerHub.incoming()
    .map(pointer => asInstanceOf(pointer.box, ValueEventBox))
    .sort((left, right) => left.position.getValue() - right.position.getValue())
    .map(event => event.value.getValue())

// the migration is the Delay plugin's migrate.js, as built by @opendaw/stock-plugins
beforeAll(installStockMigrations)

describe("Delay's migration", () => {
    it("maps the static delay index and bumps the version", () => {
        const boxGraph = new BoxGraph<BoxIO.TypeMap>()
        const delay = createDelay(boxGraph, 9)
        PluginMigrations.migrate(boxGraph)
        expect(musicalOf(delay).getValue()).toBe(OLD_TO_NEW[9])
        expect(versionOf(delay).getValue()).toBe(1)
    })
    it("rewrites the automation of delay-musical (old unit -> old index -> new unit)", () => {
        const boxGraph = new BoxGraph<BoxIO.TypeMap>()
        const delay = createDelay(boxGraph, 9)
        const oldUnits = [0, 3 / 16, 9 / 16, 1]
        const collection = automate(boxGraph, musicalOf(delay), oldUnits)
        PluginMigrations.migrate(boxGraph)
        const expected = oldUnits.map(unit => OLD_TO_NEW[Math.round(unit * 16)] / 20)
        eventValues(collection).forEach((value, index) => expect(value).toBeCloseTo(expected[index], 6))
    })
    it("leaves a version 1 box and its automation alone", () => {
        const boxGraph = new BoxGraph<BoxIO.TypeMap>()
        const delay = createDelay(boxGraph, 9)
        boxGraph.beginTransaction()
        versionOf(delay).setValue(1)
        boxGraph.endTransaction()
        const collection = automate(boxGraph, musicalOf(delay), [0.25])
        PluginMigrations.migrate(boxGraph)
        expect(musicalOf(delay).getValue()).toBe(9)
        expect(eventValues(collection)[0]).toBeCloseTo(0.25, 6)
    })
})
