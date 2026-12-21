import * as path from "node:path"
import {pathToFileURL} from "node:url"
import {isAbsent, panic} from "@opendaw/lib-std"
import {PluginCatalogue, PluginMigrations} from "@opendaw/studio-adapters"
import {Catalogue} from "../../../stock-plugins/scripts/catalogue"

// Every stock plugin's migrate module, as the studio installs them when it loads the plugins: old projects decoded by
// the tests (DeviceMigration) upgrade the boxes of the devices that became plugins
PluginCatalogue.install(Catalogue.readCatalogue())
const PLUGINS_DIST = path.resolve(__dirname, "../../../stock-plugins/dist/plugins")
for (const {id, boxType, boxes, migrate} of PluginCatalogue.stock) {
    if (isAbsent(migrate)) {continue}
    const module: unknown = await import(pathToFileURL(path.join(PLUGINS_DIST, id, migrate)).href)
    if (!PluginMigrations.isModule(module)) {panic(`${id}: ${migrate} is no migrate module`)}
    PluginMigrations.install([boxType, ...(boxes ?? []).map(({class: {name}}) => name)], module)
}
