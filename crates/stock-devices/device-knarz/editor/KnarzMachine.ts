import {clamp, DefaultObservableValue, int, isDefined, Terminable, Terminator} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {KeyTouch, KeyView, MachineKeys, MachineKeysFactory} from "../../step-machine/editor/MachineKeys"
import {MachineClears} from "../../step-machine/editor/MachineClears"
import {MachineDisplay} from "../../step-machine/editor/MachineDisplay"
import {MachineShift} from "../../step-machine/editor/MachineShift"
import {StepStrips} from "../../step-machine/editor/StepStrip"
import {KnarzPattern} from "./KnarzPattern"

export type KnarzMode = "keys" | "steps" | "slide" | "active" | "stepRec" | "memory" | "write"

const {Bits, Steps, LowestKey} = KnarzPattern
const ModeNames: Readonly<Record<KnarzMode, string>> = {
    keys: "KEYS", steps: "STEP", slide: "SLID", active: "ACT", stepRec: "SREC", memory: "MEM", write: "WRIT"
}
// the second functions of the step keys, in their order
const Prints: ReadonlyArray<string> = ["1·2·3", "1+2·3", "1+2+3", "AMP", "PITCH", "CUT\nOFF", "TRI /\nSQUARE", "SAW /\nSQ. 1", "SAW /\nSQ. 2",
    "SAW /\nSQ. 3", "SUS\nTAIN", "AMP\nEG", "SLIDE", "ACT.\nSTEP", "PART", "ALL"]
const Switches: Readonly<Record<int, string>> = {3: "lfoAmp", 4: "lfoPitch", 5: "lfoCutoff", 10: "sustain", 11: "ampEg"}
const Waves: Readonly<Record<int, string>> = {6: "lfoWave", 7: "wave1", 8: "wave2", 9: "wave3"}
const Knobs: ReadonlyArray<string> = ["octave", "peak", "cutoff", "attack", "decay", "egInt", "lfoRate", "lfoInt", "pitch1", "pitch2", "pitch3", "volume"]
const Legends: ReadonlyArray<readonly [string, int]> = [["VCO GROUP", 3], ["LFO TARGET", 3], ["LFO", 1], ["VCO WAVE", 3], ["EG", 2], ["CLEAR", 4]]
const KeysField = 90

/** what the keys and buttons of one surface (the device or its window) do */
export class KnarzMachine {
    readonly mode: DefaultObservableValue<KnarzMode>
    /** the next key or button uses its second function */
    readonly shift: MachineShift
    readonly recording: DefaultObservableValue<boolean>
    /** the oscillator the keys play and edit, with its group */
    readonly oscillator: DefaultObservableValue<int>
    readonly display: MachineDisplay
    readonly keys: MachineKeys
    readonly #context: PluginEditorContext
    readonly #clears: MachineClears
    readonly #touched: Map<int, int> = new Map()
    #before: KnarzMode
    #touchId: int = 0
    #lastNote: int = 12
    // the step that step recording writes next
    #cursor: int = 0

