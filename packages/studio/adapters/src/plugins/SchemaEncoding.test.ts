// The engine reads plugin box schemas from bytes. The encoding of every forge schema is kept as a fixture that the Rust
// side decodes and compares with its generated registry (crates/studio-boxes/tests/schema_codec.rs).
// UPDATE_FIXTURES=1 npx vitest run SchemaEncoding rewrites the fixture.
import {existsSync, readFileSync, writeFileSync} from "node:fs"
import * as path from "node:path"
import {describe, expect, it} from "vitest"
import {ByteArrayOutput} from "@opendaw/lib-std"
import {BoxSchema, PointerTypes, SchemaEncoding} from "@opendaw/lib-box"
import {Definitions} from "../../../forge-boxes/src/schema/std"
import {DeviceDefinitions} from "../../../forge-boxes/src/schema/devices"
import {ModuleDefinitions} from "../../../forge-boxes/src/schema/std/modular"

const FIXTURE = path.resolve(__dirname, "../../../../../crates/studio-boxes/test-files/box-schemas.bin")

const schemas: ReadonlyArray<BoxSchema<PointerTypes>> = [...Definitions, ...DeviceDefinitions, ...ModuleDefinitions]

describe("SchemaEncoding", () => {
    it("matches the fixture the engine's registry is checked against", () => {
        const output = ByteArrayOutput.create()
        output.writeInt(schemas.length)
        schemas.forEach(schema => {
            const bytes = new Int8Array(SchemaEncoding.encode(schema))
            output.writeInt(bytes.length)
            output.writeBytes(bytes)
        })
        const encoded = new Uint8Array(output.toArrayBuffer())
        if (process.env.UPDATE_FIXTURES === "1") {writeFileSync(FIXTURE, encoded)}
        expect(existsSync(FIXTURE), "UPDATE_FIXTURES=1 writes the fixture").toBe(true)
        expect(new Uint8Array(readFileSync(FIXTURE))).toEqual(encoded)
    })
})
