import {existsSync, mkdirSync} from "node:fs"
import * as path from "node:path"
import {build} from "esbuild"
import {panic} from "../../../lib/std/src/lang"
import {PluginScriptModules} from "../../adapters/src/plugins/PluginScriptContext"
import {Catalogue} from "./catalogue"

// a module a plugin ships besides its editor: the manifest entry naming it, its source folder and file suffix
type Kind = { readonly entry: "script" | "migrate", readonly folder: string, readonly suffix: string }

const ScriptKind: Kind = {entry: "script", folder: "script", suffix: "Script"}
const MigrateKind: Kind = {entry: "migrate", folder: "migrate", suffix: "Migrate"}

// <folder>/<Key><Suffix>.ts becomes <outDir>/<id>/<file>, shared libraries stay imports the host fills
const buildModules = async (kind: Kind, outDir: string, stockDevices: string): Promise<ReadonlyArray<string>> => {
    const plugins = Catalogue.entries(stockDevices).filter(({manifest}) => typeof manifest[kind.entry] === "string")
    const written: Array<string> = []
    for (const plugin of plugins) {
        const id = Catalogue.textOf(plugin, "id")
        const entry = path.join(plugin.folder, kind.folder, `${Catalogue.textOf(plugin, "key")}${kind.suffix}.ts`)
        if (!existsSync(entry)) {return panic(`${id}: no ${kind.entry} source ${entry}`)}
        const outfile = path.join(outDir, id, Catalogue.textOf(plugin, kind.entry))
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
export const buildScriptModules = (outDir: string = Catalogue.PLUGINS,
                                   stockDevices: string = Catalogue.STOCK_DEVICES): Promise<ReadonlyArray<string>> =>
    buildModules(ScriptKind, outDir, stockDevices)

// migrate/<Key>Migrate.ts into migrate.js, the plugin's migrations
export const buildMigrations = (outDir: string = Catalogue.PLUGINS,
                                stockDevices: string = Catalogue.STOCK_DEVICES): Promise<ReadonlyArray<string>> =>
    buildModules(MigrateKind, outDir, stockDevices)
