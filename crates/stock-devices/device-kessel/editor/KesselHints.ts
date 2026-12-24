import {isDefined, Lifecycle} from "@opendaw/lib-std"
import type {InfoLine} from "../../synth-parts/editor/InfoLine"

/** what the knobs do in plain words, the voices share theirs */
export namespace KesselHints {
    const All: ReadonlyArray<readonly [ends: string, title: string, text: string]> = [
        ["accent", "Accent", "Wie viel lauter die Schritte sind, die auf AC gesetzt sind"],
        ["volume", "Volume", "Lautstärke von Kessel"],
        ["kickTone", "Tone", "Wie stark der Anschlag der Kick klickt"],
        ["snareTone", "Tone", "Links tief und hohl, rechts hell"],
        ["Tone", "Tone", "Links dunkel, rechts hell"],
        ["Level", "Level", "Lautstärke dieser Trommel"],
        ["Tune", "Tune", "Links tiefer, rechts höher"],
        ["Snappy", "Snappy", "Wie stark der Teppich der Snare rasselt"],
        ["Decay", "Decay", "Links kurz und trocken, rechts klingt es lange aus"]
    ]

    export const Start: readonly [string, string] = ["Tipp", "Leg den Finger auf einen Regler, dann steht hier, was er macht"]

    export const explain = (info: InfoLine, lifecycle: Lifecycle, path: string, control: HTMLElement): HTMLElement => {
        const hint = All.find(([ends]) => path.endsWith(ends))
        return isDefined(hint) ? info.explain(lifecycle, control, hint[1], hint[2]) : control
    }
}
