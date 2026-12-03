// A device built from its schema, or its placeholder while the plugin is missing, has the fields every device has
// typed (host, index, label, enabled, minimized), so the host reads them as from a generated class. The registry
// builds these classes for a schema tagged as a device, every other schema stays a plain SchemaBox.
import {describe, expect, it} from "vitest"
import {Option, panic, Procedure, UUID} from "@opendaw/lib-std"
import {Box} from "./box"
import {BoxGraph} from "./graph"
import {BoxSchema} from "./schema"
import {PointerField, PointerTypes} from "./pointer"
import {Float32Field} from "./primitive"
import {SchemaBox} from "./schema-box"
import {SchemaRegistry} from "./schema-registry"
import {DeviceSchemaBox} from "./device-schema-box"
import {DevicePlaceholderBox} from "./device-placeholder-box"
import {DeviceFields} from "./device-fields"
import {PlaceholderBox} from "./placeholder-box"

enum Pointer {Host = 7001, Param = 7002}

const ParamRules = {accepts: [Pointer.Param], mandatory: false}
const deviceFields = {
    1: {type: "pointer", name: "host", pointerType: Pointer.Host, mandatory: true},
    2: {type: "int32", name: "index", constraints: "index", unit: ""},
    3: {type: "string", name: "label"},
    4: {type: "boolean", name: "enabled", value: true},
    5: {type: "boolean", name: "minimized", value: false}
} as const
const DeviceSchema: BoxSchema<PointerTypes> = {
    type: "box", tags: {type: "device", "device-type": "audio-effect"},
    class: {
        name: "TestDeviceBoxForDeviceFields", fields: {
            ...deviceFields,
            10: {type: "float32", name: "gain", pointerRules: ParamRules, constraints: "any", unit: "dB", value: -3}
        }
    }
}
const MissingSchema: BoxSchema<PointerTypes> = {
    type: "box", tags: {type: "device", "device-type": "audio-effect"},
    class: {name: "MissingDeviceBoxForDeviceFields", fields: deviceFields}
}
const PlainSchema: BoxSchema<PointerTypes> = {
    type: "box", class: {name: "PlainBoxForDeviceFields", fields: {1: {type: "string", name: "label"}}}
}
const HostSchema: BoxSchema<PointerTypes> = {
    type: "box",
    class: {name: "HostBoxForDeviceFields", fields: {1: {type: "field", name: "devices", pointerRules: {accepts: [Pointer.Host], mandatory: false}}}}
}

SchemaRegistry.register(DeviceSchema)
SchemaRegistry.register(PlainSchema)
SchemaRegistry.register(HostSchema)
SchemaRegistry.registerPlaceholder({schema: MissingSchema, fieldRules: ParamRules})

const factory = (name: PropertyKey, graph: BoxGraph, uuid: UUID.Bytes, constructor?: Procedure<Box>): Box =>
    SchemaRegistry.create(graph, String(name), uuid, constructor).unwrap(`unknown ${String(name)}`)

const graphOf = (): BoxGraph => new BoxGraph(Option.wrap(factory))

const create = (graph: BoxGraph, name: string, constructor?: Procedure<Box>): Box => {
    graph.beginTransaction()
    const box = factory(name, graph, UUID.generate(), constructor)
    graph.endTransaction()
    return box
}

// a device with its mandatory host, the host set through the typed field in the creating transaction
const createDevice = (graph: BoxGraph, name: string, host: Box): Box => create(graph, name, box => {
    if (box instanceof DeviceSchemaBox || box instanceof DevicePlaceholderBox) {box.host.refer(host.fields()[0] ?? panic("devices"))}
})

const checkDevice = (device: DeviceFields & Box, host: Box): void => {
    expect(device.index.getValue()).toBe(0)
    expect(device.enabled.getValue()).toBe(true)
    expect(device.minimized.getValue()).toBe(false)
    device.graph.beginTransaction()
    device.index.setValue(4)
    device.label.setValue("Typed")
    device.enabled.setValue(false)
    device.minimized.setValue(true)
    device.graph.endTransaction()
    expect(device.host.targetVertex.unwrap("host").box).toBe(host)
    expect(device.index.getValue()).toBe(4)
    expect(device.label.getValue()).toBe("Typed")
    expect(device.enabled.getValue()).toBe(false)
    expect(device.minimized.getValue()).toBe(true)
    expect(device.host).toBeInstanceOf(PointerField)
}

describe("device boxes built from a schema", () => {
    it("builds a DeviceSchemaBox for a device schema, its common fields typed, its own fields by name", () => {
        const graph = graphOf()
        const host = create(graph, "HostBoxForDeviceFields")
        const device = createDevice(graph, "TestDeviceBoxForDeviceFields", host)
        expect(device).toBeInstanceOf(DeviceSchemaBox)
        expect(device).toBeInstanceOf(SchemaBox)
        if (!(device instanceof DeviceSchemaBox)) {return}
        checkDevice(device, host)
        const gain = device.field("gain").unwrap("gain")
        expect(gain).toBeInstanceOf(Float32Field)
        expect(gain instanceof Float32Field ? gain.getValue() : NaN).toBe(-3)
        expect(device.tags.deviceType).toBe("audio-effect")
    })

    it("builds a DevicePlaceholderBox for a missing device, its common fields usable", () => {
        const graph = graphOf()
        const host = create(graph, "HostBoxForDeviceFields")
        const device = createDevice(graph, "MissingDeviceBoxForDeviceFields", host)
        expect(device).toBeInstanceOf(DevicePlaceholderBox)
        expect(device).toBeInstanceOf(PlaceholderBox)
        expect(device.isPlaceholder()).toBe(true)
        if (!(device instanceof DevicePlaceholderBox)) {return}
        checkDevice(device, host)
    })

    it("keeps a schema without the device tag a plain SchemaBox", () => {
        const box = create(graphOf(), "PlainBoxForDeviceFields")
        expect(box).toBeInstanceOf(SchemaBox)
        expect(box).not.toBeInstanceOf(DeviceSchemaBox)
        expect(DeviceFields.isDevice(PlainSchema)).toBe(false)
        expect(DeviceFields.isDevice(DeviceSchema)).toBe(true)
    })

    it("names the missing field when a device schema lacks one", () => {
        const Broken: BoxSchema<PointerTypes> = {
            type: "box", tags: {type: "device"},
            class: {name: "BrokenDeviceBoxForDeviceFields", fields: {3: {type: "string", name: "label"}}}
        }
        const graph = graphOf()
        graph.beginTransaction()
        const device = DeviceSchemaBox.create(graph, UUID.generate(), Broken)
        graph.endTransaction()
        expect(() => device.host).toThrow(/host/)
    })
})
