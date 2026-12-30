// @vitest-environment jsdom

import {describe, expect, it, vi} from "vitest"
import {DefaultObservableValue, Terminable, Terminator, UUID} from "@opendaw/lib-std"
import {Address} from "@opendaw/lib-box"

// Live error 1456: a Playfield without pads, opened on the top octave, showed slots for the keys 128 to 131.
// Picking an instrument there and playing the piano of the device browser threw.

vi.hoisted(() => {
    if (!("AudioWorkletNode" in globalThis)) {Reflect.set(globalThis, "AudioWorkletNode", class {})}
    CSSStyleSheet.prototype.replaceSync = () => {}
    Object.defineProperty(CSSStyleSheet.prototype, "cssRules", {get: () => [{}]})
    Reflect.set(document, "adoptedStyleSheets", [])
})
vi.mock("@/ui/devices/instruments/PlayfieldDeviceEditor/SlotGrid.sass?inline", () => ({default: "component {}"}))
vi.mock("@/ui/devices/instruments/PlayfieldDeviceEditor/Slot", () => ({
    Slot: ({semitone}: {semitone: number}) => {
        const element = document.createElement("div")
        element.setAttribute("data-semitone", String(semitone))
        return element
    }
}))
vi.mock("@/ui/devices/instruments/PlayfieldDeviceEditor/OctaveSelector", () => ({
    OctaveSelector: () => document.createElement("div")
}))
const {SlotGrid} = await import("@/ui/devices/instruments/PlayfieldDeviceEditor/SlotGrid")

const hiddenSlots = (element: Element): ReadonlyArray<string> =>
    Array.from(element.querySelectorAll("[data-semitone].hidden"), slot => slot.getAttribute("data-semitone") ?? "")

describe("SlotGrid", () => {
    it("hides the slots above key 127 of a Playfield without pads", () => {
        const lifecycle = new Terminator()
        const octave = new DefaultObservableValue(10)
        const service = {project: {liveStreamReceiver: {subscribeIntegers: () => Terminable.Empty}}}
        const adapter = {
            audioUnitBoxAdapter: () => ({address: Address.compose(UUID.generate())}),
            cells: {adapters: () => [], catchupAndSubscribe: () => Terminable.Empty, getAdapterByIndex: () => ({unwrapOrNull: () => null})}
        }
        const element = SlotGrid({lifecycle, octave, service: service as any, adapter: adapter as any}) as Element
        expect(hiddenSlots(element)).toEqual(["8", "9", "10", "11"])
        octave.setValue(5)
        expect(hiddenSlots(element)).toEqual([])
        lifecycle.terminate()
    })
})
