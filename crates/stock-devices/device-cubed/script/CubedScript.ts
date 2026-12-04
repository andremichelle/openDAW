import {clamp, panic} from "@opendaw/lib-std"
import type {PluginScriptContext} from "@opendaw/studio-adapters"

const PatternCount = 16
const StepCount = 64

// Cubed's script API (script.d.ts): the sixteen patterns, each with its length, its steps and setSteps
export default (context: PluginScriptContext, facade: object): void => {
    const {box} = context
    const pack = (note: number, active: boolean, slide: boolean, accent: boolean): number =>
        (note & 0x7F) | ((active ? 1 : 0) << 7) | ((slide ? 1 : 0) << 8) | ((accent ? 1 : 0) << 9)
    const boolean = (value: unknown, name: string): boolean => typeof value === "boolean" ? value
        : panic(new TypeError(`${name}: expected a boolean, got ${typeof value}`))
    const stepOf = (pattern: number, index: number): object => {
        const field = context.field(box, `patterns.${pattern}.steps.${index}`)
        const name = `patterns.${pattern}.steps.${index}`
        const bits = (): number => Number(field.getValue())
        const write = (note: number, active: boolean, slide: boolean, accent: boolean) =>
            context.edit(() => field.setValue(pack(note, active, slide, accent)))
        const read = () => {
            const value = bits()
            return {note: value & 0x7F, active: ((value >> 7) & 1) === 1, slide: ((value >> 8) & 1) === 1, accent: ((value >> 9) & 1) === 1}
        }
        return Object.freeze({
            get note(): number {return read().note},
            set note(value: unknown) {
                if (typeof value !== "number" || !Number.isFinite(value)) {panic(new TypeError(`${name}.note: expected a number`))}
                const note = Math.round(Number(value))
                if (note < 0 || note > 127) {panic(new RangeError(`${name}.note: ${note} must be in [0, 127]`))}
                const {active, slide, accent} = read()
                write(note, active, slide, accent)
            },
            get active(): boolean {return read().active},
            set active(value: unknown) {
                const {note, slide, accent} = read()
                write(note, boolean(value, `${name}.active`), slide, accent)
            },
            get slide(): boolean {return read().slide},
            set slide(value: unknown) {
                const {note, active, accent} = read()
                write(note, active, boolean(value, `${name}.slide`), accent)
            },
            get accent(): boolean {return read().accent},
            set accent(value: unknown) {
                const {note, active, slide} = read()
                write(note, active, slide, boolean(value, `${name}.accent`))
            }
        })
    }
    const patterns = Object.freeze(Array.from({length: PatternCount}, (_, pattern) => {
        const steps = Object.freeze(Array.from({length: StepCount}, (_, index) => stepOf(pattern, index)))
        const length = context.field(box, `patterns.${pattern}.length`)
        const target = {
            steps,
            setSteps: (values: unknown): void => context.edit(() => {
                if (!Array.isArray(values)) {return panic(new TypeError("setSteps: expected an array"))}
                if (values.length > steps.length) {return panic(new RangeError(`setSteps: at most ${steps.length} steps`))}
                values.forEach((value, index) => context.apply(steps[index], value))
                length.setValue(clamp(values.length, 1, steps.length))
            })
        }
        context.bind(target, {length})
        return target
    }))
    Object.defineProperty(facade, "patterns", {enumerable: true, value: patterns})
}
