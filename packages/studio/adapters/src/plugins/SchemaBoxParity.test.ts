// A box built at runtime from its schema (SchemaBox) must be indistinguishable from the class the forge generates from
// the same schema: same fields, same defaults, same bytes, same checksum (plans/opendaw-plugins.md, step 3).
import {describe, expect, it} from "vitest"
import {ByteArrayInput, isDefined, JSONValue, Option, UUID} from "@opendaw/lib-std"
import {
    ArrayField,
    Box,
    BoxGraph,
    BoxSchema,
    Field,
    Float32Field,
    Int32Field,
    ObjectField,
    PointerField,
    PointerTypes,
    PrimitiveField,
    SchemaBox
} from "@opendaw/lib-box"
import {BoxIO} from "@opendaw/studio-boxes"
import {Definitions} from "../../../forge-boxes/src/schema/std"
import {DeviceDefinitions} from "../../../forge-boxes/src/schema/devices"
import {ModuleDefinitions} from "../../../forge-boxes/src/schema/std/modular"

const schemas: ReadonlyArray<BoxSchema<PointerTypes>> = [...Definitions, ...DeviceDefinitions, ...ModuleDefinitions]

const describeField = (field: Field): JSONValue => {
    const common = {
        key: field.fieldKey, name: field.fieldName, deprecated: field.deprecated,
        rules: JSON.stringify(field.pointerRules)
    }
    if (field instanceof PointerField) {
        return {...common, kind: "pointer", pointerType: String(field.pointerType), mandatory: field.mandatory}
    }
    if (field instanceof Float32Field || field instanceof Int32Field) {
        return {
            ...common, kind: field.constructor.name, value: field.initValue, unit: field.unit,
            constraints: JSON.stringify(field.constraints)
        }
    }
    if (field instanceof PrimitiveField) {
        const value = field.initValue
        return {...common, kind: field.constructor.name, value: value instanceof Int8Array ? Array.from(value) : value}
    }
    if (field instanceof ArrayField) {return {...common, kind: "array", elements: field.fields().map(describeField)}}
    if (field instanceof ObjectField) {return {...common, kind: "object", fields: field.fields().map(describeField)}}
    return {...common, kind: "field"}
}

const describeBox = (box: Box): JSONValue => ({
    name: box.name, rules: JSON.stringify(box.pointerRules), resource: box.resource ?? null,
    ephemeral: box.ephemeral, tags: JSON.stringify(box.tags), fields: box.fields().map(describeField)
})

describe("SchemaBox parity with the generated box classes", () => {
    it.each(schemas.map(schema => [schema.class.name, schema] as const))("%s", (_name, schema) => {
        const uuid = UUID.generate()
        const generatedGraph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        const schemaGraph = new BoxGraph(Option.None)
        generatedGraph.beginTransaction()
        schemaGraph.beginTransaction()
        const generated = BoxIO.create(schema.class.name as keyof BoxIO.TypeMap, generatedGraph, uuid)
        const built = SchemaBox.create(schemaGraph, uuid, schema)
        expect(describeBox(built)).toEqual(describeBox(generated))
        // serialize() starts with the process wide creation index, the fields follow
        expect(new Int8Array(built.toArrayBuffer())).toEqual(new Int8Array(generated.toArrayBuffer()))
        expect(schemaGraph.checksum()).toEqual(generatedGraph.checksum())
        const roundTripGraph = new BoxGraph(Option.None)
        roundTripGraph.beginTransaction()
        const roundTrip = SchemaBox.create(roundTripGraph, uuid, schema)
        roundTrip.read(new ByteArrayInput(generated.toArrayBuffer()))
        expect(new Int8Array(roundTrip.toArrayBuffer())).toEqual(new Int8Array(generated.toArrayBuffer()))
        expect(isDefined(built.accept({visitSchemaBox: (box: SchemaBox) => box}))).toBe(true)
    })
})
