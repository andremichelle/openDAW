// Loading a project resolves its plugin box types before decoding (plans/opendaw-plugins.md, step 4): a plugin that
// loads registers its schemas, a missing one becomes a placeholder of its kind that keeps its place and its bytes.
import {describe, expect, it} from "vitest"
import {asInstanceOf, ByteArrayInput, Option, UUID} from "@opendaw/lib-std"
import {BoxGraph, BoxSchema, Float32Field, Int32Field, PlaceholderBox, PointerField, PointerTypes, SchemaBox, SchemaRegistry} from "@opendaw/lib-box"
import {AudioUnitBox, BoxIO, PluginRefBox} from "@opendaw/studio-boxes"
import {ProjectSkeleton} from "../project/ProjectSkeleton"
import {PluginRefs} from "./PluginRefs"
import {PluginResolver} from "./PluginResolver"
import {DeviceFactory} from "../../../forge-boxes/src/schema/std/DeviceFactory"
import {ParameterPointerRules} from "../../../forge-boxes/src/schema/std/Defaults"

const gainSchema = (name: string): BoxSchema<PointerTypes> => DeviceFactory.createAudioEffect(name, {
    10: {
        type: "float32", name: "gain", pointerRules: ParameterPointerRules,
        value: 0.0, constraints: {min: -24.0, max: 24.0, scaling: "linear"}, unit: "dB"
    }
})

const projectWith = (schema: BoxSchema<PointerTypes>, pluginId: string) => {
    const {boxGraph, mandatoryBoxes: {rootBox, primaryAudioBusBox}} =
        ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
    boxGraph.beginTransaction()
    const unit = AudioUnitBox.create(boxGraph, UUID.generate(), box => {
        box.collection.refer(rootBox.audioUnits)
        box.output.refer(primaryAudioBusBox.input)
        box.index.setValue(1)
    })
    const gain = SchemaBox.create(boxGraph, UUID.generate(), schema)
    asInstanceOf(gain.field("host").unwrap("host"), PointerField).refer(unit.audioEffects)
    asInstanceOf(gain.field("index").unwrap("index"), Int32Field).setValue(0)
    asInstanceOf(gain.field("gain").unwrap("gain"), Float32Field).setValue(-6.0)
    PluginRefs.ensure(boxGraph, rootBox, {boxType: schema.class.name, pluginId, version: "1", kind: "audio-effect"})
    PluginRefs.ensure(boxGraph, rootBox, {boxType: schema.class.name, pluginId, version: "1", kind: "audio-effect"})
    boxGraph.endTransaction()
    return {boxGraph, unit, gain}
}

const decode = (bytes: ArrayBufferLike): BoxGraph<BoxIO.TypeMap> => {
    const graph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
    graph.fromArrayBuffer(bytes)
    return graph
}

