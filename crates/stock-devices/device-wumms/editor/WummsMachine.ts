import {clamp, DefaultObservableValue, int, isDefined, Option, Terminable, Terminator} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {KeyTouch, KeyView, MachineKeys, MachineKeysFactory} from "../../step-machine/editor/MachineKeys"
import {StepStrips} from "../../step-machine/editor/StepStrip"
import {WummsPattern} from "./WummsPattern"

export type WummsMode = "keys" | "steps" | "touch" | "accent" | "slide" | "active" | "reverse" | "memory" | "write"

const {Bits} = WummsPattern
const ModeBits: Readonly<Partial<Record<WummsMode, int>>> = {
    steps: Bits.on, accent: Bits.accent, slide: Bits.slide, active: Bits.skipped, reverse: Bits.reverse
}
const ModeNames: Readonly<Record<WummsMode, string>> = {
    keys: "KEYS", steps: "STEP", touch: "FX", accent: "ACNT", slide: "SLID", active: "ACT", reverse: "BEND", memory: "MEM", write: "WRIT"
}
// the second functions of the step keys, in their order
const Prints: ReadonlyArray<string> = ["1/4", "1/2", "1/1", "4/3", "2/1", "3/1", "1 OCT\nUP", "2 OCT\nUP", "SUSTAIN",
    "ON/OFF", "CLEAR", "ACT.\nSTEP", "ACCENT", "SLIDE", "BEND\nREV.", "ALL"]
const HeldField = 90
const LiveField = 91
const ValueMillis = 1500

/** what the keys and buttons of one surface (the device or its window) do */
export class WummsMachine {
    readonly mode: DefaultObservableValue<WummsMode>
    /** the next key or button uses its second function */
    readonly func: DefaultObservableValue<boolean>
    readonly recording: DefaultObservableValue<boolean>
    readonly display: DefaultObservableValue<string>
    readonly keys: MachineKeys
    readonly #context: PluginEditorContext
    readonly #touched: Map<int, int> = new Map()
    // knobs being recorded and how many steps each still writes
    readonly #armed: Map<int, int> = new Map()
    readonly #cleared: Map<string, () => void> = new Map()
    readonly #picked: { fingers: int, first: int, last: int } = {fingers: 0, first: 0, last: 0}
    #before: WummsMode = "steps"
    #touchId: int = 0
    #hideValue: Terminable = Terminable.Empty

