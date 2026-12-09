// The engine reads plugin box schemas from bytes. The encoding of every forge schema is kept as a fixture that the Rust
// side decodes and compares with its generated registry (crates/studio-boxes/tests/schema_codec.rs).
// The stock plugins' schemas (the catalogue's copies) are kept the same way, the Rust tests register them before they
// read a project with plugin devices, as the engine does through box_schema_register.
// UPDATE_FIXTURES=1 npx vitest run SchemaEncoding rewrites the fixtures.
import {existsSync, readFileSync, writeFileSync} from "node:fs"
import * as path from "node:path"
import {describe, expect, it} from "vitest"
import {ByteArrayOutput, isDefined} from "@opendaw/lib-std"
import {BoxSchema, PointerTypes, SchemaEncoding} from "@opendaw/lib-box"
import {Definitions} from "../../../forge-boxes/src/schema/std"
import {DeviceDefinitions} from "../../../forge-boxes/src/schema/devices"
import {ModuleDefinitions} from "../../../forge-boxes/src/schema/std/modular"
import {PluginCatalogue} from "./PluginCatalogue"

const FIXTURE = path.resolve(__dirname, "../../../../../crates/studio-boxes/test-files/box-schemas.bin")
const PLUGIN_FIXTURE = path.resolve(__dirname, "../../../../../crates/studio-boxes/test-files/plugin-schemas.bin")

const encodeAll = (all: ReadonlyArray<BoxSchema<PointerTypes>>): Uint8Array => {
    const output = ByteArrayOutput.create()
    output.writeInt(all.length)
    all.forEach(schema => {
        const bytes = new Int8Array(SchemaEncoding.encode(schema))
        output.writeInt(bytes.length)
        output.writeBytes(bytes)
    })
    return new Uint8Array(output.toArrayBuffer())
}

const schemas: ReadonlyArray<BoxSchema<PointerTypes>> = [...Definitions, ...DeviceDefinitions, ...ModuleDefinitions]

describe("SchemaEncoding", () => {
    it("matches the fixture the engine's registry is checked against", () => {
        const encoded = encodeAll(schemas)
        if (process.env.UPDATE_FIXTURES === "1") {writeFileSync(FIXTURE, encoded)}
        expect(existsSync(FIXTURE), "UPDATE_FIXTURES=1 writes the fixture").toBe(true)
        expect(new Uint8Array(readFileSync(FIXTURE))).toEqual(encoded)
    })

    it("matches the fixture of the stock plugins' schemas", () => {
        const encoded = encodeAll(PluginCatalogue.stock.flatMap(({schema, boxes}) => isDefined(schema) ? [schema, ...(boxes ?? [])] : []))
        if (process.env.UPDATE_FIXTURES === "1") {writeFileSync(PLUGIN_FIXTURE, encoded)}
        expect(existsSync(PLUGIN_FIXTURE), "UPDATE_FIXTURES=1 writes the fixture").toBe(true)
        expect(new Uint8Array(readFileSync(PLUGIN_FIXTURE))).toEqual(encoded)
    })
})