describe("PluginResolver", () => {
    it("registers the schemas of a plugin that loads, then the project decodes", async () => {
        const schema = gainSchema("ResolvedGainDeviceBox")
        const {boxGraph, gain} = projectWith(schema, "opendaw.resolved-gain")
        const bytes = boxGraph.toArrayBuffer()
        expect(PluginResolver.refsOf(bytes).length).toBe(1)
        const asked: Array<string> = []
        const missing = await PluginResolver.resolve(bytes, async ref => {
            asked.push(ref.pluginId)
            return Option.wrap([schema])
        })
        expect(asked).toEqual(["opendaw.resolved-gain"])
        expect(missing).toEqual([])
        const loaded = asInstanceOf(decode(bytes).findBox(gain.address.uuid).unwrap("gain"), SchemaBox)
        expect(asInstanceOf(loaded.field("gain").unwrap("gain"), Float32Field).getValue()).toBe(-6.0)
        expect(await PluginResolver.resolve(bytes, async () => Option.None)).toEqual([])
    })

    it("turns a missing plugin into a placeholder that keeps its place and its bytes", async () => {
        const {boxGraph, unit, gain} = projectWith(gainSchema("MissingGainDeviceBox"), "opendaw.missing-gain")
        const bytes = boxGraph.toArrayBuffer()
        const missing = await PluginResolver.resolve(bytes, async () => Option.None)
        expect(missing.map(({boxType}) => boxType)).toEqual(["MissingGainDeviceBox"])
        const graph = decode(bytes)
        const placeholder = asInstanceOf(graph.findBox(gain.address.uuid).unwrap("placeholder"), PlaceholderBox)
        expect(new Int8Array(placeholder.toArrayBuffer())).toEqual(new Int8Array(gain.toArrayBuffer()))
        const effects = asInstanceOf(graph.findBox(unit.address.uuid).unwrap("unit"), AudioUnitBox).audioEffects
        expect(effects.pointerHub.incoming().map(pointer => pointer.box)).toEqual([placeholder])
    })

    it("fails for a box type no plugin is known for", async () => {
        const {boxGraph, mandatoryBoxes: {rootBox}} = ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        boxGraph.beginTransaction()
        SchemaBox.create(boxGraph, UUID.generate(), {
            type: "box", class: {name: "OrphanDeviceBox", fields: {1: {type: "int32", name: "value", constraints: "any", unit: ""}}}
        })
        boxGraph.endTransaction()
        expect(rootBox.plugins.pointerHub.incoming()).toEqual([])
        await expect(PluginResolver.resolve(boxGraph.toArrayBuffer(), async () => Option.None)).rejects.toThrow(/OrphanDeviceBox/)
    })

    it("asks nothing for a project without plugin boxes", async () => {
        const {boxGraph} = ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        expect(await PluginResolver.resolve(boxGraph.toArrayBuffer(), async () => {
            throw new Error("not asked")
        })).toEqual([])
    })

    // a preset or clipboard copy: the unit and its devices, no RootBox, no PluginRefBox
    const partialGraph = (schema: BoxSchema<PointerTypes>) => {
        const {boxGraph, unit, gain} = projectWith(schema, "unused")
        const partial = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        partial.beginTransaction()
        AudioUnitBox.create(partial, unit.address.uuid, box => box.read(new ByteArrayInput(unit.toArrayBuffer())))
        SchemaBox.create(partial, gain.address.uuid, schema, box => box.read(new ByteArrayInput(gain.toArrayBuffer())))
        partial.endTransaction(false)
        expect(boxGraph.boxes().length).toBeGreaterThan(partial.boxes().length)
        return {bytes: partial.toArrayBuffer(), gain}
    }

    it("takes the kind from the host slot when a partial graph carries no ref", () => {
        const {bytes, gain} = partialGraph(gainSchema("PresetGainDeviceBox"))
        expect(PluginResolver.refsOf(bytes)).toEqual([])
        PluginResolver.resolveOffline(bytes)
        expect(PluginResolver.refOf("PresetGainDeviceBox").unwrap("ref").kind).toBe("audio-effect")
        const placeholder = asInstanceOf(decode(bytes).findBox(gain.address.uuid).unwrap("placeholder"), PlaceholderBox)
        expect(placeholder.tags.deviceType).toBe("audio-effect")
    })

    it("lets a plugin load after its box type was a placeholder", async () => {
        const schema = gainSchema("LateGainDeviceBox")
        const {boxGraph, gain} = projectWith(schema, "opendaw.late-gain")
        const bytes = boxGraph.toArrayBuffer()
        PluginResolver.resolveOffline(bytes)
        expect(decode(bytes).findBox(gain.address.uuid).unwrap("first")).toBeInstanceOf(PlaceholderBox)
        expect(await PluginResolver.resolve(bytes, async () => Option.wrap([schema]))).toEqual([])
        expect(SchemaRegistry.find("LateGainDeviceBox").nonEmpty()).toBe(true)
        expect(decode(bytes).findBox(gain.address.uuid).unwrap("second")).toBeInstanceOf(SchemaBox)
    })

    it("records the plugin of copied boxes in the target project", async () => {
        const schema = gainSchema("CopiedGainDeviceBox")
        const project = projectWith(schema, "opendaw.copied-gain")
        await PluginResolver.resolve(project.boxGraph.toArrayBuffer(), async () => Option.wrap([schema]))
        const {bytes} = partialGraph(schema)
        PluginResolver.resolveOffline(bytes)
        const source = decode(bytes)
        const {boxGraph: target, mandatoryBoxes: {rootBox}} = ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        target.beginTransaction()
        PluginRefs.ensureFor(target, source.boxes())
        target.endTransaction()
        const refs = rootBox.plugins.pointerHub.incoming().map(pointer => asInstanceOf(pointer.box, PluginRefBox))
        expect(refs.map(ref => ref.boxType.getValue())).toEqual(["CopiedGainDeviceBox"])
    })
})
