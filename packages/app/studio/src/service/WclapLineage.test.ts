import {describe, expect, it, vi} from "vitest"

vi.hoisted(() => {if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}})

import {WclapLineage} from "./WclapLineage"

describe("WclapLineage", () => {
    const entry = {uuid: "d", supersedes: ["a", "b", "c"]}

    it("knows a removed plugin by a deleted build after the newest one here, however many were published since", () => {
        expect(WclapLineage.isRemoved(entry, ["a"], {b: 1})).toBe(true)
        expect(WclapLineage.isRemoved({uuid: "b", supersedes: ["a"]}, ["a"], {b: 1})).toBe(true)
        expect(WclapLineage.isRemoved(entry, ["b"], {a: 1})).toBe(false)
        expect(WclapLineage.isRemoved(entry, ["b"], {})).toBe(false)
    })
    it("tells the builds that are here for projects alone", () => {
        expect(WclapLineage.keptForProjects(entry, ["a", "c"], {})).toEqual(["a", "b"])
        expect(WclapLineage.keptForProjects(entry, ["a"], {c: 1})).toContain("a")
        expect(WclapLineage.keptForProjects(entry, ["a"], {})).toEqual([])
        expect(WclapLineage.keptForProjects(entry, [], {})).toEqual([])
    })
    it("finds what is older than a build the catalogue replaced", () => {
        expect(WclapLineage.olderThan([entry, {uuid: "x", supersedes: ["y"]}], "c")).toEqual(["a", "b"])
        expect(WclapLineage.olderThan([entry], "d")).toEqual(["a", "b", "c"])
        expect(WclapLineage.olderThan([entry], "z")).toEqual([])
    })
})
