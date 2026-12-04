import {describe, expect, it} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {PPQN} from "@opendaw/lib-dsp"
import {AudioUnitBox, GrooveRandomBox, GrooveShuffleBox, TidalDeviceBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton} from "@opendaw/studio-adapters"
import {migrateTidalDeviceBox} from "./MigrateTidalDeviceBox"
import {migrateGrooveDuration} from "./MigrateGrooveDuration"

// error 1374: a script wrote a Tidal rate of 0.5, the device editor failed to open with "Could not find index for 0.5"
describe("migrate values between the steps of a parameter", () => {
    const createSkeleton = () => {
        const skeleton = ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        const {boxGraph, mandatoryBoxes: {rootBox, primaryAudioBusBox}} = skeleton
        boxGraph.beginTransaction()
        const unit = AudioUnitBox.create(boxGraph, UUID.generate(), box => {
            box.collection.refer(rootBox.audioUnits)
            box.output.refer(primaryAudioBusBox.input)
            box.index.setValue(1)
        })
        boxGraph.endTransaction()
        return {boxGraph, unit, rootBox}
    }
    const tidalWithRate = (rate: number) => {
        const {boxGraph, unit} = createSkeleton()
        boxGraph.beginTransaction()
        const tidal = TidalDeviceBox.create(boxGraph, UUID.generate(), box => {
            box.host.refer(unit.audioEffects)
            box.rate.setValue(rate)
        })
        boxGraph.endTransaction()
        migrateTidalDeviceBox(boxGraph, tidal)
        return tidal.rate.getValue()
    }

    it("truncates a Tidal rate between two steps, as the engine plays it", () => {
        expect(tidalWithRate(0.5)).toBe(0)
        expect(tidalWithRate(2.75)).toBe(2)
    })
    it("leaves a Tidal rate on a step untouched", () => {
        expect(tidalWithRate(3)).toBe(3)
        expect(tidalWithRate(16)).toBe(16)
    })
    it("puts a Tidal rate beyond the steps on the last step", () => {
        expect(tidalWithRate(40)).toBe(16)
    })

    const grooveWithDuration = (duration: number) => {
        const {boxGraph, rootBox} = createSkeleton()
        boxGraph.beginTransaction()
        const shuffle = GrooveShuffleBox.create(boxGraph, UUID.generate(), box => {
            box.collection.refer(rootBox.grooves)
            box.duration.setValue(duration)
        })
        const random = GrooveRandomBox.create(boxGraph, UUID.generate(), box => {
            box.collection.refer(rootBox.grooves)
            box.duration.setValue(duration)
        })
        boxGraph.endTransaction()
        migrateGrooveDuration(boxGraph, shuffle)
        migrateGrooveDuration(boxGraph, random)
        return [shuffle.duration.getValue(), random.duration.getValue()]
    }

    it("moves a groove duration between the listed ones to the nearest", () => {
        expect(grooveWithDuration(500)).toEqual([480, 480])
        expect(grooveWithDuration(PPQN.Bar * 100)).toEqual([PPQN.Bar * 16, PPQN.Bar * 16])
    })
    it("leaves a listed groove duration untouched", () => {
        expect(grooveWithDuration(PPQN.Quarter)).toEqual([PPQN.Quarter, PPQN.Quarter])
    })
})
