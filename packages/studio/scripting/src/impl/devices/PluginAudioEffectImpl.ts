import {Func} from "@opendaw/lib-std"
import {Box, EffectDeviceSchemaBox} from "@opendaw/lib-box"
import {AnyAudioUnit, AudioEffects} from "../../Api"
import {Context} from "../Context"
import {EffectFacade} from "./EffectChain"
import {PluginFacades} from "./PluginFacades"
import {PluginScripts} from "./PluginScripts"

// its unit comes through `audioUnitOf`, the facades of units import every device
export class PluginAudioEffectImpl extends EffectFacade<EffectDeviceSchemaBox> {
    // a stock key, or the key of a plugin from a file the script API does not list
    readonly key: keyof AudioEffects | PluginFacades.AddedKey
    readonly #audioUnitOf: Func<Box, AnyAudioUnit>

    constructor(context: Context, box: EffectDeviceSchemaBox, key: keyof AudioEffects | PluginFacades.AddedKey, audioUnitOf: Func<Box, AnyAudioUnit>) {
        super(context, box)
        this.key = key
        this.#audioUnitOf = audioUnitOf
        PluginFacades.bindFields(context, this, box)
        PluginScripts.extend(context, this, box)
    }

    get audioUnit(): AnyAudioUnit {return this.#audioUnitOf(this.box)}
}
