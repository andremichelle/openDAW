// Plugin boxes in a project: a schema registered at runtime is created through BoxIO like any generated box, joins an
// audio effect chain, and survives saving and loading the project (plans/opendaw-plugins.md, step 3).
import {describe, expect, it} from "vitest"
import {asInstanceOf, Option, UUID} from "@opendaw/lib-std"
import {BoxGraph, BoxSchema, Float32Field, PointerField, PointerTypes, SchemaBox, SchemaRegistry} from "@opendaw/lib-box"
import {AudioUnitBox, BoxIO} from "@opendaw/studio-boxes"
import {Pointers} from "@opendaw/studio-enums"
import {ProjectSkeleton} from "../project/ProjectSkeleton"
import {DeviceFactory} from "../../../forge-boxes/src/schema/std/DeviceFactory"
import {ParameterPointerRules} from "../../../forge-boxes/src/schema/std/Defaults"

const TestGain: BoxSchema<PointerTypes> = DeviceFactory.createAudioEffect("TestGainDeviceBox", {
    10: {
        type: "float32", name: "gain", pointerRules: ParameterPointerRules,
        value: 0.0, constraints: {min: -24.0, max: 24.0, scaling: "linear"}, unit: "dB"
    }
})

describe("SchemaRegistry", () => {
    it("creates a registered box through BoxIO and keeps it through save and load", () => {
        SchemaRegistry.register(TestGain)
        const {boxGraph, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
            ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        const uuid = UUID.generate()
        boxGraph.beginTransaction()
        const unit = AudioUnitBox.create(boxGraph, UUID.generate(), box => {
            box.collection.refer(rootBox.audioUnits)
            box.output.refer(primaryAudioBusBox.input)
            box.index.setValue(1)
        })
        // a runtime box name is no key of the generated type map yet
        const gain = asInstanceOf(BoxIO.create("TestGainDeviceBox" as keyof BoxIO.TypeMap, boxGraph, uuid), SchemaBox)
        asInstanceOf(gain.field("host").unwrap("host"), PointerField).refer(unit.audioEffects)
        asInstanceOf(gain.field("gain").unwrap("gain"), Float32Field).setValue(-6.0)
        boxGraph.endTransaction()
        expect(unit.audioEffects.pointerHub.incoming().map(pointer => pointer.box)).toEqual([gain])
        const loaded = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        loaded.fromArrayBuffer(boxGraph.toArrayBuffer())
        const reloaded = asInstanceOf(loaded.findBox(uuid).unwrap("reloaded"), SchemaBox)
        expect(asInstanceOf(reloaded.field("gain").unwrap("gain"), Float32Field).getValue()).toBe(-6.0)
        expect(loaded.findBox(unit.address.uuid).unwrap("unit").pointerHub.incoming().length).toBeGreaterThan(0)
        expect(loaded.checksum()).toEqual(boxGraph.checksum())
    })

    it("refuses another schema under a registered name", () => {
        SchemaRegistry.register(TestGain)
        const other = DeviceFactory.createAudioEffect("TestGainDeviceBox", {
            10: {type: "int32", name: "gain", value: 0, constraints: "any", unit: ""}
        })
        expect(() => SchemaRegistry.register(other)).toThrow()
    })

    it("panics for a name nobody registered", () => {
        const graph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        graph.beginTransaction()
        expect(() => BoxIO.create("NobodyDeviceBox" as keyof BoxIO.TypeMap, graph, UUID.generate())).toThrow(/Unknown box class/)
    })
})
