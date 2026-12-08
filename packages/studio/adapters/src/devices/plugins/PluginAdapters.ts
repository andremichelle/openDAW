import {panic} from "@opendaw/lib-std"
import {PluginBox} from "./PluginFields"
import {BoxAdaptersContext} from "../../BoxAdaptersContext"
import {PluginAudioEffectAdapter} from "./PluginAudioEffectAdapter"
import {PluginMidiEffectAdapter} from "./PluginMidiEffectAdapter"
import {PluginInstrumentAdapter} from "./PluginInstrumentAdapter"

export type PluginDeviceAdapter = PluginAudioEffectAdapter | PluginMidiEffectAdapter | PluginInstrumentAdapter

export namespace PluginAdapters {
    export const isPluginDevice = (adapter: unknown): adapter is PluginDeviceAdapter =>
        adapter instanceof PluginAudioEffectAdapter || adapter instanceof PluginMidiEffectAdapter
        || adapter instanceof PluginInstrumentAdapter

    // the device adapter of a plugin box's kind
    export const create = (context: BoxAdaptersContext, box: PluginBox): PluginDeviceAdapter => {
        if (box.tags.type !== "device") {return panic(`${box.name} is one of a plugin's own boxes, no device`)}
        switch (box.tags.deviceType) {
            case "audio-effect": return new PluginAudioEffectAdapter(context, box)
            case "midi-effect": return new PluginMidiEffectAdapter(context, box)
            case "instrument": return new PluginInstrumentAdapter(context, box)
            default: return panic(`A plugin box of unknown kind '${String(box.tags.deviceType)}'`)
        }
    }
}
