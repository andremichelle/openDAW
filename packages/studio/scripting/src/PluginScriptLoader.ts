import * as LibStd from "@opendaw/lib-std"
import {isDefined, panic} from "@opendaw/lib-std"
import {PluginModules, PluginScriptModules} from "@opendaw/studio-adapters"
import {PluginScriptRef} from "./ScriptExecutionProtocol"
import {PluginScripts} from "./impl/devices/PluginScripts"

// Imports the script modules a script runs with before it starts, once per worker
export namespace PluginScriptLoader {
    // the worker's instance of every library in PluginScriptModules.Shared
    export const shared: ReadonlyMap<string, object> = new Map<string, object>([["@opendaw/lib-std", LibStd]])

    export const install = async (plugins: ReadonlyArray<PluginScriptRef>): Promise<void> => {
        const missing = plugins.filter(({boxType}) => !PluginScripts.isInstalled(boxType))
        await Promise.all(missing.map(async ({boxType, url, code}) => {
            const importer = (source: string): Promise<unknown> => import(/* @vite-ignore */ source)
            const module: unknown = await (isDefined(code)
                ? PluginModules.loadCode(code, shared, importer) : PluginModules.load(url, shared, importer))
            if (!PluginScriptModules.isModule(module)) {return panic(`${url} exports no script module`)}
            PluginScripts.install(boxType, module)
        }))
    }
}
