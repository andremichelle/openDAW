import {Func} from "@opendaw/lib-std"
import {Box, EffectDeviceSchemaBox} from "@opendaw/lib-box"
import {AnyAudioUnit, MIDIEffects} from "../../Api"
import {Context} from "../Context"
import {EffectFacade} from "./EffectChain"
import {PluginFacades} from "./PluginFacades"
import {PluginScripts} from "./PluginScripts"

// its unit comes through `audioUnitOf`, the facades of units import every device
export class PluginMIDIEffectImpl extends EffectFacade<EffectDeviceSchemaBox> {
    readonly key: keyof MIDIEffects
    readonly #audioUnitOf: Func<Box, AnyAudioUnit>

    constructor(context: Context, box: EffectDeviceSchemaBox, key: keyof MIDIEffects, audioUnitOf: Func<Box, AnyAudioUnit>) {
        super(context, box)
        this.key = key
        this.#audioUnitOf = audioUnitOf
        PluginFacades.bindFields(context, this, box)
        PluginScripts.extend(context, this, box)
    }

    get audioUnit(): AnyAudioUnit {return this.#audioUnitOf(this.box)}
}
