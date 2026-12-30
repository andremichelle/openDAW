// Loading a project resolves its plugin box types before decoding (plans/opendaw-plugins.md, step 4 and decision 13):
// the box type name says the plugin (`<plugin id>:<box name>`, stock names through the catalogue), the host slot says
// the kind. A plugin that loads registers its schemas, a missing one becomes a placeholder of its kind that keeps its
// place and its bytes. A project records nothing about its plugins.
import {describe, expect, it} from "vitest"
import {asInstanceOf, ByteArrayInput, Option, UUID} from "@opendaw/lib-std"
import {Address, BoxGraph, BoxSchema, Float32Field, Int32Field, PlaceholderBox, PointerField, PointerTypes, SchemaBox, SchemaRegistry} from "@opendaw/lib-box"
import {AudioUnitBox, BoxIO} from "@opendaw/studio-boxes"
import {ProjectSkeleton} from "../project/ProjectSkeleton"
import {PluginBindings} from "./PluginBindings"
import {PluginCatalogue} from "./PluginCatalogue"
import {PluginManifest} from "./PluginManifest"
import {PluginResolver} from "./PluginResolver"
import {DeviceFactory} from "../../../forge-boxes/src/schema/std/DeviceFactory"
import {ParameterPointerRules} from "../../../forge-boxes/src/schema/std/Defaults"

const gainSchema = (name: string): BoxSchema<PointerTypes> => DeviceFactory.createAudioEffect(name, {
    10: {
        type: "float32", name: "gain", pointerRules: ParameterPointerRules,
        value: 0.0, constraints: {min: -24.0, max: 24.0, scaling: "linear"}, unit: "dB"
    }
})

const projectWith = (schema: BoxSchema<PointerTypes>) => {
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
    boxGraph.endTransaction()
    return {boxGraph, unit, gain}
}

const decode = (bytes: ArrayBufferLike): BoxGraph<BoxIO.TypeMap> => {
    const graph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
    graph.fromArrayBuffer(bytes)
    return graph
}

describe("resolveOffline for a caller that decodes the bytes it passed", () => {
    it("knows the names without a build, bound to a version or not", () => {
        const [bound, unbound] = ["acme.sdk.bound:DeviceBox", "acme.sdk.unbound:DeviceBox"]
        const build = UUID.toString(UUID.generate())
        const graphs = [bound, unbound].map(name => projectWith(gainSchema(name)))
        PluginBindings.bind("acme.sdk.bound", build)
        SchemaRegistry.register(gainSchema(`${bound}:${build}`))
        graphs.forEach(({boxGraph, gain}) => {
            const bytes = boxGraph.toArrayBuffer()
            PluginResolver.resolveOffline(bytes)
            expect(decode(bytes).findBox(gain.address.uuid).unwrap("device").name).toBe(gain.name)
        })
    })
})

// the storage and the script worker of the studio install no loader, they have to read the names a project says
describe("a version that is not installed beside another one that is", () => {
    const [present, missing] = [UUID.toString(UUID.generate()), UUID.toString(UUID.generate())]
    const nameOf = (build: string) => `acme.exact:DeviceBox:${build}`
    const manifest: PluginManifest = {
        id: "acme.exact", key: "acme.exact", version: "2.0.0", kind: "audio-effect", name: "Exact", icon: "Flask", brief: "b", description: "d",
        manual: "m", tags: [], boxType: nameOf(present), module: "dsp.wasm", build: UUID.asString(present), schema: gainSchema(nameOf(present))
    }

    it("keeps its name unless the realm takes the installed one for it", () => {
        SchemaRegistry.register(gainSchema(nameOf(present)))
        PluginCatalogue.add(manifest, {})
        expect(PluginResolver.nameHere(nameOf(missing))).toBe(nameOf(missing))
        PluginResolver.install(PluginResolver.NoPlugins)
        expect(PluginResolver.nameHere(nameOf(missing))).toBe(nameOf(present))
        PluginResolver.install(PluginResolver.NoPlugins, true)
        expect(PluginResolver.nameHere(nameOf(missing))).toBe(nameOf(missing))
        expect(PluginResolver.nameHere("FoldDeviceBox")).toBe("FoldDeviceBox")
    })
})

const LANE_POINTER = 9001

