import {panic} from "@opendaw/lib-std"
import {PlaceholderBox} from "@opendaw/lib-box"
import {DeviceBoxAdapter} from "../../DeviceAdapter"
import {BoxAdaptersContext} from "../../BoxAdaptersContext"
import {PlaceholderAudioEffectAdapter} from "./PlaceholderAudioEffectAdapter"
import {PlaceholderMidiEffectAdapter} from "./PlaceholderMidiEffectAdapter"
import {PlaceholderInstrumentAdapter} from "./PlaceholderInstrumentAdapter"

export namespace PlaceholderAdapters {
    // the device adapter of a missing plugin's kind
    export const create = (context: BoxAdaptersContext, box: PlaceholderBox): DeviceBoxAdapter => {
        switch (box.tags.deviceType) {
            case "audio-effect": return new PlaceholderAudioEffectAdapter(context, box)
            case "midi-effect": return new PlaceholderMidiEffectAdapter(context, box)
            case "instrument": return new PlaceholderInstrumentAdapter(context, box)
            default: return panic(`A placeholder of unknown kind '${String(box.tags.deviceType)}'`)
        }
    }
}
