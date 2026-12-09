import {describe, expect, it} from "vitest"
import {UUID} from "@opendaw/lib-std"
import {PPQN} from "@opendaw/lib-dsp"
import {GrooveRandomBox, GrooveShuffleBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton} from "@opendaw/studio-adapters"
import {migrateGrooveDuration} from "./MigrateGrooveDuration"

// error 1374: a script wrote a groove duration between the listed ones, the editor failed to open (Tidal's rate: its plugin)
describe("migrate values between the steps of a parameter", () => {
    const createSkeleton = () => {
        const skeleton = ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        const {boxGraph, mandatoryBoxes: {rootBox}} = skeleton
        return {boxGraph, rootBox}
    }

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
