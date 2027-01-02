import {byte, int, Nullable, unitValue, UUID} from "@opendaw/lib-std"
import {AudioFileBox} from "@opendaw/studio-boxes"
import {InstrumentFactories, Sample, Soundfont} from "@opendaw/studio-adapters"
import {EffectFactories, PresetCategory, PresetSource} from "@opendaw/studio-core"
import {CommunityScriptIndex} from "@/community/CommunityScriptIndex"

export type DragCopyHint = { copy?: boolean }
export type DragSample = { type: "sample", sample: Sample } & DragCopyHint
export type DragAudioPart = { type: "audio-part", file: AudioFileBox, start: unitValue, end: unitValue } & DragCopyHint
export type DragSoundfont = { type: "soundfont", soundfont: Soundfont } & DragCopyHint
export type DragFile = {
    type: "file"
    files: ReadonlyArray<File> /* Not accessible while dragging! */
    entries: ReadonlyArray<FileSystemEntry> /* Not accessible while dragging! */
} & DragCopyHint
export type DragDevice = (
    {
        type: "midi-effect" | "audio-effect"
        uuids: ReadonlyArray<UUID.String>
        instrument: Nullable<UUID.String>
    } |
    {
        type: "midi-effect"
        uuids: null
        device: EffectFactories.MidiEffectKeys
    } |
    {
        type: "audio-effect"
        uuids: null
        device: EffectFactories.AudioEffectKeys
    } |
    {
        type: "instrument"
        device: InstrumentFactories.Keys
    } |
    {
        type: "instrument"
        device: null
        uuid: UUID.String
        effects: ReadonlyArray<UUID.String>
    } |
    {
        type: "playfield-slot"
        index: byte
        uuid: string
    }) & DragCopyHint
// One timeline track lane dragged to reorder it among the lanes sharing its device group (same unit, same
// track type, same device).
export type DragTrack = { type: "track", uuid: UUID.String } & DragCopyHint
// One AudioComposite entry dragged to reorder it among its siblings. `composite` scopes the drop so an entry
// only reorders within its OWN composite; `index` is the dragged entry's current order.
export type DragCompositeEntry = {
    type: "composite-entry"
    uuid: UUID.String
    index: int
    composite: UUID.String
} & DragCopyHint
export type DragPreset = {
    type: "preset"
    category: PresetCategory
    source: PresetSource
    uuid: UUID.String
    device: Nullable<InstrumentFactories.Keys>
} & DragCopyHint
export type DragScript = { type: "script", script: CommunityScriptIndex.Entry } & DragCopyHint

// The dragged modulators, reordering them in the modulation panel's list: the whole selection when the one
// under the pointer belongs to it, else that one alone. `index` is the dragged one's own place, which tells
// a drop target which side of itself to mark.
export type DragModulator = {
    type: "modulator"
    uuids: ReadonlyArray<UUID.String>
    index: int
} & DragCopyHint

export type AnyDragData =
    DragSample | DragAudioPart | DragFile | DragDevice | DragTrack | DragSoundfont | DragPreset
    | DragCompositeEntry | DragModulator | DragScript
