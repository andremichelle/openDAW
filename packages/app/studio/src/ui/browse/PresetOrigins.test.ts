import {describe, expect, it, vi} from "vitest"
import {Exec, UUID} from "@opendaw/lib-std"
import {ProjectSkeleton} from "@opendaw/studio-adapters"
import {WerkstattDeviceBox} from "@opendaw/studio-boxes"
import type {PresetMeta} from "@opendaw/studio-core"
import {PresetOrigins} from "./PresetOrigins"

vi.hoisted(() => {
    if (Reflect.get(globalThis, "AudioWorkletNode") === undefined) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
})

const uuids = Array.from({length: 3}, () => UUID.toString(UUID.generate()))
const meta = (uuid: UUID.String, name: string, category: "audio-effect" | "audio-effect-chain" = "audio-effect"): PresetMeta =>
    ({uuid, name, category, device: "Werkstatt", description: "Wide.", tags: ["pad"], created: 0, modified: 0}) as PresetMeta

describe("PresetOrigins", () => {
    const [first, second, chain] = uuids
    const mine = [meta(first, "First"), meta(second, "Second"), meta(chain, "Chain", "audio-effect-chain")]
    const single = ({category}: PresetMeta) => category === "audio-effect"
    const {boxGraph, mandatoryBoxes: {primaryAudioUnitBox}} = ProjectSkeleton.empty({createDefaultUser: false, createOutputMaximizer: false})
    const modify = (edit: Exec): void => {
        boxGraph.beginTransaction()
        edit()
        boxGraph.endTransaction()
    }
    const place = (uuid: UUID.String, source: "user" | "community"): WerkstattDeviceBox => {
        const id = UUID.generate()
        PresetOrigins.placing(boxGraph, {uuid, source}, () => modify(() =>
            WerkstattDeviceBox.create(boxGraph, id, box => box.host.refer(primaryAudioUnitBox.audioEffects))))
        return boxGraph.findBox<WerkstattDeviceBox>(id).unwrap()
    }
    const nameOf = (box: WerkstattDeviceBox, presets = mine) => PresetOrigins.find(box, presets, single)?.name

    it("knows the user's preset a device was loaded with, and leaves the devices beside it alone", () => {
        const beside = place(second, "user")
        const box = place(first, "user")
        expect(PresetOrigins.find(box, mine, single)).toMatchObject({name: "First", description: "Wide.", tags: ["pad"]})
        expect(nameOf(beside)).toBe("Second")
    })
    it("has the name of today, and nothing of a deleted one", () => {
        const box = place(first, "user")
        expect(nameOf(box, [meta(first, "Renamed")])).toBe("Renamed")
        expect(nameOf(box, [])).toBeUndefined()
    })
    it("takes nothing from a shared preset, nor from one of another kind", () => {
        expect(nameOf(place(first, "community"))).toBeUndefined()
        expect(nameOf(place(chain, "user"))).toBeUndefined()
    })
    it("goes with the last save, a chain saved meanwhile does not hide it", () => {
        const box = place(first, "user")
        PresetOrigins.save(box, mine[1])
        PresetOrigins.save(box, mine[2])
        expect(nameOf(box)).toBe("Second")
        PresetOrigins.clear(box)
        expect(nameOf(box)).toBeUndefined()
    })
})
