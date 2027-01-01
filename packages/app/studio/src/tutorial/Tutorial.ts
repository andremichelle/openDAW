import {byte, int} from "@opendaw/lib-std"
import {ppqn} from "@opendaw/lib-dsp"
import {InstrumentFactories} from "@opendaw/studio-adapters"
import {EffectFactories} from "@opendaw/studio-core"

export type TutorialScriptHost = "Werkstatt" | "Spielwerk"

// positions count from the start of the region
export type TutorialNote = { readonly pitch: byte, readonly position: ppqn, readonly duration: ppqn }

// "as" names what a step makes, later steps refer to it by that name
export type TutorialAction =
    | { readonly type: "add-instrument", readonly instrument: InstrumentFactories.Keys, readonly preset?: string, readonly as: string }
    // a plugin instrument, "plugin" is the CLAP id of a WebCLAP or the id of an odPlug. An odPlug called "name" does too,
    // so a tutorial goes on when its WebCLAP was replaced by one.
    | { readonly type: "add-plugin", readonly plugin: string, readonly name: string, readonly as: string }
    | { readonly type: "add-effect", readonly instrument: string, readonly effect: EffectFactories.AudioEffectKeys, readonly preset?: string, readonly as: string }
    | { readonly type: "add-midi-effect", readonly instrument: string, readonly effect: EffectFactories.MidiEffectKeys, readonly preset?: string, readonly as: string }
    // a device script of the openDAW Community, "script" is its id there and "name" the label it gives its device
    | { readonly type: "add-script", readonly instrument: string, readonly effect: TutorialScriptHost, readonly script: int, readonly name: string, readonly as: string }
    // the key at the start of the song, "scale" has a bit for each of its notes
    | { readonly type: "set-key", readonly root: int, readonly scale: int }
    | { readonly type: "set-tempo", readonly bpm: number }
    // a plain chord, "degree" is its step in the key, it fills its bar unless "start" (from the bar line) and "duration" say otherwise
    | { readonly type: "add-chord", readonly bar: int, readonly degree: int, readonly start?: ppqn, readonly duration?: ppqn }
    // a sample of the openDAW library on a track of its own
    | { readonly type: "place-sample", readonly sample: string, readonly name: string, readonly bar: int, readonly as: string }
    | { readonly type: "region-length", readonly region: string, readonly bars: int }
    | { readonly type: "create-region", readonly instrument: string, readonly bar: int, readonly as: string }
    | { readonly type: "draw-notes", readonly region: string, readonly sound?: string, readonly notes: ReadonlyArray<TutorialNote> }
    | { readonly type: "loop-region", readonly region: string, readonly duration: ppqn }
    | { readonly type: "loop-bars", readonly bar: int, readonly bars: int }
    | { readonly type: "loop-on" }
    // in decibels
    | { readonly type: "set-volume", readonly track: string, readonly value: number }
    // a number the user types, a script names its parameters itself, "page" is the tab that shows the control
    | { readonly type: "set-value", readonly device: string, readonly parameter: string, readonly value: number, readonly page?: string }
    // one of the choices the control shows, "choice" says which one
    | { readonly type: "choose-value", readonly device: string, readonly parameter: string, readonly value: number, readonly choice: string, readonly page?: string }
    // a field without a parameter, "menu" says where to click and "choice" what to choose
    | { readonly type: "choose-menu", readonly device: string, readonly field: string, readonly value: int, readonly menu: string, readonly choice: string }
    | { readonly type: "rename", readonly instrument: string, readonly name: string }
    | { readonly type: "listen" }
    // in the window of a WebCLAP, "hint" says where. The plugin has to save the name of its sound.
    // For an odPlug it is the name of a preset, the studio says itself where to find it.
    | { readonly type: "choose-sound", readonly device: string, readonly sound: string, readonly hint: string }

export type TutorialActionOf<TYPE extends TutorialAction["type"]> = Extract<TutorialAction, { readonly type: TYPE }>

export type TutorialInstrumentAction = TutorialActionOf<"add-instrument"> | TutorialActionOf<"add-plugin">

export type TutorialEffectAction = TutorialActionOf<"add-effect" | "add-midi-effect" | "add-script">

export type TutorialStep = { readonly text: string, readonly action: TutorialAction }

export type TutorialChapter = { readonly headline: string, readonly steps: ReadonlyArray<TutorialStep> }

export type Tutorial = {
    readonly version: 1
    readonly name: string
    readonly chapters: ReadonlyArray<TutorialChapter>
    readonly closing: string
}
