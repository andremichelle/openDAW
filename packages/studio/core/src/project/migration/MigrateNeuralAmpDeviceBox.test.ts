import {describe, expect, it} from "vitest"
import {BoxGraph, DeviceFields, EffectDeviceSchemaBox, PointerField, StringField} from "@opendaw/lib-box"
import {asInstanceOf, UUID} from "@opendaw/lib-std"
import {BoxIO, NeuralAmpModelBox} from "@opendaw/studio-boxes"
import {PluginDevices} from "@opendaw/studio-adapters"
import {migrateNeuralAmpDeviceBox} from "./MigrateNeuralAmpDeviceBox"

// a decoded legacy amp: its deprecated inline model as read from the file
const createAmp = (graph: BoxGraph<BoxIO.TypeMap>, json: string): EffectDeviceSchemaBox => {
    graph.beginTransaction()
    const box = PluginDevices.createEffect(graph, "NeuralAmpDeviceBox", UUID.generate(),
        box => DeviceFields.typed(box, "modelJson", StringField).writeDeprecated(json))
    graph.endTransaction()
    return box
}
const modelOf = (box: EffectDeviceSchemaBox) => DeviceFields.typed(box, "model", PointerField)

describe("migrateNeuralAmpDeviceBox", () => {
    it("moves an inline model into a content-addressed model box", async () => {
        const graph = new BoxGraph<BoxIO.TypeMap>()
        const amp = createAmp(graph, `{"version":"0.5.0"}`)
        await migrateNeuralAmpDeviceBox(graph, amp)
        const model = asInstanceOf(modelOf(amp).targetVertex.unwrap("model").box, NeuralAmpModelBox)
        expect(model.model.getValue()).toBe(`{"version":"0.5.0"}`)
        expect(model.label.getValue()).toBe("Imported Model")
        expect(UUID.equals(model.address.uuid, await UUID.sha256(new TextEncoder().encode(`{"version":"0.5.0"}`).buffer))).toBe(true)
    })
    it("lets two amps with the same model share one model box", async () => {
        const graph = new BoxGraph<BoxIO.TypeMap>()
        const first = createAmp(graph, `{"a":1}`)
        const second = createAmp(graph, `{"a":1}`)
        await migrateNeuralAmpDeviceBox(graph, first)
        await migrateNeuralAmpDeviceBox(graph, second)
        expect(modelOf(first).targetVertex.unwrap("first").box).toBe(modelOf(second).targetVertex.unwrap("second").box)
        expect(graph.boxes().filter(box => box instanceof NeuralAmpModelBox).length).toBe(1)
    })
    it("leaves an amp without an inline model alone", async () => {
        const graph = new BoxGraph<BoxIO.TypeMap>()
        const amp = createAmp(graph, "")
        await migrateNeuralAmpDeviceBox(graph, amp)
        expect(modelOf(amp).targetVertex.isEmpty()).toBe(true)
        expect(graph.boxes().length).toBe(1)
    })
})
