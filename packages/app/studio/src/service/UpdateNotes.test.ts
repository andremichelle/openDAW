import {describe, expect, it} from "vitest"
import {OdplugIndex} from "@/opendaw-api/OdplugIndex"
import {UpdateNotes} from "@/service/UpdateNotes"

describe("UpdateNotes", () => {
    const measured: UpdateNotes["measured"] = [
        {uuid: "same", status: "same", reason: ""}, {uuid: "other", status: "different", reason: "differs by -33 dB"},
        {uuid: "broken", status: "broken", reason: "it is silent"}
    ]
    const notes = (compatible: UpdateNotes["compatible"]): UpdateNotes => ({compatible, measured})

    it("moves projects unasked only where the author's word and the measurement agree", () => {
        expect(["same", "other", "broken", "unknown"].map(build => UpdateNotes.isSameSound(notes(true), build))).toEqual([true, false, false, false])
        expect([false, null].map(compatible => UpdateNotes.isSameSound(notes(compatible), "same"))).toEqual([false, false])
        expect(["same", "other", "broken", "unknown"].map(build => UpdateNotes.isBroken(notes(true), build))).toEqual([false, false, true, false])
    })
    const Same = "The openDAW Community measured the same sound."
    const Other = "The openDAW Community measured a different sound (differs by -33 dB)."
    const Unknown = "The openDAW Community has not measured its sound."
    it("says the author's word and the measurement, each for itself", () => {
        const builds = [["same", Same], ["other", Other], ["unknown", Unknown]]
        for (const [build, words] of builds) {
            expect(UpdateNotes.describe(notes(true), [build])).toEqual(["Its author says it is backwards compatible.", words])
            expect(UpdateNotes.describe(notes(false), [build])).toEqual(["Its author says it is not backwards compatible.", words])
            expect(UpdateNotes.describe(notes(null), [build])).toEqual([words])
        }
    })
    it("says the worst for several builds, and measured only when all are", () => {
        expect(UpdateNotes.describe(notes(null), ["same", "other"])).toEqual([Other])
        expect(UpdateNotes.describe(notes(null), ["same", "unknown"])).toEqual([Unknown])
    })
    it("reads a list from before updates were described", () => {
        const [entry] = OdplugIndex.schema.parse({version: 1, plugins: [
            {uuid: "00000000-0000-4000-8000-000000000000", id: "a.b", name: "B", version: "1", kind: "instrument", size: 1}]}).plugins
        expect([entry.compatible, entry.measured, entry.changes]).toEqual([null, [], ""])
    })
})