    constructor(context: PluginEditorContext) {
        const {parameters, project} = context
        const lifecycle = context.lifecycle.own(new Terminator())
        this.#context = context
        this.mode = lifecycle.own(new DefaultObservableValue<WummsMode>("steps"))
        this.func = lifecycle.own(new DefaultObservableValue<boolean>(false))
        this.recording = lifecycle.own(new DefaultObservableValue<boolean>(false))
        this.display = lifecycle.own(new DefaultObservableValue<string>(""))
        this.keys = MachineKeysFactory.create({
            lifecycle, prints: Prints, view: column => this.#view(column), press: column => this.#press(column)
        })
        const keys = this.keys
        const chain = parameters.number("chain")
        const index = parameters.number("patternIndex")
        const bind = StepStrips.rebinding(lifecycle.own(new Terminator()), inner => {
            Array.from({length: WummsPattern.Steps}, (_, slot) => inner.own(WummsPattern.stepOf(context, slot).subscribe(keys.update)))
            keys.update()
        })
        const showMode = () => this.#showMode()
        lifecycle.ownAll(
            index.catchupAndSubscribe(bind),
            index.subscribe(showMode),
            chain.subscribe(() => {
                keys.update()
                showMode()
            }),
            this.mode.catchupAndSubscribe(() => {
                keys.update()
                showMode()
            }),
            this.func.subscribe(keys.update),
            parameters.number("roll").subscribe(keys.update),
            parameters.number("octave").subscribe(keys.update),
            parameters.boolean("sustain").subscribe(keys.update),
            parameters.boolean("motion").subscribe(keys.update),
            this.recording.subscribe(owner => {if (!owner.getValue()) {this.#disarm()}}),
            Terminable.create(() => {
                this.#hideValue.terminate()
                if (this.#touched.size > 0) {project.override(HeldField, 0)}
                this.#disarm()
            })
        )
        WummsPattern.Knobs.forEach((name, knob) => lifecycle.own(parameters.number(name).subscribe(parameter => {
            const {value, unit} = parameter.getPrintValue()
            this.#showValue(`${value}${unit === "%" ? "" : unit}`)
            if (this.recording.getValue() && project.isPlaying.getValue()) {this.#arm(knob)}
        })))
        let shown = -1
        lifecycle.own(project.integers(0, ([slot, pattern]) => {
            keys.play(pattern === index.getValue() ? slot : -1)
            if (slot === shown) {return}
            shown = slot
            if (slot >= 0 && pattern === index.getValue()) {this.#recordMotion(slot)}
        }))
    }

    /** the ACCENT, ACTIVE STEP and MEMORY buttons hold a second function under FUNC */
    pressMode(mode: WummsMode, second: WummsMode = mode): void {
        const target = this.func.getValue() ? second : mode
        this.func.setValue(false)
        const current = this.mode.getValue()
        if (current === "keys" || current === "steps") {this.#before = current}
        this.mode.setValue(current === target ? this.#before : target)
    }

    toggleStepMode(): void {
        this.func.setValue(false)
        this.mode.setValue(this.mode.getValue() === "steps" ? "keys" : "steps")
    }

    togglePlay(): void {
        const {project} = this.#context
        project.play(!project.isPlaying.getValue())
    }

    shiftOctave(direction: -1 | 1): void {
        const {parameters, edit} = this.#context
        const pitch = parameters.number("pitch")
        edit(() => pitch.setValue(clamp(pitch.getValue() + direction * 12, 0, 60)))
    }

    clearMotion(): void {
        const silent = new Array<int>(WummsPattern.Steps * WummsPattern.Groups).fill(0)
        this.#clear("motion", WummsPattern.motion(this.#context), silent, values => WummsPattern.setMotion(this.#context, values))
    }

    #view(column: int): KeyView {
        const context = this.#context
        const {parameters} = context
        const mode = this.mode.getValue()
        const word = WummsPattern.stepOf(context, column).getValue()
        const number = String(column + 1)
        if (this.func.getValue()) {
            const roll = parameters.number("roll").getValue()
            const lit = column < 6 ? roll === column + 1
                : column < 8 ? parameters.number("octave").getValue() === column - 5
                    : column === 8 ? parameters.boolean("sustain").getValue()
                        : column === 9 && parameters.boolean("motion").getValue()
            return {lit, text: number}
        }
        switch (mode) {
            case "keys":
                return {lit: this.#isTouched(column), text: WummsPattern.noteName(column)}
            case "touch":
                return {lit: this.#isTouched(column), text: number}
            case "memory":
            case "write": {
                const first = parameters.number("patternIndex").getValue()
                const last = first + parameters.number("chain").getValue() - 1
                return {lit: WummsPattern.isUsed(context, column), selected: column >= first && column <= last, text: `M${number}`}
            }
            default: {
                const bit = ModeBits[mode] ?? 0
                const note = WummsPattern.noteOf(word)
                const on = WummsPattern.has(word, Bits.on)
                return {
                    lit: WummsPattern.has(word, bit) !== (mode === "active"),
                    dim: WummsPattern.has(word, Bits.skipped),
                    text: on && note > 0 ? WummsPattern.noteName(note) : number
                }
            }
        }
    }

    #press(column: int): KeyTouch {
        if (this.func.getValue()) {
            this.#function(column)
            this.func.setValue(false)
            return {}
        }
        const mode = this.mode.getValue()
        switch (mode) {
            case "keys": return this.#playKey(column)
            case "touch": return this.#touchEffect(column)
            case "memory": return this.#pickMemory(column)
            case "write":
                this.#context.edit(() => WummsPattern.save(this.#context, column))
                this.mode.setValue(this.#before)
                return {}
            default: return this.#paint(column, ModeBits[mode] ?? 0, mode === "steps")
        }
    }

    #paint(start: int, bit: int, pitched: boolean): KeyTouch {
        const context = this.#context
        const value = !WummsPattern.has(WummsPattern.stepOf(context, start).getValue(), bit)
        const note = WummsPattern.noteOf(WummsPattern.stepOf(context, start).getValue())
        const state = {painted: 0, lifted: false}
        const set = (column: int) => {
            const field = WummsPattern.stepOf(context, column)
            context.edit(() => field.setValue(WummsPattern.write(field.getValue(), bit, value)), state.painted === 0)
            state.painted++
        }
        if (!pitched) {set(start)}
        return {
            enter: column => {
                if (state.painted === 0) {set(start)}
                set(column)
            },
            // moving up and down gives the step its own note
            lift: pitched ? semitones => {
                const field = WummsPattern.stepOf(context, start)
                const next = clamp(note + semitones, 0, 48)
                context.edit(() => field.setValue(WummsPattern.withNote(field.getValue(), next) | Bits.on), !state.lifted)
                state.lifted = true
                this.#showValue(WummsPattern.noteName(next))
            } : undefined,
            end: () => {if (state.painted === 0 && !state.lifted) {set(start)}}
        }
    }

    #playKey(start: int): KeyTouch {
        const {project} = this.#context
        const id = this.#touchId++
        const play = (column: int): Terminable => {
            this.#touched.set(id, column)
            this.keys.update()
            this.#recordKey(column)
            return project.audition(WummsPattern.RootKey + column, 0.6)
        }
        const sounding = {note: play(start)}
        return {
            enter: column => {
                const previous = sounding.note
                sounding.note = play(column)
                previous.terminate()
            },
            end: () => {
                sounding.note.terminate()
                this.#touched.delete(id)
                this.keys.update()
            }
        }
    }

    #recordKey(column: int): void {
        if (!this.recording.getValue()) {return}
        const context = this.#context
        const {project} = context
        const slot = WummsPattern.nearest(project.position.getValue(), WummsPattern.words(context))
        if (isDefined(slot)) {
            const field = WummsPattern.stepOf(context, slot)
            context.edit(() => field.setValue(WummsPattern.withNote(field.getValue(), column) | Bits.on))
        }
        // playing a key while ready to record starts the sequence
        if (!project.isPlaying.getValue()) {project.play(true)}
    }

    #touchEffect(start: int): KeyTouch {
        const id = this.#touchId++
        const hold = (column: int) => {
            this.#touched.set(id, column)
            this.#sendTouches()
        }
        hold(start)
        return {
            enter: hold,
            end: () => {
                this.#touched.delete(id)
                this.#sendTouches()
            }
        }
    }

    #sendTouches(): void {
        this.#context.project.override(HeldField, Array.from(this.#touched.values()).reduce((bits, column) => bits | (1 << column), 0))
        this.keys.update()
    }

    #isTouched(column: int): boolean {return Array.from(this.#touched.values()).includes(column)}

    // one key loads a memory, two keys (or a stroke) a chain
    #pickMemory(start: int): KeyTouch {
        const picked = this.#picked
        const add = (column: int) => {
            picked.first = Math.min(picked.first, column)
            picked.last = Math.max(picked.last, column)
        }
        if (picked.fingers++ === 0) {
            picked.first = start
            picked.last = start
        }
        add(start)
        return {
            enter: add,
            end: () => {
                if (--picked.fingers > 0) {return}
                this.#context.edit(() => WummsPattern.load(this.#context, picked.first, picked.last))
                this.#cleared.clear()
                this.mode.setValue(this.#before)
            }
        }
    }

    // FUNC and a step key
    #function(column: int): void {
        const context = this.#context
        const {parameters, edit} = context
        const roll = parameters.number("roll")
        const octave = parameters.number("octave")
        const sustain = parameters.boolean("sustain")
        const motion = parameters.boolean("motion")
        if (column < 6) {return edit(() => roll.setValue(roll.getValue() === column + 1 ? 0 : column + 1))}
        if (column < 8) {return edit(() => octave.setValue(octave.getValue() === column - 5 ? 0 : column - 5))}
        const clearBit = (bit: int) => {
            const words = WummsPattern.words(context)
            this.#clear(String(bit), words, words.map(word => WummsPattern.write(word, bit, false)),
                values => WummsPattern.setWords(context, values))
        }
        switch (column) {
            case 8: return edit(() => sustain.setValue(!sustain.getValue()))
            case 9: return edit(() => motion.setValue(!motion.getValue()))
            case 10: return this.clearMotion()
            case 11: return clearBit(Bits.skipped)
            case 12: return clearBit(Bits.accent)
            case 13: return clearBit(Bits.slide)
            case 14: return clearBit(Bits.reverse)
            default: {
                const words = WummsPattern.words(context)
                return this.#clear("all", words, words.map(() => 0), values => WummsPattern.setWords(context, values))
            }
        }
    }

    // clearing again what is already clear brings it back
    #clear(name: string, values: ReadonlyArray<int>, empty: ReadonlyArray<int>, set: (values: ReadonlyArray<int>) => void): void {
        const {edit} = this.#context
        if (values.every((value, index) => value === empty[index])) {
            Option.wrap(this.#cleared.get(name)).ifSome(restore => edit(restore))
            this.#cleared.delete(name)
        } else {
            this.#cleared.set(name, () => set(values))
            edit(() => set(empty))
        }
    }

    #arm(knob: int): void {
        const started = !this.#armed.has(knob)
        this.#armed.set(knob, this.#armed.get(knob) ?? WummsPattern.words(this.#context).filter(word => !WummsPattern.has(word, Bits.skipped)).length)
        if (started) {this.#sendArmed()}
    }

    #disarm(): void {
        if (this.#armed.size === 0) {return}
        this.#armed.clear()
        this.#sendArmed()
    }

    // a recorded knob follows the hand, not what it moved before
    #sendArmed(): void {
        this.#context.project.override(LiveField, Array.from(this.#armed.keys()).reduce((bits, knob) => bits | (1 << knob), 0))
    }

    #recordMotion(slot: int): void {
        if (this.#armed.size === 0) {return}
        const context = this.#context
        context.edit(() => this.#armed.forEach((_, knob) => WummsPattern.moveKnob(context, slot, knob,
            context.parameters.number(WummsPattern.Knobs[knob]).getUnitValue())), false)
        const before = this.#armed.size
        Array.from(this.#armed).forEach(([knob, steps]) => {
            if (steps <= 1) {this.#armed.delete(knob)} else {this.#armed.set(knob, steps - 1)}
        })
        if (this.#armed.size !== before) {this.#sendArmed()}
        // one round recorded every moved knob
        if (this.#armed.size === 0) {this.recording.setValue(false)}
    }

    #showMode(): void {
        const {parameters} = this.#context
        const mode = this.mode.getValue()
        const first = parameters.number("patternIndex").getValue() + 1
        const chain = parameters.number("chain").getValue()
        this.display.setValue(mode === "memory" || mode === "write" ? ModeNames[mode]
            : chain > 1 ? `${first}-${first + chain - 1}` : ModeNames[mode])
    }

    #showValue(text: string): void {
        this.#hideValue.terminate()
        this.display.setValue(text)
        const id = setTimeout(() => this.#showMode(), ValueMillis)
        this.#hideValue = Terminable.create(() => clearTimeout(id))
    }
}
