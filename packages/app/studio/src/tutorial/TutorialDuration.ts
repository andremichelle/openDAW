import {int} from "@opendaw/lib-std"
import {Tutorial, TutorialAction} from "./Tutorial"

export namespace TutorialDuration {
    const WordsPerSecond = 3
    // the instruction shown below the text of a step
    const HintWords = 12
    const RoundTo = 5

    // for somebody who sees the studio for the first time
    export const minutesOf = ({chapters}: Tutorial): int => {
        const seconds = chapters.flatMap(({steps}) => steps).reduce((sum, {text, action}) =>
            sum + (text.split(/\s+/).length + HintWords) / WordsPerSecond + secondsFor(action), 0)
        return Math.max(1, Math.ceil(seconds / 60 / RoundTo)) * RoundTo
    }

    export const toString = (minutes: int): string => `about ${minutes} minutes`

    const secondsFor = (action: TutorialAction): number => {
        switch (action.type) {
            case "place-sample":
            case "choose-sound":
                return 25
            case "add-instrument":
            case "add-plugin":
                return 20
            case "add-effect":
            case "add-midi-effect":
            case "add-script":
                return 15
            case "set-value":
            case "set-key":
                return 12
            case "loop-region":
            case "region-length":
            case "choose-menu":
            case "loop-bars":
            case "set-tempo":
            case "set-volume":
            case "listen":
                return 10
            case "add-chord":
            case "create-region":
            case "rename":
                return 8
            case "draw-notes":
                return action.notes.length * 6
            case "choose-value":
                return 6
            case "loop-on":
                return 5
        }
    }
}
