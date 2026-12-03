import {Func} from "@opendaw/lib-std"
import {Box, EffectDeviceSchemaBox} from "@opendaw/lib-box"
import {AnyAudioUnit, AudioEffects} from "../../Api"
import {Context} from "../Context"
import {EffectFacade} from "./EffectChain"
import {PluginFacades} from "./PluginFacades"
import {PluginScripts} from "./PluginScripts"

// a plugin's audio effect without a script module, its fields read from its schema (plans/opendaw-plugin-euclid.md,
// step 3); its unit comes through `audioUnitOf`, the facades of units import every device
export class PluginAudioEffectImpl extends EffectFacade<EffectDeviceSchemaBox> {
    readonly key: keyof AudioEffects
    readonly #audioUnitOf: Func<Box, AnyAudioUnit>

    constructor(context: Context, box: EffectDeviceSchemaBox, key: keyof AudioEffects, audioUnitOf: Func<Box, AnyAudioUnit>) {
        super(context, box)
        this.key = key
        this.#audioUnitOf = audioUnitOf
        PluginFacades.bindFields(context, this, box)
        PluginScripts.extend(context, this, box)
    }

    get audioUnit(): AnyAudioUnit {return this.#audioUnitOf(this.box)}
}