// a plugin with a device and its own lane box that points into the device
const lanesPlugin = (id: string) => {
    const device = DeviceFactory.createAudioEffect(`${id}:LanesDeviceBox`, {
        10: {
            type: "float32", name: "gain", pointerRules: ParameterPointerRules,
            value: 0.0, constraints: {min: -24.0, max: 24.0, scaling: "linear"}, unit: "dB"
        },
        11: {type: "field", name: "lanes", pointerRules: {accepts: [LANE_POINTER], mandatory: false}}
    })
    const lane: BoxSchema<PointerTypes> = {
        type: "box", class: {name: `${id}:LaneBox`, fields: {
            1: {type: "pointer", name: "device", pointerType: LANE_POINTER, mandatory: true},
            2: {type: "int32", name: "note", constraints: {min: 0, max: 127}, unit: "", value: 60}
        }}
    }
    return {device, lane}
}

const projectWithLane = (device: BoxSchema<PointerTypes>, lane: BoxSchema<PointerTypes>) => {
    const {boxGraph, unit, gain} = projectWith(device)
    boxGraph.beginTransaction()
    const laneBox = SchemaBox.create(boxGraph, UUID.generate(), lane)
    asInstanceOf(laneBox.field("device").unwrap("device"), PointerField).refer(gain.field("lanes").unwrap("lanes"))
    asInstanceOf(laneBox.field("note").unwrap("note"), Int32Field).setValue(64)
    boxGraph.endTransaction()
    return {boxGraph, unit, gain, laneBox}
}

