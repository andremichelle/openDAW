import type {PluginDeviceKey} from "@opendaw/studio-adapters"
import type {EffectFactories, InstrumentPresetKey} from "@opendaw/studio-core"

// Where a script runs: in the code editor or in one of the script devices
export const CommunityScriptTargets = ["project", "werkstatt", "apparat", "spielwerk"] as const

export type CommunityScriptTarget = typeof CommunityScriptTargets[number]

// the device keys this Studio knows, passed in so the index stays free of the engine imports
export type PresetDevices = {
    readonly isInstrument: (key: string) => key is InstrumentPresetKey
    readonly isAudioEffect: (key: string) => key is EffectFactories.AudioEffectKeys | PluginDeviceKey.Key
    readonly isMidiEffect: (key: string) => key is EffectFactories.MidiEffectKeys | PluginDeviceKey.Key
}
