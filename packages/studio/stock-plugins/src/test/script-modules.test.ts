// A plugin's script module is built into its own script.js (plans/opendaw-plugin-euclid.md, step 3): lib-std stays an
// import the script worker fills with its instance, everything else is inside.
import {mkdirSync, mkdtempSync, readFileSync, writeFileSync} from "node:fs"
import {tmpdir} from "node:os"
import * as path from "node:path"
import {describe, expect, it} from "vitest"
import {buildScriptModules} from "../../scripts/script-modules"

const plugin = (devices: string, manifest: object, source?: string): void => {
    const folder = path.join(devices, "device-toy")
    mkdirSync(path.join(folder, "script"), {recursive: true})
    writeFileSync(path.join(folder, "plugin.json"), JSON.stringify(manifest))
    if (source !== undefined) {writeFileSync(path.join(folder, "script", "ToyScript.ts"), source)}
}

describe("plugin script modules", () => {
    it("builds a plugin's script.js importing only the shared libraries", async () => {
        const devices = mkdtempSync(path.join(tmpdir(), "plugin-scripts-"))
        plugin(devices, {id: "acme.toy", key: "Toy", script: "script.js"}, [
            `import {clamp} from "@opendaw/lib-std"`,
            `const twice = (value: number): number => value * 2`,
            `export default (context: unknown, facade: object): void => {Reflect.set(facade, "double", clamp(twice(3), 0, 5))}`
        ].join("\n"))
        writeFileSync(path.join(devices, "README"), "no plugin")
        const outDir = mkdtempSync(path.join(tmpdir(), "plugin-scripts-out-"))
        const written = await buildScriptModules(outDir, devices)
        expect(written).toEqual([path.join(outDir, "acme.toy", "script.js")])
        const code = readFileSync(written[0], "utf8")
        expect(Array.from(code.matchAll(/from\s*["']([^"']+)["']/g), match => match[1])).toEqual(["@opendaw/lib-std"])
        expect(code).toMatch(/export\s*\{[^}]*as default/)
    }, 60000)
    it("skips a plugin without a script module and refuses one without its source", async () => {
        const without = mkdtempSync(path.join(tmpdir(), "plugin-scripts-"))
        plugin(without, {id: "acme.toy", key: "Toy"})
        expect(await buildScriptModules(mkdtempSync(path.join(tmpdir(), "out-")), without)).toEqual([])
        const missing = mkdtempSync(path.join(tmpdir(), "plugin-scripts-"))
        plugin(missing, {id: "acme.toy", key: "Toy", script: "script.js"})
        await expect(buildScriptModules(mkdtempSync(path.join(tmpdir(), "out-")), missing)).rejects.toThrow(/acme.toy: no script source/)
    })
})
