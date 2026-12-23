import {int, Option} from "@opendaw/lib-std"
import {ChordDetection, Harmony, MidiKeys, ppqn, PPQN} from "@opendaw/lib-dsp"
import {NoteFact} from "./HistoryFacts"

export namespace HistoryWording {
    const Durations: ReadonlyMap<ppqn, string> = new Map([
        [PPQN.Bar, "1/1"], [PPQN.Bar / 2, "1/2"], [PPQN.Quarter, "1/4"],
        [PPQN.Quarter / 2, "1/8"], [PPQN.SemiQuaver, "1/16"], [PPQN.SemiQuaver / 2, "1/32"]
    ])

    export const plural = (count: int, noun: string): string => count === 1 ? `1 ${noun}` : `${count} ${noun}s`

    export const position = ({bars, beats, semiquavers, ticks}: ReturnType<typeof PPQN.toParts>): string => {
        return [
            `bar ${bars + 1}`,
            ...(beats > 0 || semiquavers > 0 || ticks > 0 ? [`beat ${beats + 1}`] : []),
            ...(semiquavers > 0 || ticks > 0 ? [`sixteenth ${semiquavers + 1}`] : []),
            ...(ticks > 0 ? [plural(ticks, "tick")] : [])
        ].join(", ")
    }

    export const duration = (value: ppqn, [nominator, denominator]: Readonly<[int, int]>): string => {
        const bar = PPQN.fromSignature(nominator, denominator)
        const beat = PPQN.fromSignature(1, denominator)
        if (value > 0 && value % bar === 0) {return plural(value / bar, "bar")}
        return Durations.get(value) ?? (value % beat === 0
            ? plural(value / beat, "beat")
            : value % PPQN.SemiQuaver === 0 ? `${value / PPQN.SemiQuaver}/16` : plural(value, "tick"))
    }

    export const pitch = (value: int): string => MidiKeys.toFullString(value)

    const article = (name: string): string => /^[AEF]/.test(name) ? "an" : "a"

    export const note = ({pitch: key, start, length}: NoteFact): string =>
        `Draw ${article(pitch(key))} ${pitch(key)} at ${start}, ${length} long`

    export const chord = (notes: ReadonlyArray<NoteFact>): string => {
        const {start} = notes.reduce((first, note) => note.position < first.position ? note : first)
        const classes = notes.reduce((bits, note) => bits | (1 << (note.pitch % 12)), 0)
        const weights = Array.from({length: 12}, (_, index) => (classes >> index) & 1)
        const bass = Math.min(...notes.map(note => note.pitch))
        const name = ChordDetection.detectChord(weights, bass)
            .flatMap(({root, bits}) => nameOf(root, bits, classes))
        return `Draw ${name.mapOr(value => `${article(value)} ${value} chord`, "a chord")} at ${start}`
    }

    const nameOf = (root: int, bits: int, classes: int) => {
        const rotated = Array.from({length: 12}, (_, index) => ((bits >> index) & 1) << ((root + index) % 12))
            .reduce((mask, bit) => mask | bit, 0)
        const shape = Harmony.ChordShapes.find(candidate => candidate.bits === bits)
        return Option.wrap(rotated === classes ? shape : undefined)
            .map(({name}) => `${MidiKeys.Names.English[root]} ${name.toLowerCase()}`)
    }
}