describe("PluginResolver", () => {
    it("registers the schemas of a plugin that loads, then the project decodes", async () => {
        const schema = gainSchema("opendaw.resolved-gain:GainDeviceBox")
        const {boxGraph, gain} = projectWith(schema)
        const bytes = boxGraph.toArrayBuffer()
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
        const {boxGraph, unit, gain} = projectWith(gainSchema("opendaw.missing-gain:GainDeviceBox"))
        const bytes = boxGraph.toArrayBuffer()
        const missing = await PluginResolver.resolve(bytes, async () => Option.None)
        expect(missing).toEqual([{boxType: "opendaw.missing-gain:GainDeviceBox", pluginId: "opendaw.missing-gain", kind: "audio-effect"}])
        const graph = decode(bytes)
        const placeholder = asInstanceOf(graph.findBox(gain.address.uuid).unwrap("placeholder"), PlaceholderBox)
        expect(new Int8Array(placeholder.toArrayBuffer())).toEqual(new Int8Array(gain.toArrayBuffer()))
        const effects = asInstanceOf(graph.findBox(unit.address.uuid).unwrap("unit"), AudioUnitBox).audioEffects
        expect(effects.pointerHub.incoming().map(pointer => pointer.box)).toEqual([placeholder])
    })

    it("fails for a box type no plugin is known for", async () => {
        const {boxGraph} = ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        boxGraph.beginTransaction()
        SchemaBox.create(boxGraph, UUID.generate(), {
            type: "box", class: {name: "OrphanDeviceBox", fields: {1: {type: "int32", name: "value", constraints: "any", unit: ""}}}
        })
        boxGraph.endTransaction()
        await expect(PluginResolver.resolve(boxGraph.toArrayBuffer(), async () => Option.None)).rejects.toThrow(/OrphanDeviceBox/)
    })

    it("asks nothing for a project without plugin boxes", async () => {
        const {boxGraph} = ProjectSkeleton.empty({createOutputMaximizer: false, createDefaultUser: false})
        expect(await PluginResolver.resolve(boxGraph.toArrayBuffer(), async () => {
            throw new Error("not asked")
        })).toEqual([])
    })

    // a preset or clipboard copy: the unit and its devices, no RootBox
    const partialGraph = (schema: BoxSchema<PointerTypes>) => {
        const {boxGraph, unit, gain} = projectWith(schema)
        const partial = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        partial.beginTransaction()
        AudioUnitBox.create(partial, unit.address.uuid, box => box.read(new ByteArrayInput(unit.toArrayBuffer())))
        SchemaBox.create(partial, gain.address.uuid, schema, box => box.read(new ByteArrayInput(gain.toArrayBuffer())))
        partial.endTransaction(false)
        expect(boxGraph.boxes().length).toBeGreaterThan(partial.boxes().length)
        return {bytes: partial.toArrayBuffer(), gain}
    }

    it("takes the kind from the host slot in a partial graph", () => {
        const {bytes, gain} = partialGraph(gainSchema("opendaw.preset-gain:GainDeviceBox"))
        PluginResolver.resolveOffline(bytes)
        expect(PluginResolver.refOf("opendaw.preset-gain:GainDeviceBox").unwrap("ref").kind).toBe("audio-effect")
        const placeholder = asInstanceOf(decode(bytes).findBox(gain.address.uuid).unwrap("placeholder"), PlaceholderBox)
        expect(placeholder.tags.deviceType).toBe("audio-effect")
    })

    it("lets a plugin load after its box type was a placeholder", async () => {
        const schema = gainSchema("opendaw.late-gain:GainDeviceBox")
        const {boxGraph, gain} = projectWith(schema)
        const bytes = boxGraph.toArrayBuffer()
        PluginResolver.resolveOffline(bytes)
        expect(decode(bytes).findBox(gain.address.uuid).unwrap("first")).toBeInstanceOf(PlaceholderBox)
        expect(await PluginResolver.resolve(bytes, async () => Option.wrap([schema]))).toEqual([])
        expect(SchemaRegistry.find("opendaw.late-gain:GainDeviceBox").nonEmpty()).toBe(true)
        expect(decode(bytes).findBox(gain.address.uuid).unwrap("second")).toBeInstanceOf(SchemaBox)
    })

    it("makes a placeholder without asking when the name says no plugin", async () => {
        const {boxGraph, gain} = projectWith(gainSchema("UnnamedGainDeviceBox"))
        const bytes = boxGraph.toArrayBuffer()
        const missing = await PluginResolver.resolve(bytes, async () => {throw new Error("not asked")})
        expect(missing).toEqual([{boxType: "UnnamedGainDeviceBox", pluginId: "", kind: "audio-effect"}])
        expect(decode(bytes).findBox(gain.address.uuid).unwrap("placeholder")).toBeInstanceOf(PlaceholderBox)
    })

    it("reads the plugin from a box type name", () => {
        expect(PluginResolver.pluginIdOf("FoldDeviceBox")).toBe("opendaw.fold")
        expect(PluginResolver.pluginIdOf("acme.chorus:ChorusDeviceBox")).toBe("acme.chorus")
        expect(PluginResolver.pluginIdOf("PlainDeviceBox")).toBe("")
        expect(PluginResolver.refOf("FoldDeviceBox").unwrap("fold"))
            .toEqual({boxType: "FoldDeviceBox", pluginId: "opendaw.fold", kind: "audio-effect"})
        expect(PluginResolver.refOf("NoSuchDeviceBox").isEmpty()).toBe(true)
    })

    it("finds no kind for a host type that is not a generated box", () => {
        expect(PluginResolver.kindOfHost("acme.chorus:ChorusDeviceBox", Address.compose(UUID.generate(), 1)).isEmpty()).toBe(true)
    })
    it("loads a plugin once for its device and its own boxes", async () => {
        const {device, lane} = lanesPlugin("acme.lanes-loaded")
        const {boxGraph} = projectWithLane(device, lane)
        const asked: Array<PluginResolver.Ref> = []
        const missing = await PluginResolver.resolve(boxGraph.toArrayBuffer(), async ref => {
            asked.push(ref)
            return Option.wrap([device, lane])
        })
        expect(missing).toEqual([])
        expect(asked.map(({pluginId}) => pluginId)).toEqual(["acme.lanes-loaded"])
        expect(decode(boxGraph.toArrayBuffer()).boxes().some(box => box.name === lane.class.name)).toBe(true)
    })
    it("keeps the own boxes of a missing plugin as placeholders that save back the same bytes", async () => {
        const {device, lane} = lanesPlugin("acme.lanes-missing")
        const {boxGraph, laneBox} = projectWithLane(device, lane)
        const bytes = boxGraph.toArrayBuffer()
        const missing = await PluginResolver.resolve(bytes, PluginResolver.NoPlugins)
        expect(missing.map(({boxType, kind}) => [boxType, kind]).sort()).toEqual([
            [device.class.name, "audio-effect"], [lane.class.name, "box"]].sort())
        const decoded = decode(bytes)
        expect(decoded.boxes().filter(box => box instanceof PlaceholderBox).length).toBe(2)
        const placeholder = asInstanceOf(decoded.findBox(laneBox.address.uuid).unwrap("lane"), PlaceholderBox)
        expect(new Int8Array(placeholder.toArrayBuffer())).toEqual(new Int8Array(laneBox.toArrayBuffer()))
    })
    it("keeps a box type a loaded plugin no longer declares as a placeholder", async () => {
        const {device, lane} = lanesPlugin("acme.lanes-dropped")
        const {boxGraph} = projectWithLane(device, lane)
        const missing = await PluginResolver.resolve(boxGraph.toArrayBuffer(), async () => Option.wrap([device]))
        expect(missing.map(({boxType}) => boxType)).toEqual([lane.class.name])
        expect(decode(boxGraph.toArrayBuffer()).boxes().some(box => box.name === lane.class.name)).toBe(true)
    })
})
