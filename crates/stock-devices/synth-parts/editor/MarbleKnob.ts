import {unitValue} from "@opendaw/lib-std"

/** what a marble is called and does, in plain words */
export type MarbleKnob = {
    readonly label: string
    readonly hint: string
    /** names what it chooses from */
    readonly steps?: ReadonlyArray<string>
}

export namespace MarbleKnob {
    /** the name of the step a knob from 0 to 1 is on */
    export const stepOf = (steps: ReadonlyArray<string>, value: unitValue): string => steps[Math.min(Math.floor(value * steps.length), steps.length - 1)]
}
