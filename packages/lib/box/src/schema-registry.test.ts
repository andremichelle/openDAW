// The runtime box schemas (plans/opendaw-plugins.md, step 3): a name keeps its schema for the session, a different
// schema under a known name is refused, every registration is announced once, and the engine gets every schema and
// every placeholder's known fields. A name the registry does not know builds nothing.
import {describe, expect, it} from "vitest"
import {Option, UUID} from "@opendaw/lib-std"
import {BoxGraph} from "./graph"
import {BoxSchema} from "./schema"
import {PointerTypes} from "./pointer"
import {SchemaRegistry} from "./schema-registry"
import {PlaceholderBox} from "./placeholder-box"
import {DevicePlaceholderBox} from "./device-placeholder-box"

const schemaOf = (name: string, unit: string): BoxSchema<PointerTypes> => ({
    type: "box", class: {name, fields: {1: {type: "float32", name: "gain", constraints: "any", unit}}}
})

describe("SchemaRegistry", () => {
    it("keeps a name's schema, accepts an equal copy and refuses another schema under that name", () => {
        const announced: Array<string> = []
        const subscription = SchemaRegistry.subscribe(schema => announced.push(schema.class.name))
        const schema = schemaOf("RegistryTestBox", "dB")
        SchemaRegistry.register(schema)
        SchemaRegistry.register(schema)
        SchemaRegistry.register(schemaOf("RegistryTestBox", "dB"))
        expect(() => SchemaRegistry.register(schemaOf("RegistryTestBox", "Hz"))).toThrow(/RegistryTestBox.*other fields/)
        expect(SchemaRegistry.find("RegistryTestBox").unwrap("schema").class.fields[1]).toEqual(schema.class.fields[1])
        expect(SchemaRegistry.schemaList().map(({class: {name}}) => name)).toContain("RegistryTestBox")
        subscription.terminate()
        SchemaRegistry.register(schemaOf("RegistryTestSilentBox", "dB"))
        expect(announced).toEqual(["RegistryTestBox", "RegistryTestBox"])
    })

    it("hands the engine every schema and every placeholder's known fields, a placeholder once", () => {
        const missing = schemaOf("RegistryTestMissingBox", "")
        SchemaRegistry.registerPlaceholder({schema: missing, fieldRules: {accepts: [], mandatory: false}})
        SchemaRegistry.registerPlaceholder({schema: schemaOf("RegistryTestMissingBox", "other"), fieldRules: {accepts: [], mandatory: false}})
        expect(SchemaRegistry.placeholderList().filter(({schema}) => schema.class.name === "RegistryTestMissingBox"))
            .toEqual([{schema: missing, fieldRules: {accepts: [], mandatory: false}}])
        expect(SchemaRegistry.engineSchemas().map(({class: {name}}) => name)).toEqual(expect.arrayContaining(["RegistryTestBox", "RegistryTestMissingBox"]))
        expect(SchemaRegistry.knows("RegistryTestMissingBox")).toBe(true)
        expect(SchemaRegistry.find("RegistryTestMissingBox").isEmpty()).toBe(true)
        const graph = new BoxGraph(Option.None)
        graph.beginTransaction()
        const box = SchemaRegistry.create(graph, "RegistryTestMissingBox", UUID.generate()).unwrap("placeholder")
        graph.endTransaction()
        expect(box).toBeInstanceOf(PlaceholderBox)
        expect(box).not.toBeInstanceOf(DevicePlaceholderBox)
    })

    it("builds nothing for a name it does not know", () => {
        expect(SchemaRegistry.knows("RegistryTestUnknownBox")).toBe(false)
        expect(SchemaRegistry.create(new BoxGraph(Option.None), "RegistryTestUnknownBox", UUID.generate()).isEmpty()).toBe(true)
    })
})
