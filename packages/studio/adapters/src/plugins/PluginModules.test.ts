// @vitest-environment node
// A plugin's module (editor.js, script.js) imports the libraries the host shares through modules handing over the
// host's own instances (plans/done/opendaw-plugin-euclid.md, step 3). Node cannot import blob: modules, the import itself is
// checked in Chrome with the editors.
import {afterEach, describe, expect, it, vi} from "vitest"
import {PluginModules} from "./PluginModules"
import {PluginScriptModules} from "./PluginScriptContext"

afterEach(() => vi.unstubAllGlobals())

// the registry keeps one instance per library for the whole run, every test shares this one
const std = {clamp: () => 0}

describe("PluginModules", () => {
    it("points the imports of shared libraries at their shims and leaves every other import", () => {
        const code = `import {a} from "@opendaw/lib-std";import {b} from '@opendaw/lib-jsx';import {c} from "./local";export default 1`
        const rewritten = PluginModules.rewrite(code, new Map([["@opendaw/lib-std", "blob:std"], ["@opendaw/lib-jsx", "blob:jsx"]]))
        expect(rewritten).toBe(`import {a} from "blob:std";import {b} from "blob:jsx";import {c} from "./local";export default 1`)
        expect(PluginModules.rewrite(`import {x} from "@opendaw/lib-dsp"`, new Map())).toBe(`import {x} from "@opendaw/lib-dsp"`)
    })
    it("re-exports every named export of a shared library from the registry", () => {
        const shim = PluginModules.shimOf("@opendaw/lib-std", {clamp: () => 0, isDefined: () => true, default: {}, "not-valid": 1})
        expect(shim).toContain(`globalThis[Symbol.for("openDAW.plugin-modules")].get("@opendaw/lib-std")`)
        expect(shim).toContain("export const clamp = library.clamp")
        expect(shim).toContain("export const isDefined = library.isDefined")
        expect(shim).not.toContain("default")
        expect(shim).not.toContain("not-valid")
    })
    it("reports a module that cannot be fetched and refuses a second instance of a shared library", async () => {
        vi.stubGlobal("fetch", async () => new Response("", {status: 404}))
        const importer = async (): Promise<unknown> => ({})
        await expect(PluginModules.load("https://studio.test/plugins/x/editor.js", new Map([["@opendaw/lib-std", std]]), importer))
            .rejects.toThrow(/editor.js: 404/)
        await expect(PluginModules.load("https://studio.test/plugins/x/editor.js", new Map([["@opendaw/lib-std", std]]), importer))
            .rejects.toThrow(/404/)
        expect(() => PluginModules.load("https://studio.test/y.js", new Map([["@opendaw/lib-std", {clamp: () => 1}]]), importer))
            .toThrow(/Two instances of '@opendaw\/lib-std' are shared with plugins/)
    })
    it("hands the rewritten module to the caller's import", async () => {
        vi.stubGlobal("fetch", async () => new Response(`import {clamp} from "@opendaw/lib-std";export default clamp`))
        const imported: Array<string> = []
        const module = await PluginModules.load("https://studio.test/z.js", new Map([["@opendaw/lib-std", std]]),
            async url => {
                imported.push(url)
                return {default: "module"}
            })
        expect(module).toEqual({default: "module"})
        expect(imported.length).toBe(1)
        expect(imported[0].startsWith("blob:")).toBe(true)
    })
    it("tells a script module by its default export and shares lib-std with it", () => {
        expect(PluginScriptModules.isModule({default: () => {}})).toBe(true)
        expect(PluginScriptModules.isModule({default: 1})).toBe(false)
        expect(PluginScriptModules.isModule(null)).toBe(false)
        expect(PluginScriptModules.Shared).toEqual(["@opendaw/lib-std"])
    })
})
