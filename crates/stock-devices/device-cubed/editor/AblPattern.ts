import {int, isAbsent, isDefined, isNull, Option, Optional} from "@opendaw/lib-std"
import {CubedStep} from "./CubedStep"

// ABL `.pat` steps: ABL3 `pitch down up accent slide gate`, ABL2 `note gate accent slide` (column orders measured)
export type AblPattern = {
    steps: ReadonlyArray<CubedStep>
    length: int
}

export namespace AblPattern {
    // the MIDI note of pitch 0, verified against captured plugin state (not Cubed's default 60)
    export const BASE_NOTE: int = 36

    const NOTE_NAMES: Record<string, int> = {
        c: 0, "c#": 1, d: 2, "d#": 3, e: 4, f: 5, "f#": 6, g: 7, "g#": 8, a: 9, "a#": 10, b: 11
    }

    // `a#3` or `c-5`, the `-` stands for no accidental
    const parseNoteName = (text: string): Option<int> => {
        const match = text.toLowerCase().match(/^([a-g][#-]?)(-?\d+)$/)
        if (isNull(match)) {return Option.None}
        const semitone: Optional<int> = NOTE_NAMES[match[1].replace("-", "")]
        if (isAbsent(semitone)) {return Option.None}
        const note = semitone + parseInt(match[2], 10) * 12
        return note >= 0 && note <= 127 ? Option.wrap(note) : Option.None
    }

    const flag = (text: Optional<string>): boolean => isDefined(text) && parseInt(text, 10) !== 0

    export const parse = (text: string): AblPattern => {
        const steps: Array<CubedStep> = []
        for (const raw of text.split(/\r?\n/)) {
            const line = raw.trim()
            if (line.length === 0 || line.startsWith(";")) {continue}
            const columns = line.split(/\s+/)
            const named = parseNoteName(columns[0])
            if (named.nonEmpty()) {
                // ABL2: note gate accent slide
                steps.push({
                    note: named.unwrap(),
                    active: flag(columns[1]),
                    accent: flag(columns[2]),
                    slide: flag(columns[3])
                })
                continue
            }
            const pitch = parseInt(columns[0], 10)
            if (!Number.isFinite(pitch)) {continue}
            // ABL3: pitch down up accent slide gate, pitch in semitones above BASE_NOTE
            const octave = (flag(columns[2]) ? 12 : 0) - (flag(columns[1]) ? 12 : 0)
            const note = BASE_NOTE + pitch + octave
            steps.push({
                note: Math.max(0, Math.min(127, note)),
                accent: flag(columns[3]),
                slide: flag(columns[4]),
                active: flag(columns[5])
            })
        }
        return {steps, length: steps.length}
    }
}
