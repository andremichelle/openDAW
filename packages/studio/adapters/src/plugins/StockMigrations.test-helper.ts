import * as path from "node:path"
import {pathToFileURL} from "node:url"
import {isAbsent, panic} from "@opendaw/lib-std"
import {PluginCatalogue} from "./PluginCatalogue"
import {PluginMigrations} from "./PluginMigrations"

// every stock plugin's migrate.js as built by @opendaw/stock-plugins, installed as the studio does when it loads them
export const installStockMigrations = async (): Promise<void> => {
    for (const {id, boxType, boxes, migrate} of PluginCatalogue.stock) {
        if (isAbsent(migrate)) {continue}
        const module: unknown = await import(pathToFileURL(
            path.resolve(__dirname, `../../../stock-plugins/dist/plugins/${id}/${migrate}`)).href)
        if (!PluginMigrations.isModule(module)) {return panic(`${id}: ${migrate} is no migrate module`)}
        PluginMigrations.install([boxType, ...(boxes ?? []).map(({class: {name}}) => name)], module)
    }
}
