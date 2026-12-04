import {clamp, int, isDefined, panic} from "@opendaw/lib-std"
import {Guitar} from "@opendaw/lib-dsp"
import type {PluginScriptContext} from "@opendaw/studio-adapters"
import {GuitarPatterns} from "../editor/GuitarPatterns"

// WASM CONTRACT: the index is the stroke kind of `GuitarPatterns`
const Strokes: ReadonlyArray<string> = ["rest", "down", "up", "mute", "chuck", "bass", "alternate", "pick", "stop", "chop"]

// Guitar's script API (script.d.ts): the pattern slots with their steps, the chord shapes and the custom tuning
export default (context: PluginScriptContext, facade: object): void => {
    const {box} = context
    const number = (path: string) => context.number(box, path)
    // a value of a range is clamped into it, as every scripted value
    const integer = (value: unknown, min: int, max: int, name: string): int => {
        if (typeof value !== "number" || !Number.isFinite(value)) {return panic(new TypeError(`${name}: expected a number`))}
        return clamp(Math.round(value), min, max)
    }
    // an index outside the list is refused
    const indexOf = (value: unknown, length: int, name: string): int => {
        if (typeof value !== "number" || !Number.isFinite(value)) {return panic(new TypeError(`${name}: expected a number`))}
        const result = Math.round(value)
        return result >= 0 && result < length ? result : panic(new RangeError(`${name}: ${result} must be in [0, ${length - 1}]`))
    }
    const patternOf = (index: int) => GuitarPatterns.slot(path => number(path), index)
    const stepOf = (slot: int, index: int): object => {
        const pattern = patternOf(slot)
        const name = `patterns.${slot}.steps.${index}`
        const write = (procedure: () => void) => context.edit(() => {
            procedure()
            pattern.library.setValue(-1)
        })
        return Object.freeze({
            get stroke(): string {return Strokes[pattern.kinds[index].getValue()] ?? "rest"},
            set stroke(value: unknown) {
                const kind = Strokes.indexOf(String(value))
                if (typeof value !== "string" || kind < 0) {panic(new TypeError(`${name}.stroke: expected one of ${Strokes.join(", ")}`))}
                write(() => GuitarPatterns.setStroke(pattern, index, kind))
            },
            get strings(): int {return pattern.strings[index].getValue()},
            set strings(value: unknown) {write(() => pattern.strings[index].setValue(integer(value, 0, 63, `${name}.strings`)))},
            get velocity(): int {return pattern.velocities[index].getValue()},
            set velocity(value: unknown) {write(() => pattern.velocities[index].setValue(integer(value, 0, 100, `${name}.velocity`)))},
            get speed(): int {return pattern.speeds[index].getValue()},
            set speed(value: unknown) {write(() => pattern.speeds[index].setValue(integer(value, 0, 100, `${name}.speed`)))},
            get bends(): ReadonlyArray<int> {
                return Array.from({length: 6}, (_, string) => GuitarPatterns.bendOf(pattern.bends[index].getValue(), string))
            },
            set bends(values: unknown) {
                if (!Array.isArray(values) || values.length !== 6) {panic(new RangeError(`${name}.bends: expected 6 amounts`))}
                const amounts: ReadonlyArray<unknown> = Array.isArray(values) ? values : []
                write(() => pattern.bends[index].setValue(amounts.reduce((packed: int, value, string) =>
                    GuitarPatterns.withBend(packed, string, integer(value, 0, 4, `${name}.bends.${string}`)), 0)))
            }
        })
    }
    const patterns = Object.freeze(Array.from({length: GuitarPatterns.SlotCount}, (_, slot) => {
        const pattern = patternOf(slot)
        const steps = Object.freeze(Array.from({length: GuitarPatterns.StepCount}, (_, index) => stepOf(slot, index)))
        return Object.freeze({
            steps,
            get length(): int {return pattern.length.getValue()},
            set length(value: unknown) {
                context.edit(() => GuitarPatterns.setLength(pattern, integer(value, 1, GuitarPatterns.StepCount, `patterns.${slot}.length`)))
            },
            setSteps: (values: unknown): void => context.edit(() => {
                if (!Array.isArray(values)) {return panic(new TypeError("setSteps: expected an array"))}
                if (values.length > steps.length) {return panic(new RangeError(`setSteps: at most ${steps.length} steps`))}
                if (values.length === 0) {return panic(new RangeError("setSteps: at least one step"))}
                values.forEach((value: unknown, index: int) => {
                    const {stroke, ...rest} = Object(value)
                    if (isDefined(stroke)) {Reflect.set(steps[index], "stroke", stroke)}
                    context.apply(steps[index], rest)
                })
                GuitarPatterns.setLength(pattern, values.length)
            }),
            load: (name: unknown): void => {
                if (typeof name !== "string") {return panic(new TypeError("load: expected a string"))}
                const library = GuitarPatterns.Library.findIndex(entry => entry.name === name)
                if (library < 0) {return panic(new RangeError(`load: no pattern named '${name}'`))}
                context.edit(() => GuitarPatterns.load(pattern, library))
            }
        })
    }))
    const shapeCount = 16
    Object.defineProperties(facade, {
        patterns: {enumerable: true, value: patterns},
        patternNames: {enumerable: true, get: () => GuitarPatterns.Library.map(({name}) => name)},
        shapes: {enumerable: true, get: () => Array.from({length: shapeCount}, (_, index) => Guitar.unpackShape(number(`shapes.${index}`).getValue()))},
        notes: {enumerable: true, get: () => Array.from({length: Guitar.Strings}, (_, string) => number(`notes.${string}`).getValue())},
        setShape: {
            value: (index: unknown, frets: unknown): void => {
                const slot = indexOf(index, shapeCount, "setShape")
                if (!Array.isArray(frets) || frets.length !== Guitar.Strings) {
                    return panic(new RangeError(`setShape: expected ${Guitar.Strings} frets`))
                }
                const checked = frets.map((fret: unknown, string: int) => integer(fret, -1, Guitar.MaxFret, `setShape.frets.${string}`))
                context.edit(() => number(`shapes.${slot}`).setValue(Guitar.packShape(checked)))
            }
        },
        setNotes: {
            value: (notes: unknown): void => {
                if (!Array.isArray(notes) || notes.length !== Guitar.Strings) {
                    return panic(new RangeError(`setNotes: expected ${Guitar.Strings} notes`))
                }
                const checked = notes.map((note: unknown, string: int) => {
                    const value = integer(note, Guitar.Off, Guitar.HighestNote, `setNotes.${string}`)
                    return value === Guitar.Off ? value : Math.max(Guitar.LowestNote, value)
                })
                context.edit(() => checked.forEach((note, string) => number(`notes.${string}`).setValue(note)))
            }
        }
    })
}
