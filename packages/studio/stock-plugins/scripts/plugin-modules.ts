import {existsSync, mkdirSync, readdirSync, readFileSync} from "node:fs"
import * as path from "node:path"
import {fileURLToPath} from "node:url"
import {build} from "esbuild"
import {PluginScriptModules} from "../../adapters/src/plugins/PluginScriptContext"

const root = path.dirname(fileURLToPath(import.meta.url))
const STOCK_DEVICES = path.resolve(root, "../../../../crates/stock-devices")
const DIST = path.resolve(root, "../dist/plugins")

type Manifest = { readonly id: string, readonly key: string, readonly script?: string, readonly migrate?: string }

// a module a plugin ships besides its editor: the manifest entry naming it, its source folder and file suffix
type Kind = { readonly entry: "script" | "migrate", readonly folder: string, readonly suffix: string }

const ScriptKind: Kind = {entry: "script", folder: "script", suffix: "Script"}
const MigrateKind: Kind = {entry: "migrate", folder: "migrate", suffix: "Migrate"}

// every stock plugin naming a module of `kind`: <folder>/<Key><Suffix>.ts becomes <outDir>/<id>/<file>, its shared
// libraries stay imports the host fills (plans/opendaw-plugin-euclid.md, step 3), returns the files written
const buildModules = async (kind: Kind, outDir: string, stockDevices: string): Promise<ReadonlyArray<string>> => {
    const plugins: ReadonlyArray<{ folder: string, manifest: Manifest, file: string }> = readdirSync(stockDevices)
        .map(crate => path.join(stockDevices, crate))
        .filter(folder => existsSync(path.join(folder, "plugin.json")))
        .flatMap(folder => {
            const manifest: Manifest = JSON.parse(readFileSync(path.join(folder, "plugin.json"), "utf8"))
            const file = manifest[kind.entry]
            return typeof file === "string" ? [{folder, manifest, file}] : []
        })
    const written: Array<string> = []
    for (const {folder, manifest, file} of plugins) {
        const entry = path.join(folder, kind.folder, `${manifest.key}${kind.suffix}.ts`)
        if (!existsSync(entry)) {throw new Error(`${manifest.id}: no ${kind.entry} source ${entry}`)}
        const outfile = path.join(outDir, manifest.id, file)
        mkdirSync(path.dirname(outfile), {recursive: true})
        await build({
            entryPoints: [entry], outfile, bundle: true, format: "esm", platform: "browser", target: "es2022", minify: true,
            external: [...PluginScriptModules.Shared], logLevel: "warning"
        })
        written.push(outfile)
    }
    return written
}

// script/<Key>Script.ts into script.js, the plugin's script module
export const buildScriptModules = (outDir: string = DIST, stockDevices: string = STOCK_DEVICES): Promise<ReadonlyArray<string>> =>
    buildModules(ScriptKind, outDir, stockDevices)

// migrate/<Key>Migrate.ts into migrate.js, the plugin's migrations
export const buildMigrations = (outDir: string = DIST, stockDevices: string = STOCK_DEVICES): Promise<ReadonlyArray<string>> =>
    buildModules(MigrateKind, outDir, stockDevices)
