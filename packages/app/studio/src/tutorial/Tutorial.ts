import {byte, int} from "@opendaw/lib-std"
import {ppqn} from "@opendaw/lib-dsp"
import {InstrumentFactories} from "@opendaw/studio-adapters"

// positions count from the start of the region
export type TutorialNote = { readonly pitch: byte, readonly position: ppqn, readonly duration: ppqn }

// "as" names what a step makes, later steps refer to it by that name
export type TutorialAction =
    | { readonly type: "add-instrument", readonly instrument: InstrumentFactories.Keys, readonly as: string }
    | { readonly type: "create-region", readonly instrument: string, readonly bar: int, readonly as: string }
    | { readonly type: "draw-notes", readonly region: string, readonly notes: ReadonlyArray<TutorialNote> }
    | { readonly type: "play" }

export type TutorialStep = { readonly headline: string, readonly text: string, readonly action: TutorialAction }

export type Tutorial = {
    readonly name: string
    readonly steps: ReadonlyArray<TutorialStep>
    readonly closing: string
}
