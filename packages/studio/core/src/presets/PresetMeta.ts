import {int, UUID} from "@opendaw/lib-std"
import {InstrumentFactories, PluginDeviceKey} from "@opendaw/studio-adapters"
import {EffectFactories} from "../EffectFactories"

type PresetCommon = {
    uuid: UUID.String
    name: string
    description: string
    created: number
    modified: number
    hasTimeline?: boolean
    tags?: ReadonlyArray<string>
    author?: string
    // the author's page, for a preset from the openDAW Community: the author's name links to it
    authorUrl?: string
    license?: string
    credits?: string
    folder?: string
    download?: PresetDownload
}

// the cloud files a stock preset loads and the odPlugs a community preset plays, by plugin id, size in bytes is 0 if unknown
export type PresetDownload = {
    samples: ReadonlyArray<UUID.String>
    soundfonts: ReadonlyArray<UUID.String>
    plugins?: ReadonlyArray<string>
    size: int
}

export const CATEGORIES = [
    "instrument", "audio-effect", "midi-effect", "audio-unit", "audio-effect-chain", "midi-effect-chain"
] as const

export type PresetCategory = typeof CATEGORIES[number]

// a stock instrument or an installed plugin
export type InstrumentPresetKey = InstrumentFactories.Keys | PluginDeviceKey.Key

export type InstrumentPresetMeta = PresetCommon & {
    category: typeof CATEGORIES[0]
    device: InstrumentPresetKey
}

export type AudioEffectPresetMeta = PresetCommon & {
    category: typeof CATEGORIES[1]
    device: EffectFactories.AudioEffectKeys | PluginDeviceKey.Key
}

export type MidiEffectPresetMeta = PresetCommon & {
    category: typeof CATEGORIES[2]
    device: EffectFactories.MidiEffectKeys | PluginDeviceKey.Key
}

export type RackPresetMeta = PresetCommon & {
    category: typeof CATEGORIES[3]
    instrument: InstrumentPresetKey
}

export type AudioEffectChainPresetMeta = PresetCommon & {
    category: typeof CATEGORIES[4]
}

export type MidiEffectChainPresetMeta = PresetCommon & {
    category: typeof CATEGORIES[5]
}

export type PresetMeta =
    | InstrumentPresetMeta
    | AudioEffectPresetMeta
    | MidiEffectPresetMeta
    | RackPresetMeta
    | AudioEffectChainPresetMeta
    | MidiEffectChainPresetMeta

export type PresetSource = "stock" | "user" | "community"

export type PresetEntry = PresetMeta & { source: PresetSource }
