// A device built from its schema, or its placeholder while the plugin is missing, has the fields every device has
// typed (host, label, enabled, minimized) plus those of its kind (an effect's index, an instrument's icon), so the host
// reads them as from a generated class. The registry builds these classes for a schema tagged as a device, every other
// schema stays a plain SchemaBox.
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
import {EffectDeviceSchemaBox} from "./effect-device-schema-box"
import {InstrumentDeviceSchemaBox} from "./instrument-device-schema-box"
import {EffectDevicePlaceholderBox} from "./effect-device-placeholder-box"
import {InstrumentDevicePlaceholderBox} from "./instrument-device-placeholder-box"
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
const instrumentFields = {
    1: {type: "pointer", name: "host", pointerType: Pointer.Host, mandatory: true},
    2: {type: "string", name: "label"},
    3: {type: "string", name: "icon"},
    4: {type: "boolean", name: "enabled", value: true},
    5: {type: "boolean", name: "minimized", value: false}
} as const
const InstrumentSchema: BoxSchema<PointerTypes> = {
    type: "box", tags: {type: "device", "device-type": "instrument"},
    class: {name: "TestInstrumentBoxForDeviceFields", fields: instrumentFields}
}
const MissingInstrumentSchema: BoxSchema<PointerTypes> = {
    type: "box", tags: {type: "device", "device-type": "instrument"},
    class: {name: "MissingInstrumentBoxForDeviceFields", fields: instrumentFields}
}
const KindlessSchema: BoxSchema<PointerTypes> = {
    type: "box", tags: {type: "device"},
    class: {name: "KindlessDeviceBoxForDeviceFields", fields: instrumentFields}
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
SchemaRegistry.register(InstrumentSchema)
SchemaRegistry.register(KindlessSchema)
SchemaRegistry.registerPlaceholder({schema: MissingInstrumentSchema, fieldRules: ParamRules})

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
    expect(device.enabled.getValue()).toBe(true)
    expect(device.minimized.getValue()).toBe(false)
    device.graph.beginTransaction()
    device.label.setValue("Typed")
    device.enabled.setValue(false)
    device.minimized.setValue(true)
    device.graph.endTransaction()
    expect(device.host.targetVertex.unwrap("host").box).toBe(host)
    expect(device.label.getValue()).toBe("Typed")
    expect(device.enabled.getValue()).toBe(false)
    expect(device.minimized.getValue()).toBe(true)
    expect(device.host).toBeInstanceOf(PointerField)
}

describe("device boxes built from a schema", () => {
    const checkIndex = (device: EffectDeviceSchemaBox | EffectDevicePlaceholderBox): void => {
        expect(device.index.getValue()).toBe(0)
        device.graph.beginTransaction()
        device.index.setValue(4)
        device.graph.endTransaction()
        expect(device.index.getValue()).toBe(4)
    }

    const checkIcon = (device: InstrumentDeviceSchemaBox | InstrumentDevicePlaceholderBox): void => {
        device.graph.beginTransaction()
        device.icon.setValue("Piano")
        device.graph.endTransaction()
        expect(device.icon.getValue()).toBe("Piano")
        expect(device.field("index").isEmpty()).toBe(true)
    }

    it("builds an EffectDeviceSchemaBox for an effect schema, its common fields typed, its own fields by name", () => {
        const graph = graphOf()
        const host = create(graph, "HostBoxForDeviceFields")
        const device = createDevice(graph, "TestDeviceBoxForDeviceFields", host)
        expect(device).toBeInstanceOf(EffectDeviceSchemaBox)
        expect(device).toBeInstanceOf(DeviceSchemaBox)
        expect(device).toBeInstanceOf(SchemaBox)
        if (!(device instanceof EffectDeviceSchemaBox)) {return}
        checkDevice(device, host)
        checkIndex(device)
        const gain = device.field("gain").unwrap("gain")
        expect(gain).toBeInstanceOf(Float32Field)
        expect(gain instanceof Float32Field ? gain.getValue() : NaN).toBe(-3)
        expect(device.tags.deviceType).toBe("audio-effect")
    })

    it("builds an EffectDevicePlaceholderBox for a missing effect, its common fields usable", () => {
        const graph = graphOf()
        const host = create(graph, "HostBoxForDeviceFields")
        const device = createDevice(graph, "MissingDeviceBoxForDeviceFields", host)
        expect(device).toBeInstanceOf(EffectDevicePlaceholderBox)
        expect(device).toBeInstanceOf(PlaceholderBox)
        expect(device.isPlaceholder()).toBe(true)
        if (!(device instanceof EffectDevicePlaceholderBox)) {return}
        checkDevice(device, host)
        checkIndex(device)
    })

    it("builds an InstrumentDeviceSchemaBox with an icon and no index", () => {
        const graph = graphOf()
        const host = create(graph, "HostBoxForDeviceFields")
        const device = createDevice(graph, "TestInstrumentBoxForDeviceFields", host)
        expect(device).toBeInstanceOf(InstrumentDeviceSchemaBox)
        if (!(device instanceof InstrumentDeviceSchemaBox)) {return}
        checkDevice(device, host)
        checkIcon(device)
    })

    it("builds an InstrumentDevicePlaceholderBox for a missing instrument", () => {
        const graph = graphOf()
        const host = create(graph, "HostBoxForDeviceFields")
        const device = createDevice(graph, "MissingInstrumentBoxForDeviceFields", host)
        expect(device).toBeInstanceOf(InstrumentDevicePlaceholderBox)
        if (!(device instanceof InstrumentDevicePlaceholderBox)) {return}
        checkDevice(device, host)
        checkIcon(device)
    })

    it("builds the base class for a device without a kind", () => {
        const graph = graphOf()
        const host = create(graph, "HostBoxForDeviceFields")
        const device = createDevice(graph, "KindlessDeviceBoxForDeviceFields", host)
        expect(device).toBeInstanceOf(DeviceSchemaBox)
        expect(device).not.toBeInstanceOf(EffectDeviceSchemaBox)
        expect(device).not.toBeInstanceOf(InstrumentDeviceSchemaBox)
        expect(DeviceFields.shapeOf(KindlessSchema)).toBe("device")
        expect(DeviceFields.shapeOf(InstrumentSchema)).toBe("instrument")
        expect(DeviceFields.shapeOf(DeviceSchema)).toBe("effect")
        expect(DeviceFields.shapeOf({...DeviceSchema, tags: {type: "device", "device-type": "midi-effect"}})).toBe("effect")
    })

    it("builds the base placeholder for a missing device without a kind", () => {
        const graph = graphOf()
        const host = create(graph, "HostBoxForDeviceFields")
        SchemaRegistry.registerPlaceholder({
            schema: {...KindlessSchema, class: {...KindlessSchema.class, name: "MissingKindlessBoxForDeviceFields"}},
            fieldRules: ParamRules
        })
        const device = createDevice(graph, "MissingKindlessBoxForDeviceFields", host)
        expect(device).toBeInstanceOf(DevicePlaceholderBox)
        expect(device).not.toBeInstanceOf(EffectDevicePlaceholderBox)
        expect(device).not.toBeInstanceOf(InstrumentDevicePlaceholderBox)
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
