// @vitest-environment jsdom

import {beforeAll, describe, expect, it, vi} from "vitest"
import {Option} from "@opendaw/lib-std"
import {IconSymbol} from "@opendaw/studio-enums"
import type {DeviceEntry} from "./DeviceCatalog"
import {DeviceRows} from "./DeviceRows"

const entry = (overrides: Partial<DeviceEntry> = {}): DeviceEntry => ({
    key: "community-script:5", kind: "community-script", local: false, name: "Chord-Bass", brief: "", caption: "", description: "",
    icon: IconSymbol.Code, iconUrl: Option.None, deviceKey: "Spielwerk", facts: [], tags: [], preset: Option.None,
    bundle: Option.None, download: Option.None, prepare: () => Promise.reject(new Error("not used")), ...overrides
})

describe("DeviceRows", () => {
    const create = vi.fn(({name}: DeviceEntry) => {
        const element = document.createElement("div")
        element.textContent = name
        return element
    })
    beforeAll(() => {create.mockClear()})

    it("keeps the row of a refreshed entry, but answers with the new entry", () => {
        const rows = new DeviceRows(create)
        const last = entry()
        const fresh = entry({description: "version 2"})
        const element = rows.update(last)
        expect(rows.update(fresh)).toBe(element)
        expect(rows.entryOf(last.key).unwrap()).toBe(fresh)
    })

    it("makes a new row when it looks different", () => {
        const rows = new DeviceRows(create)
        const element = rows.update(entry())
        const renamed = rows.update(entry({name: "Chord-Bass 2"}))
        expect(renamed).not.toBe(element)
        expect(renamed.textContent).toBe("Chord-Bass 2")
        expect(rows.update(entry({name: "Chord-Bass 2", iconUrl: Option.wrap("/a.svg")}))).not.toBe(renamed)
    })

    it("does not go back to an older entry when only the element is asked for", () => {
        const rows = new DeviceRows(create)
        const last = entry()
        const fresh = entry({name: "Chord-Bass 2"})
        rows.update(last)
        const element = rows.update(fresh)
        expect(rows.elementOf(last)).toBe(element)
        expect(rows.entryOf(last.key).unwrap()).toBe(fresh)
    })
})
