// A plugin is one file, <id>-<version>.odplug, a .tar.gz of its files (plans/done/opendaw-plugin-fold.md, step 6). The
// archive is unpacked with the system's tar, a reader independent of the writer, and compared with the unpacked build.
import {mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync} from "node:fs"
import {execFileSync} from "node:child_process"
import {tmpdir} from "node:os"
import * as path from "node:path"
import {fileURLToPath} from "node:url"
import {describe, expect, it} from "vitest"
import {archive, buildPackages, pluginFiles} from "../../scripts/pack"

const PACKAGE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
const FOLD = path.resolve(PACKAGE, "../../../crates/stock-devices/device-fold")
const BUILT = path.join(PACKAGE, "dist/plugins/opendaw.fold")

const unpack = (file: string): string => {
    const directory = mkdtempSync(path.join(tmpdir(), "odplug-unpacked-"))
    execFileSync("tar", ["-xzf", file, "-C", directory])
    return directory
}

describe("plugin packages", () => {
    it("packs Fold into opendaw.fold-1.0.0.odplug holding every file of the unpacked build", () => {
        const outDir = mkdtempSync(path.join(tmpdir(), "odplug-"))
        const written = buildPackages(outDir)
        expect(written.map(file => path.basename(file))).toContain("opendaw.fold-1.0.0.odplug")
        const file = path.join(outDir, "opendaw.fold-1.0.0.odplug")
        const unpacked = unpack(file)
        expect(readdirSync(unpacked).sort())
            .toEqual(["device_fold.wasm", "editor.js", "plugin.json", "schema.json", "types.d.ts"])
        const expected = (name: string): Buffer =>
            readFileSync(path.join(name === "plugin.json" || name === "schema.json" ? FOLD : BUILT, name))
        readdirSync(unpacked).forEach(name =>
            expect(readFileSync(path.join(unpacked, name)).equals(expected(name)), name).toBe(true))
    })
    it("packs the same files to the same bytes, whatever their order", () => {
        const files = pluginFiles(FOLD, BUILT)
        expect(Buffer.from(archive([...files].reverse())).equals(Buffer.from(archive(files)))).toBe(true)
    })
    it("keeps empty files, sizes across block boundaries and a plugin's workers", () => {
        const folder = mkdtempSync(path.join(tmpdir(), "odplug-plugin-"))
        const built = path.join(folder, "built")
        mkdirSync(built)
        writeFileSync(path.join(folder, "plugin.json"),
            JSON.stringify({id: "acme.toy", version: "2.1.0", module: "dsp.wasm", workers: ["loader.wasm"], script: "script.js", migrate: "migrate.js"}))
        writeFileSync(path.join(folder, "schema.json"), "")
        writeFileSync(path.join(built, "dsp.wasm"), new Uint8Array(512).fill(7))
        writeFileSync(path.join(built, "loader.wasm"), new Uint8Array(1025).fill(9))
        writeFileSync(path.join(built, "types.d.ts"), "export {}\n")
        writeFileSync(path.join(built, "script.js"), "export default () => {}\n")
        writeFileSync(path.join(built, "migrate.js"), "export default () => {}\n")
        const odplug = path.join(folder, "acme.toy-2.1.0.odplug")
        writeFileSync(odplug, archive(pluginFiles(folder, built)))
        const unpacked = unpack(odplug)
        expect(readdirSync(unpacked).sort()).toEqual(["dsp.wasm", "loader.wasm", "migrate.js", "plugin.json", "schema.json", "script.js", "types.d.ts"])
        expect(readFileSync(path.join(unpacked, "schema.json")).length).toBe(0)
        expect(readFileSync(path.join(unpacked, "dsp.wasm")).equals(Buffer.from(new Uint8Array(512).fill(7)))).toBe(true)
        expect(readFileSync(path.join(unpacked, "loader.wasm")).equals(Buffer.from(new Uint8Array(1025).fill(9)))).toBe(true)
    })
    it("refuses a missing built file and a name too long for a tar header", () => {
        const folder = mkdtempSync(path.join(tmpdir(), "odplug-missing-"))
        writeFileSync(path.join(folder, "plugin.json"), JSON.stringify({id: "acme.toy", version: "1.0.0", module: "dsp.wasm"}))
        writeFileSync(path.join(folder, "schema.json"), "{}")
        expect(() => pluginFiles(folder, folder)).toThrow(/dsp\.wasm is missing/)
        expect(() => archive([{path: "x".repeat(101), bytes: new Uint8Array(0)}])).toThrow(/exceeds 100 bytes/)
        const twice = {path: "types.d.ts", bytes: new Uint8Array(0)}
        expect(() => archive([twice, twice])).toThrow(/'types\.d\.ts' is in the archive twice/)
    })
})
