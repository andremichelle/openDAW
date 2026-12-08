import {InstrumentDeviceSchemaBox} from "@opendaw/lib-box"
import {Instruments} from "../../Api"
import {Context} from "../Context"
import {InstrumentFacade} from "./InstrumentFacade"
import {PluginFacades} from "./PluginFacades"
import {PluginScripts} from "./PluginScripts"

// a plugin's instrument, its fields read from its schema, extended by its script module
export class PluginInstrumentImpl extends InstrumentFacade<InstrumentDeviceSchemaBox> {
    // a stock key, or the key of a plugin from a file the script API does not list
    readonly key: keyof Instruments | PluginFacades.AddedKey

    constructor(context: Context, box: InstrumentDeviceSchemaBox, key: keyof Instruments | PluginFacades.AddedKey) {
        super(context, box)
        this.key = key
        PluginFacades.bindFields(context, this, box)
        PluginScripts.extend(context, this, box)
    }
}