    constructor(context: PluginEditorContext) {
        const {parameters, project} = context
        const lifecycle = context.lifecycle.own(new Terminator())
        this.#context = context
        this.#clears = new MachineClears(context)
        // without steps the keys are heard at once
        this.#before = KnarzPattern.isUsed(context, parameters.number("patternIndex").getValue()) ? "steps" : "keys"
        this.mode = lifecycle.own(new DefaultObservableValue<KnarzMode>(this.#before))
        this.shift = new MachineShift(lifecycle)
        this.recording = lifecycle.own(new DefaultObservableValue<boolean>(false))
        this.oscillator = lifecycle.own(new DefaultObservableValue<int>(0))
        this.display = new MachineDisplay(lifecycle, () => this.#modeText())
        this.keys = MachineKeysFactory.create({
            lifecycle, prints: Prints, legends: Legends, active: column => this.#isActive(column), view: column => this.#view(column), press: column => this.#press(column)
        })
        const keys = this.keys
        const index = parameters.number("patternIndex")
        const update = () => {
            keys.update()
            this.display.rest()
        }
        const bind = StepStrips.rebinding(lifecycle.own(new Terminator()), inner => {
            Array.from({length: Steps * KnarzPattern.Lanes}, (_, step) =>
                inner.own(KnarzPattern.stepOf(context, 0, step).subscribe(keys.update)))
            update()
        })
        lifecycle.ownAll(
            index.catchupAndSubscribe(bind),
            this.mode.catchupAndSubscribe(() => {
                update()
                keys.play(this.mode.getValue() === "stepRec" ? this.#cursor : -1)
            }),
            this.shift.active.subscribe(keys.update),
            this.oscillator.subscribe(update),
            parameters.number("group").subscribe(update),
            ...Object.values(Switches).map(name => parameters.boolean(name).subscribe(keys.update)),
            ...Object.values(Waves).map(name => parameters.number(name).subscribe(keys.update)),
            ...Knobs.map(name => parameters.number(name).subscribe(parameter => {
                const {value, unit} = parameter.getPrintValue()
                this.display.show(`${value}${unit === "%" ? "" : unit}`)
                keys.update()
            })),
            project.integers(0, slots => {
                if (this.mode.getValue() === "stepRec") {return}
                keys.play(slots[KnarzPattern.Lanes] === index.getValue() ? slots[this.lane()] : -1)
            }),
            Terminable.create(() => {if (this.#touched.size > 0) {project.override(KeysField, 0)}})
        )
    }

    /** the sequence the keys edit */
    lane(): int {return KnarzPattern.laneOf(this.#context.parameters.number("group").getValue(), this.oscillator.getValue())}

    isSelected(oscillator: int): boolean {
        const group = this.#context.parameters.number("group").getValue()
        return KnarzPattern.laneOf(group, oscillator) === this.lane()
    }

    pressFunc(): void {
        const mode = this.mode.getValue()
        // FUNC leaves the modes it entered
        if (mode === "slide" || mode === "active" || mode === "stepRec") {
            this.mode.setValue(this.#before)
        } else {
            this.shift.press()
        }
    }

    pressMemory(): void {this.#enter(this.shift.take() ? "write" : "memory")}

    pressStepMode(): void {
        if (this.shift.take()) {return this.#enter("slide")}
        this.mode.setValue(this.mode.getValue() === "steps" ? "keys" : "steps")
    }

    pressPlay(): void {
        if (this.shift.take()) {return this.#enter("active")}
        if (this.mode.getValue() === "stepRec") {return this.#playStep()}
        const {project} = this.#context
        const starts = !project.isPlaying.getValue()
        project.play(starts)
        if (starts && !KnarzPattern.isUsed(this.#context, this.#context.parameters.number("patternIndex").getValue())) {this.display.show("EMPTY")}
    }

    pressRecord(): void {
        if (this.shift.take()) {
            this.#cursor = 0
            this.recording.setValue(false)
            return this.#enter("stepRec")
        }
        if (this.mode.getValue() === "stepRec") {
            const {edit} = this.#context
            const field = this.#step(this.#cursor)
            edit(() => field.setValue(KnarzPattern.write(KnarzPattern.write(field.getValue(), Bits.on, false), Bits.slide, false)))
            return this.#advance()
        }
        this.recording.setValue(!this.recording.getValue())
        // recording is played on the keyboard
        if (this.recording.getValue()) {this.mode.setValue("keys")}
    }

    pressOscillator(oscillator: int): void {
        const {parameters, edit} = this.#context
        if (this.shift.take()) {
            const mute = parameters.boolean(`mute${oscillator + 1}`)
            edit(() => mute.setValue(!mute.getValue()))
        } else {
            this.oscillator.setValue(oscillator)
        }
    }

    #enter(mode: KnarzMode): void {
        const current = this.mode.getValue()
        if (current === "keys" || current === "steps") {this.#before = current}
        this.mode.setValue(current === mode ? this.#before : mode)
    }

    #step(slot: int) {return KnarzPattern.stepOf(this.#context, this.lane(), slot)}

    #noteAt(column: int): int {return this.#context.parameters.number("octave").getValue() * 12 + column}

    // whether the function FUNC gives a key is on
    #isActive(column: int): boolean {
        const {parameters} = this.#context
        const toggle = Switches[column]
        const wave = Waves[column]
        return isDefined(toggle) ? parameters.boolean(toggle).getValue()
            : isDefined(wave) ? parameters.number(wave).getValue() === 1 : parameters.number("group").getValue() === column
    }

    #view(column: int): KeyView {
        const context = this.#context
        const {parameters} = context
        const mode = this.mode.getValue()
        const number = String(column + 1)
        if (this.shift.active.getValue()) {
            return {lit: this.#isActive(column), text: number}
        }
        switch (mode) {
            case "keys":
            case "stepRec":
                return {lit: Array.from(this.#touched.values()).includes(column), text: KnarzPattern.noteName(this.#noteAt(column))}
            case "memory":
            case "write": {
                if (column >= KnarzPattern.Count) {return {lit: false, dim: true, text: number}}
                return {
                    lit: KnarzPattern.isUsed(context, column), selected: column === KnarzPattern.current(context), text: `M${number}`
                }
            }
            default: {
                const word = this.#step(column).getValue()
                const on = KnarzPattern.has(word, Bits.on)
                const skipped = KnarzPattern.has(word, Bits.skipped)
                return {
                    lit: mode === "steps" ? on : mode === "slide" ? KnarzPattern.has(word, Bits.slide) : !skipped,
                    dim: skipped, text: on ? KnarzPattern.noteName(KnarzPattern.noteOf(word)) : number
                }
            }
        }
    }

    #press(column: int): KeyTouch {
        const {edit} = this.#context
        if (this.shift.take()) {
            this.#function(column)
            return {}
        }
        const mode = this.mode.getValue()
        switch (mode) {
            case "keys":
            case "stepRec": return this.#playKey(column)
            case "memory":
            case "write":
                if (column < KnarzPattern.Count) {
                    edit(() => mode === "write" ? KnarzPattern.save(this.#context, column) : KnarzPattern.load(this.#context, column))
                    this.#clears.forget()
                    this.mode.setValue(this.#before)
                }
                return {}
            case "steps": return this.#paint(column, Bits.on, true)
            case "slide": return this.#paint(column, Bits.slide, false)
            case "active": return this.#paint(column, Bits.skipped, false)
        }
    }

    #paint(start: int, bit: int, pitched: boolean): KeyTouch {
        const {edit} = this.#context
        const word = this.#step(start).getValue()
        const value = !KnarzPattern.has(word, bit)
        const note = this.#pitched(word)
        const state = {painted: 0, lifted: false}
        const set = (column: int) => {
            const field = this.#step(column)
            const next = KnarzPattern.write(field.getValue(), bit, value)
            edit(() => field.setValue(pitched && value ? KnarzPattern.withNote(next, this.#pitched(next)) : next), state.painted === 0)
            state.painted++
        }
        if (!pitched) {set(start)}
        return {
            enter: column => {
                if (state.painted === 0) {set(start)}
                set(column)
            },
            // moving up and down gives the step another note
            lift: pitched ? semitones => {
                const field = this.#step(start)
                const next = clamp(note + semitones, 0, 87)
                edit(() => field.setValue(KnarzPattern.withNote(field.getValue(), next) | Bits.on), !state.lifted)
                state.lifted = true
                this.#lastNote = next
                this.display.show(KnarzPattern.noteName(next))
            } : undefined,
            end: () => {if (state.painted === 0 && !state.lifted) {set(start)}}
        }
    }

    // a new step gets the note played last
    #pitched(word: int): int {return KnarzPattern.has(word, Bits.pitched) ? KnarzPattern.noteOf(word) : this.#lastNote}

    #playKey(start: int): KeyTouch {
        const {project, parameters} = this.#context
        const id = this.#touchId++
        const play = (column: int, slides: boolean): Terminable => {
            const note = this.#noteAt(column)
            project.override(KeysField, KnarzPattern.maskOf(parameters.number("group").getValue(), this.lane()))
            this.#touched.set(id, column)
            this.#lastNote = note
            this.keys.update()
            this.display.show(KnarzPattern.noteName(note))
            this.#recordKey(note, slides)
            return project.audition(LowestKey + note, 0.8)
        }
        const sounding = {note: play(start, this.#touched.size > 0)}
        return {
            enter: column => {
                const previous = sounding.note
                sounding.note = play(column, true)
                previous.terminate()
            },
            end: () => {
                sounding.note.terminate()
                this.#touched.delete(id)
                this.keys.update()
                if (this.#touched.size > 0) {return}
                project.override(KeysField, 0)
                if (this.mode.getValue() === "stepRec") {this.#advance()}
            }
        }
    }

    #recordKey(note: int, slides: boolean): void {
        const context = this.#context
        const {project, edit} = context
        const write = (slot: int) => {
            const field = this.#step(slot)
            field.setValue(KnarzPattern.withNote(field.getValue(), note) | Bits.on)
        }
        if (this.mode.getValue() === "stepRec") {return edit(() => write(this.#cursor))}
        if (!this.recording.getValue()) {return}
        const active = KnarzPattern.words(context, this.lane()).flatMap((word, slot) => KnarzPattern.has(word, Bits.skipped) ? [] : [slot])
        if (active.length > 0) {
            const nearest = Math.round(project.position.getValue() / KnarzPattern.StepPulses) % active.length
            edit(() => {
                write(active[nearest])
                if (!slides) {return}
                const before = this.#step(active[(nearest + active.length - 1) % active.length])
                before.setValue(before.getValue() | Bits.slide)
            })
        }
        // playing a key while ready to record starts the sequence
        if (!project.isPlaying.getValue()) {project.play(true)}
    }

    #playStep(): void {
        const {project, parameters} = this.#context
        const word = this.#step(this.#cursor).getValue()
        if (KnarzPattern.has(word, Bits.on)) {
            project.override(KeysField, KnarzPattern.maskOf(parameters.number("group").getValue(), this.lane()))
            project.audition(LowestKey + KnarzPattern.noteOf(word), 0.8, KnarzPattern.StepPulses)
            project.override(KeysField, 0)
        }
        this.#advance()
    }

    #advance(): void {
        this.#cursor = (this.#cursor + 1) % Steps
        this.keys.play(this.#cursor)
    }

    // FUNC and a step key
    #function(column: int): void {
        const context = this.#context
        const {parameters, edit} = context
        if (column < 3) {return edit(() => parameters.number("group").setValue(column))}
        const name = Switches[column]
        if (isDefined(name)) {
            const toggle = parameters.boolean(name)
            return edit(() => toggle.setValue(!toggle.getValue()))
        }
        const wave = Waves[column]
        if (isDefined(wave)) {
            const choice = parameters.number(wave)
            return edit(() => choice.setValue(1 - choice.getValue()))
        }
        const lane = this.lane()
        const clearLane = (change: (word: int) => int) => {
            const words = KnarzPattern.words(context, lane)
            this.#clears.clear(`${column}-${lane}`, words, words.map(change), values => KnarzPattern.setWords(context, lane, values))
        }
        switch (column) {
            case 12: return clearLane(word => KnarzPattern.write(word, Bits.slide, false))
            case 13: return clearLane(word => KnarzPattern.write(word, Bits.skipped, false))
            case 14: return clearLane(() => 0)
            default: {
                const words = KnarzPattern.all(context)
                return this.#clears.clear("all", words, words.map(() => 0), values => KnarzPattern.setAll(context, values))
            }
        }
    }

    #modeText(): string {return ModeNames[this.mode.getValue()]}
}
