import {Procedure, UUID} from "@opendaw/lib-std"
import {BoxGraph, DeviceSchemaBox, SchemaRegistry} from "@opendaw/lib-box"

export namespace PluginDevices {
    // a device box of a stock plugin, built from the catalogue's copy of its schema before the plugin loads
    export const create = (graph: BoxGraph, boxType: string, uuid: UUID.Bytes,
                           constructor?: Procedure<DeviceSchemaBox>): DeviceSchemaBox =>
        DeviceSchemaBox.create(graph, uuid, SchemaRegistry.find(boxType).unwrap(`no schema for '${boxType}'`), constructor)
}
