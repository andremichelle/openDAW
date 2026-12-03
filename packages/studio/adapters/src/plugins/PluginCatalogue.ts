import {isDefined, Option, Procedure, UUID} from "@opendaw/lib-std"
import {BoxGraph, DeviceSchemaBox, SchemaRegistry} from "@opendaw/lib-box"
import {IconSymbol} from "@opendaw/studio-enums"
import {DeviceFactory} from "../factories/DeviceFactory"
import {PluginManifest} from "./PluginManifest"
import {StockPlugins} from "./StockPlugins"

export namespace PluginCatalogue {
    export const stock: ReadonlyArray<PluginManifest> = StockPlugins

    // the schema copies are known from the start: a stock plugin box is built and decoded before its plugin loads
    StockPlugins.forEach(({schema}) => {if (isDefined(schema)) {SchemaRegistry.register(schema)}})

    export const byKey = (key: string): Option<PluginManifest> =>
        Option.wrap(StockPlugins.find(manifest => manifest.key === key))

    export const byBoxType = (boxType: string): Option<PluginManifest> =>
        Option.wrap(StockPlugins.find(manifest => manifest.boxType === boxType))

    // a device box of a stock plugin, built from the catalogue's copy of its schema before the plugin loads
    export const createDevice = (graph: BoxGraph, boxType: string, uuid: UUID.Bytes,
                                 constructor?: Procedure<DeviceSchemaBox>): DeviceSchemaBox =>
        DeviceSchemaBox.create(graph, uuid, SchemaRegistry.find(boxType).unwrap(`no schema for '${boxType}'`), constructor)

    // the facts a device factory shows in menus and the device browser
    export const factoryOf = (key: string): DeviceFactory => {
        const manifest = byKey(key).unwrap(`no stock plugin '${key}'`)
        return {
            defaultName: manifest.name, defaultIcon: IconSymbol.fromName(manifest.icon), briefDescription: manifest.brief,
            description: manifest.description, manualPage: manifest.manual
        }
    }
}
