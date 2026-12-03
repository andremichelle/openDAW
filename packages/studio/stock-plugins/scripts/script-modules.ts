import {existsSync, mkdirSync, readdirSync, readFileSync} from "node:fs"
import * as path from "node:path"
import {fileURLToPath} from "node:url"
import {build} from "esbuild"
import {PluginScriptModules} from "../../adapters/src/plugins/PluginScriptContext"

const root = path.dirname(fileURLToPath(import.meta.url))
const STOCK_DEVICES = path.resolve(root, "../../../../crates/stock-devices")
const DIST = path.resolve(root, "../dist/plugins")

type Manifest = { readonly id: string, readonly key: string, readonly script?: string }

// every stock plugin with a script module: script/<Key>Script.ts becomes <outDir>/<id>/<script>, its shared libraries
// stay imports the script worker fills (plans/opendaw-plugin-euclid.md, step 3), returns the files written
export const buildScriptModules = async (outDir: string = DIST, stockDevices: string = STOCK_DEVICES): Promise<ReadonlyArray<string>> => {
    const plugins: ReadonlyArray<{ folder: string, manifest: Manifest, script: string }> = readdirSync(stockDevices)
        .map(crate => path.join(stockDevices, crate))
        .filter(folder => existsSync(path.join(folder, "plugin.json")))
        .flatMap(folder => {
            const manifest: Manifest = JSON.parse(readFileSync(path.join(folder, "plugin.json"), "utf8"))
            return typeof manifest.script === "string" ? [{folder, manifest, script: manifest.script}] : []
        })
    const written: Array<string> = []
    for (const {folder, manifest, script} of plugins) {
        const entry = path.join(folder, "script", `${manifest.key}Script.ts`)
        if (!existsSync(entry)) {throw new Error(`${manifest.id}: no script source ${entry}`)}
        const outfile = path.join(outDir, manifest.id, script)
        mkdirSync(path.dirname(outfile), {recursive: true})
        await build({
            entryPoints: [entry], outfile, bundle: true, format: "esm", platform: "browser", target: "es2022", minify: true,
            external: [...PluginScriptModules.Shared], logLevel: "warning"
        })
        written.push(outfile)
    }
    return written
}
