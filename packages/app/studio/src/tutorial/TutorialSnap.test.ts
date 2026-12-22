import {beforeAll, describe, expect, it, vi} from "vitest"
import {PPQN} from "@opendaw/lib-dsp"

// studio-core extends browser classes when it loads
const load = async () => {
    vi.stubGlobal("AudioWorkletNode", class {})
    const [{TimelineRange}, {Snapping}, {TutorialSnap}] = await Promise.all([
        import("@opendaw/studio-core"), import("@/ui/timeline/Snapping"), import("./TutorialSnap")])
    return {TimelineRange, Snapping, TutorialSnap}
}

describe("TutorialSnap", () => {
    let modules: Awaited<ReturnType<typeof load>>
    beforeAll(async () => {modules = await load()})

    const create = (unit: string) => {
        const snapping = new modules.Snapping(new modules.TimelineRange())
        snapping.index = snapping.units.findIndex(({name}) => name === unit)
        return snapping
    }

    it("names a value that fits the position and the length", () => {
        const {choiceOf} = modules.TutorialSnap
        const snapping = create("Bar")
        expect(choiceOf(snapping, 0, PPQN.Quarter)).toBe("1/4")
        expect(choiceOf(snapping, 240, PPQN.Quarter)).toBe("1/16")
        expect(choiceOf(snapping, 0, 720)).toBe("1/16")
        expect(choiceOf(snapping, 0, 320)).toBe("1/8T")
        expect(choiceOf(snapping, 0, PPQN.Bar)).toBe("1/2")
        expect(choiceOf(snapping, 0, 360)).toBe("1/32")
        expect(choiceOf(snapping, 0, 77)).toBe("Off")
    })

    it("accepts every value it names, so the hint goes away", () => {
        const {choiceOf, isUseful} = modules.TutorialSnap
        const lengths = [1, 30, 60, 77, 80, 120, 160, 240, 320, 360, 480, 640, 720, 960, 1440, 1920, 2880, 3360, 3840]
        const positions = [0, 30, 77, 120, 160, 240, 320, 480, 720, 960, 1680, 3360, 3840, 3840 + 240]
        positions.forEach(position => lengths.forEach(length => {
            const choice = choiceOf(create("Bar"), position, length)
            expect(create(choice).units.some(({name}) => name === choice)).toBe(true)
            expect(isUseful(create(choice), position, length), `${position} ${length} ${choice}`).toBe(true)
        }))
    })

    it("refuses a value that misses the position or is needlessly fine", () => {
        const {isUseful} = modules.TutorialSnap
        expect(isUseful(create("1/4"), 240, PPQN.Quarter)).toBe(false)
        expect(isUseful(create("1/64"), 0, PPQN.Quarter)).toBe(false)
        expect(isUseful(create("1/16"), 0, PPQN.Quarter)).toBe(true)
    })
})
