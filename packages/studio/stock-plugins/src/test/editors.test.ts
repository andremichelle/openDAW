// A plugin's editor is built into its own editor.js (plans/opendaw-plugin-fold.md, step 3): the shared libraries stay
// imports the host fills with the studio's instances, everything else (its styles, pure helpers) is inside.
import {mkdtempSync, readFileSync} from "node:fs"
import {tmpdir} from "node:os"
import * as path from "node:path"
import {describe, expect, it} from "vitest"
import {buildEditors} from "../../scripts/editors"
import {SharedModules} from "../SharedModules"

describe("plugin editors", () => {
    it("builds Fold's editor.js importing only the shared libraries", async () => {
        const outDir = mkdtempSync(path.join(tmpdir(), "plugin-editors-"))
        const written = await buildEditors(outDir)
        const fold = path.join(outDir, "opendaw.fold", "editor.js")
        expect(written).toContain(fold)
        const code = readFileSync(fold, "utf8")
        const imports = Array.from(code.matchAll(/from\s*["']([^"']+)["']/g), match => match[1])
        expect(imports.length).toBeGreaterThan(0)
        expect(imports.every(name => SharedModules.includes(name))).toBe(true)
        expect(code).toMatch(/export\s*\{[^}]*as default/)
        expect(code).toContain("component>div.controls")
        expect(code).not.toContain("@opendaw/lib-dsp")
    }, 60000)
})
