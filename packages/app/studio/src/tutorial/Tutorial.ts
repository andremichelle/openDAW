import {byte, int} from "@opendaw/lib-std"
import {ppqn} from "@opendaw/lib-dsp"
import {InstrumentFactories} from "@opendaw/studio-adapters"
import {EffectFactories} from "@opendaw/studio-core"

// positions count from the start of the region
export type TutorialNote = { readonly pitch: byte, readonly position: ppqn, readonly duration: ppqn }

// "as" names what a step makes, later steps refer to it by that name
export type TutorialAction =
    | { readonly type: "add-instrument", readonly instrument: InstrumentFactories.Keys, readonly preset?: string, readonly as: string }
    // a WebCLAP instrument, "plugin" is its CLAP id
    | { readonly type: "add-plugin", readonly plugin: string, readonly name: string, readonly as: string }
    | { readonly type: "add-effect", readonly instrument: string, readonly effect: EffectFactories.AudioEffectKeys, readonly as: string }
    | { readonly type: "add-midi-effect", readonly instrument: string, readonly effect: EffectFactories.MidiEffectKeys, readonly as: string }
    // a plain chord that fills its bar, "degree" is its step in the key
    | { readonly type: "add-chord", readonly bar: int, readonly degree: int }
    // a sample of the openDAW library on a track of its own
    | { readonly type: "place-sample", readonly sample: string, readonly name: string, readonly bar: int, readonly as: string }
    | { readonly type: "region-length", readonly region: string, readonly bars: int }
    | { readonly type: "create-region", readonly instrument: string, readonly bar: int, readonly as: string }
    | { readonly type: "draw-notes", readonly region: string, readonly sound?: string, readonly notes: ReadonlyArray<TutorialNote> }
    | { readonly type: "loop-region", readonly region: string, readonly duration: ppqn }
    | { readonly type: "loop-bars", readonly bar: int, readonly bars: int }
    | { readonly type: "loop-on" }
    // a number the user types, "page" is the tab that shows the control
    | { readonly type: "set-value", readonly device: string, readonly parameter: string, readonly value: number, readonly page?: string }
    // one of the choices the control shows, "choice" says which one
    | { readonly type: "choose-value", readonly device: string, readonly parameter: string, readonly value: number, readonly choice: string, readonly page?: string }
    // a field without a parameter, "menu" says where to click and "choice" what to choose
    | { readonly type: "choose-menu", readonly device: string, readonly field: string, readonly value: int, readonly menu: string, readonly choice: string }
    | { readonly type: "rename", readonly instrument: string, readonly name: string }
    | { readonly type: "listen" }

export type TutorialActionOf<TYPE extends TutorialAction["type"]> = Extract<TutorialAction, { readonly type: TYPE }>

export type TutorialInstrumentAction = TutorialActionOf<"add-instrument"> | TutorialActionOf<"add-plugin">

export type TutorialEffectAction = TutorialActionOf<"add-effect"> | TutorialActionOf<"add-midi-effect">

export type TutorialStep = { readonly text: string, readonly action: TutorialAction }

export type TutorialChapter = { readonly headline: string, readonly steps: ReadonlyArray<TutorialStep> }

export type Tutorial = {
    readonly version: 1
    readonly name: string
    readonly chapters: ReadonlyArray<TutorialChapter>
    readonly closing: string
}
