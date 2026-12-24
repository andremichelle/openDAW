import {DefaultObservableValue, int, isDefined, isNull, Nullable, Terminable, Terminator} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {KeyTouch, KeyView, MachineKeys, MachineKeysFactory} from "../../step-machine/editor/MachineKeys"
import {MachineClears} from "../../step-machine/editor/MachineClears"
import {MachineDisplay} from "../../step-machine/editor/MachineDisplay"
import {MachineShift} from "../../step-machine/editor/MachineShift"
import {StepStrips} from "../../step-machine/editor/StepStrip"
import {SchnipselPattern} from "./SchnipselPattern"

export type SchnipselMode = "keys" | "steps" | "mute" | "solo" | "reverse" | "reverb" | "loop" | "active" | "jump" | "record" | "memory" | "write"

const {Parts, Steps} = SchnipselPattern
const ModeNames: Readonly<Record<SchnipselMode, string>> = {
    keys: "PLAY", steps: "STEP", mute: "MUTE", solo: "SOLO", reverse: "REVERSE", reverb: "REVERB", loop: "LOOP", active: "ACTIVE",
    jump: "JUMP", record: "REC", memory: "MEMORY", write: "WRITE"
}
const ModeSwitches: Readonly<Partial<Record<SchnipselMode, string>>> = {reverse: "Reverse", reverb: "Reverb", loop: "Loop"}
// the second functions of the step keys, in their order
const Prints: ReadonlyArray<string> = [...new Array<string>(Parts).fill(""), "ON/OFF", "ON/OFF", "CLEAR", "ACT.\nSTEP", "PART", "ALL"]
const Legends: ReadonlyArray<readonly [string, int]> = [["PART", 8], ["ALT", 2], ["LOOP", 1], ["MOTION SEQ.", 2], ["CLEAR", 3]]
const LiveField = 91
const JumpField = 92
const Velocity = 0.9

/** what the keys and buttons of one surface (the device or its window) do */
export class SchnipselMachine {
    readonly mode: DefaultObservableValue<SchnipselMode>
    /** the next key or button uses its second function */
    readonly shift: MachineShift
    readonly recording: DefaultObservableValue<boolean>
    readonly display: MachineDisplay
    readonly keys: MachineKeys
    readonly #context: PluginEditorContext
    readonly #touched: Map<int, int> = new Map()
    // knobs being recorded and how many steps each still writes
    readonly #armed: Map<int, int> = new Map()
    // steps held down and the knobs moved meanwhile, with their values before
    readonly #held: Map<int, int> = new Map()
    readonly #lent: Map<int, number> = new Map()
    // hits recorded ahead of their step, written once it has played
    #pending: ReadonlyArray<{ part: int, slot: int }> = []
    readonly #clears: MachineClears
    readonly #picked: { fingers: int, first: int, last: int } = {fingers: 0, first: 0, last: 0}
    #before: "keys" | "steps"
    #leaves: boolean = false
    #cursor: int = 0
    #jumped: Nullable<int> = null
    #playing: int = -1
    #touchId: int = 0

    constructor(context: PluginEditorContext) {
        const {parameters, project} = context
        const lifecycle = context.lifecycle.own(new Terminator())
        this.#context = context
        // without steps the keys are heard at once
        this.#before = SchnipselPattern.isUsed(context, SchnipselPattern.current(context)) ? "steps" : "keys"
        this.mode = lifecycle.own(new DefaultObservableValue<SchnipselMode>(this.#before))
        this.shift = new MachineShift(lifecycle)
        this.recording = lifecycle.own(new DefaultObservableValue<boolean>(false))
        this.display = new MachineDisplay(lifecycle, () => this.#modeText())
        this.#clears = new MachineClears(context)
        this.keys = MachineKeysFactory.create({
            lifecycle, prints: Prints, legends: Legends, dark: true, active: column => this.#isActive(column),
            view: column => this.#view(column), press: column => this.#press(column)
        })
        const keys = this.keys
        const index = parameters.number("patternIndex")
        const part = SchnipselPattern.selected(context)
        const bindPattern = StepStrips.rebinding(lifecycle.own(new Terminator()), inner => {
            Array.from({length: Parts}, (_, part) => inner.own(SchnipselPattern.stepsOf(context, part).subscribe(keys.update)))
            inner.own(SchnipselPattern.skippedOf(context).subscribe(keys.update))
            keys.update()
        })
        const bindPart = StepStrips.rebinding(lifecycle.own(new Terminator()), inner => {
            this.#disarm()
            this.#held.clear()
            this.#lent.clear()
            const values = new Map(SchnipselPattern.Knobs.map((name, knob) => [knob, SchnipselPattern.knobOf(context, part.getValue(), name).getValue()]))
            SchnipselPattern.Knobs.forEach((name, knob) => inner.own(SchnipselPattern.knobOf(context, part.getValue(), name).subscribe(parameter => {
                this.#print(parameter)
                const before = values.get(knob) ?? 0
                values.set(knob, parameter.getValue())
                this.#moveKnob(knob, before)
            })))
            inner.ownAll(
                SchnipselPattern.knobOf(context, part.getValue(), "Delay").subscribe(parameter => this.#print(parameter)),
                SchnipselPattern.knobOf(context, part.getValue(), "Sample").subscribe(() => this.display.show(this.#soundText()))
            )
            keys.update()
        })
        const showMode = () => {
            keys.update()
            this.display.rest()
        }
        lifecycle.ownAll(
            index.catchupAndSubscribe(bindPattern),
            index.subscribe(showMode),
            part.catchupAndSubscribe(bindPart),
            part.subscribe(() => this.display.show(this.#soundText())),
            parameters.number("chain").subscribe(showMode),
            this.mode.catchupAndSubscribe(showMode),
            this.shift.active.subscribe(keys.update),
            parameters.boolean("motion").subscribe(keys.update),
            ...Array.from({length: Parts}, (_, part) => [...SchnipselPattern.Switches, "Mute"]
                .map(name => SchnipselPattern.switchOf(context, part, name).subscribe(keys.update))).flat(),
            this.recording.subscribe(owner => {if (!owner.getValue()) {this.#disarm()}}),
            project.isPlaying.subscribe(owner => {if (!owner.getValue()) {this.#writePending(() => true)}}),
            project.integers(0, ([slot, pattern]) => this.#follow(pattern === index.getValue() ? slot : -1)),
            Terminable.create(() => {
                if (!isNull(this.#jumped)) {project.override(JumpField, 0)}
                this.#disarm()
            })
        )
    }

    /** a button with a second function under FUNC, pressing it again leaves */
    pressMode(first: SchnipselMode, second: SchnipselMode = first): void {
        const target = this.shift.take() ? second : first
        this.#enter(this.mode.getValue() === target ? this.#before : target)
    }

    /** STEP MODE, FUNC jumps to steps */
    pressStepMode(): void {
        if (this.shift.take()) {
            this.#enter("jump")
        } else {
            this.#enter(this.mode.getValue() === "steps" ? "keys" : "steps")
        }
    }

    /** FUNC also ends what is left by it */
    pressFunc(): void {
        const mode = this.mode.getValue()
        if (mode === "keys" || mode === "steps" || mode === "mute" || mode === "solo") {
            this.shift.press()
        } else {
            this.#enter(this.#before)
        }
    }

    releaseFunc(): void {
        this.shift.release()
        if (this.#leaves) {this.#enter(this.#before)}
        this.#leaves = false
    }

    pressPart(direction: -1 | 1): void {
        if (this.shift.take()) {
            this.#enter(direction < 0 ? "reverse" : "reverb")
        } else if (this.mode.getValue() === "record") {
            this.#stepAlong(direction, true)
        } else {
            this.#select((SchnipselPattern.selected(this.#context).getValue() + direction + Parts) % Parts)
        }
    }

    pressPlay(): void {
        if (this.shift.take()) {return this.#enter("active")}
        if (this.mode.getValue() === "record") {return this.#stepAlong(1, true)}
        const {project} = this.#context
        const starts = !project.isPlaying.getValue()
        project.play(starts)
        if (starts && !SchnipselPattern.isUsed(this.#context, SchnipselPattern.current(this.#context))) {this.display.show("EMPTY")}
    }

    pressRecord(): void {
        const context = this.#context
        if (this.shift.take()) {
            this.#cursor = 0
            this.recording.setValue(false)
            context.project.play(false)
            return this.#enter("record")
        }
        if (this.mode.getValue() === "record") {
            context.edit(() => SchnipselPattern.setSteps(context, SchnipselPattern.steps(context)
                .map(mask => SchnipselPattern.write(mask, this.#cursor, false))))
            return this.#stepAlong(1, false)
        }
        this.recording.setValue(!this.recording.getValue())
    }

    #enter(mode: SchnipselMode): void {
        if (mode === "keys" || mode === "steps") {this.#before = mode}
        if (mode !== "jump" && !isNull(this.#jumped)) {
            this.#jumped = null
            this.#context.project.override(JumpField, 0)
        }
        this.mode.setValue(mode)
        this.keys.play(mode === "record" ? this.#cursor : this.#playing)
    }

    #select(part: int): void {
        const {edit} = this.#context
        const field = SchnipselPattern.selected(this.#context)
        if (field.getValue() !== part) {edit(() => field.setValue(part), false)}
    }

    // the chosen part, whether it loops, and the motion sequence
    #isActive(column: int): boolean {
        const part = SchnipselPattern.selected(this.#context).getValue()
        return column < Parts ? column === part
            : column === 10 ? SchnipselPattern.switchOf(this.#context, part, "Loop").getValue()
                : column === 11 && this.#context.parameters.boolean("motion").getValue()
    }

    #view(column: int): KeyView {
        const context = this.#context
        const {parameters} = context
        const mode = this.mode.getValue()
        const isPart = column < Parts
        const text = String(column + 1)
        const selected = column === SchnipselPattern.selected(context).getValue()
        const none = {lit: false, dim: true, text: ""}
        if (this.shift.active.getValue()) {
            return {lit: this.#isActive(column), selected, text}
        }
        const hits = (slot: int) => isPart && slot >= 0 && SchnipselPattern.has(SchnipselPattern.stepsOf(context, column).getValue(), slot)
        switch (mode) {
            case "keys":
                return isPart ? {lit: Array.from(this.#touched.values()).includes(column) || hits(this.#playing), selected, text} : none
            case "record":
                return isPart ? {lit: hits(this.#cursor), text} : none
            case "mute":
            case "solo":
                return isPart ? {lit: !SchnipselPattern.switchOf(context, column, "Mute").getValue(), text}
                    : mode === "mute" && column === 15 ? {lit: false, text: "ALL"} : none
            case "reverse":
            case "reverb":
            case "loop":
                return isPart ? {lit: SchnipselPattern.switchOf(context, column, ModeSwitches[mode] ?? "").getValue(), text} : none
            case "memory":
            case "write": {
                const first = SchnipselPattern.current(context)
                const last = first + parameters.number("chain").getValue() - 1
                return {lit: SchnipselPattern.isUsed(context, column), selected: column >= first && column <= last, text: `M${text}`}
            }
            default: {
                const skipped = SchnipselPattern.has(SchnipselPattern.skippedOf(context).getValue(), column)
                const on = SchnipselPattern.has(SchnipselPattern.stepsOf(context, SchnipselPattern.selected(context).getValue()).getValue(), column)
                return {lit: mode === "active" ? !skipped : mode === "jump" ? column === this.#jumped : on, dim: skipped, text}
            }
        }
    }

    #press(column: int): KeyTouch {
        const context = this.#context
        const {edit, project} = context
        const mode = this.mode.getValue()
        const name = ModeSwitches[mode]
        if (isDefined(name)) {
            // with FUNC held the way back is letting go of it
            this.#leaves = this.shift.take()
            if (column < Parts) {
                const parameter = SchnipselPattern.switchOf(context, column, name)
                edit(() => parameter.setValue(!parameter.getValue()))
                this.display.show(`${column + 1} ${parameter.getValue() ? "ON" : "OFF"}`)
            }
            return {}
        }
        if (this.shift.take()) {
            this.#function(column)
            return {}
        }
        switch (mode) {
            case "keys": return this.#playPart(column)
            case "record": return this.#recordPart(column)
            case "memory": return this.#pickMemory(column)
            case "mute":
            case "solo":
                this.#mute(column, mode === "solo")
                return {}
            case "jump":
                this.#jumped = column
                project.override(JumpField, column + 1)
                if (!project.isPlaying.getValue()) {project.play(true)}
                this.keys.update()
                return {}
            case "write":
                edit(() => SchnipselPattern.save(context, column))
                this.#enter(this.#before)
                return {}
            default: return this.#paint(column, mode === "active")
        }
    }

    #paint(start: int, skips: boolean): KeyTouch {
        const context = this.#context
        const part = SchnipselPattern.selected(context).getValue()
        const field = skips ? SchnipselPattern.skippedOf(context) : SchnipselPattern.stepsOf(context, part)
        const value = !SchnipselPattern.has(field.getValue(), start)
        const set = (column: int, mark: boolean) => context.edit(() => field.setValue(SchnipselPattern.write(field.getValue(), column, value)), mark)
        const id = this.#touchId++
        set(start, true)
        if (skips) {return {enter: column => set(column, false)}}
        this.#held.set(id, start)
        return {
            enter: column => {
                this.#held.delete(id)
                set(column, false)
            },
            end: () => {
                this.#held.delete(id)
                if (this.#held.size === 0) {this.#giveBack()}
            }
        }
    }

    // a knob turned for one step goes back to where it was
    #giveBack(): void {
        const context = this.#context
        const lent = Array.from(this.#lent)
        this.#lent.clear()
        if (lent.length === 0) {return}
        const part = SchnipselPattern.selected(context).getValue()
        context.edit(() => lent.forEach(([knob, value]) => SchnipselPattern.knobOf(context, part, SchnipselPattern.Knobs[knob]).setValue(value)), false)
        this.display.rest()
    }

    #moveKnob(knob: int, before: number): void {
        const context = this.#context
        if (this.#held.size > 0) {
            if (!this.#lent.has(knob)) {this.#lent.set(knob, before)}
            // the write must not run inside the knob's own edit
            queueMicrotask(() => {
                const part = SchnipselPattern.selected(context).getValue()
                const steps = SchnipselPattern.stepsOf(context, part)
                const slots = Array.from(this.#held.values())
                context.edit(() => {
                    steps.setValue(slots.reduce((mask, slot) => SchnipselPattern.write(mask, slot, true), steps.getValue()))
                    slots.forEach(slot => this.#write(part, slot, knob))
                }, false)
            })
        } else if (this.recording.getValue() && context.project.isPlaying.getValue()) {
            this.#arm(knob)
        }
    }

    #write(part: int, slot: int, knob: int): void {
        if (!SchnipselPattern.move(this.#context, part, slot, knob)) {this.display.show("FULL")}
    }

    #playPart(start: int): KeyTouch {
        const {project} = this.#context
        const id = this.#touchId++
        const play = (column: int): Terminable => {
            if (column >= Parts) {return Terminable.Empty}
            this.#touched.set(id, column)
            this.keys.update()
            this.#recordHit(column)
            return project.audition(SchnipselPattern.RootKey + column, Velocity)
        }
        const sounding = {note: play(start)}
        return {
            enter: column => {
                sounding.note.terminate()
                sounding.note = play(column)
            },
            end: () => {
                sounding.note.terminate()
                this.#touched.delete(id)
                this.keys.update()
            }
        }
    }

    #recordHit(part: int): void {
        if (!this.recording.getValue()) {return}
        const context = this.#context
        const {project} = context
        const position = project.position.getValue()
        const slot = SchnipselPattern.nearest(position, SchnipselPattern.skippedOf(context).getValue())
        const playing = project.isPlaying.getValue()
        if (isDefined(slot)) {
            const hit = {part, slot}
            // a hit before its step would sound twice
            if (!playing || Math.round(position / SchnipselPattern.StepPulses) * SchnipselPattern.StepPulses > position) {
                this.#pending = [...this.#pending, hit]
            } else {
                this.#writeHits([hit])
            }
        }
        // playing a part while ready to record starts the sequence
        if (!playing) {project.play(true)}
    }

    #writeHits(hits: ReadonlyArray<{ part: int, slot: int }>): void {
        this.#context.edit(() => hits.forEach(({part, slot}) => {
            const field = SchnipselPattern.stepsOf(this.#context, part)
            field.setValue(SchnipselPattern.write(field.getValue(), slot, true))
        }))
    }

    #writePending(due: (slot: int) => boolean): void {
        const hits = this.#pending.filter(({slot}) => due(slot))
        if (hits.length === 0) {return}
        this.#pending = this.#pending.filter(({slot}) => !due(slot))
        this.#writeHits(hits)
    }

    // step recording: parts played together land on one step, letting go moves on
    #recordPart(column: int): KeyTouch {
        if (column >= Parts) {return {}}
        const context = this.#context
        const id = this.#touchId++
        this.#touched.set(id, column)
        this.#writeHits([{part: column, slot: this.#cursor}])
        const note = context.project.audition(SchnipselPattern.RootKey + column, Velocity)
        return {
            end: () => {
                note.terminate()
                this.#touched.delete(id)
                if (this.#touched.size === 0) {this.#stepAlong(1, false)}
            }
        }
    }

    #stepAlong(direction: -1 | 1, listen: boolean): void {
        const context = this.#context
        if (listen) {
            const notes = SchnipselPattern.steps(context).flatMap((mask, part) => SchnipselPattern.has(mask, this.#cursor)
                ? [context.project.audition(SchnipselPattern.RootKey + part, Velocity)] : [])
            setTimeout(() => notes.forEach(note => note.terminate()), 120)
        }
        this.#cursor = (this.#cursor + direction + Steps) % Steps
        this.keys.play(this.#cursor)
        this.keys.update()
        this.display.rest()
    }

    // solo leaves the chosen parts, all sound when none is left
    #mute(column: int, solo: boolean): void {
        const {edit} = this.#context
        const mutes = Array.from({length: Parts}, (_, part) => SchnipselPattern.switchOf(this.#context, part, "Mute"))
        if (column >= Parts) {
            if (!solo && column === 15) {edit(() => mutes.forEach(mute => mute.setValue(false)))}
            return
        }
        const muted = mutes.map(mute => mute.getValue())
        const next = !solo || muted.includes(true) ? muted.map((value, part) => part === column ? !value : value) : muted.map((_, part) => part !== column)
        edit(() => mutes.forEach((mute, part) => mute.setValue(next[part] && (!solo || next.includes(false)))))
    }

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
                this.#context.edit(() => SchnipselPattern.load(this.#context, picked.first, picked.last))
                this.#clears.forget()
                this.#enter(this.#before)
            }
        }
    }

    // FUNC and a step key
    #function(column: int): void {
        const context = this.#context
        const {parameters, edit} = context
        if (column < Parts) {return this.#select(column)}
        const steps = SchnipselPattern.steps(context)
        const moves = SchnipselPattern.motion(context)
        const skipped = SchnipselPattern.skippedOf(context)
        const setAll = (values: ReadonlyArray<int>) => {
            SchnipselPattern.setSteps(context, values.slice(0, Parts))
            SchnipselPattern.setMotion(context, values.slice(Parts, Parts + SchnipselPattern.Moves))
        }
        switch (column) {
            case 10: return this.#enter("loop")
            case 11: {
                const motion = parameters.boolean("motion")
                return edit(() => motion.setValue(!motion.getValue()))
            }
            case 12: return this.#clears.clear("motion", moves, moves.map(() => 0), values => SchnipselPattern.setMotion(context, values))
            case 13: return this.#clears.clear("active", [skipped.getValue()], [0], ([mask]) => skipped.setValue(mask))
            case 14: {
                const selected = SchnipselPattern.selected(context).getValue()
                return this.#clears.clear(`part${selected}`, [...steps, ...moves], [
                    ...steps.map((mask, part) => part === selected ? 0 : mask),
                    ...moves.map(word => word !== 0 && SchnipselPattern.partOfMove(word) === selected ? 0 : word)
                ], setAll)
            }
            default: return this.#clears.clear("all", [...steps, ...moves], new Array<int>(steps.length + moves.length).fill(0), setAll)
        }
    }

    #follow(slot: int): void {
        if (slot === this.#playing) {return}
        this.#playing = slot
        if (this.mode.getValue() !== "record") {this.keys.play(slot)}
        if (this.mode.getValue() === "keys") {this.keys.update()}
        this.#writePending(pending => pending === slot)
        if (slot >= 0) {this.#recordMotion(slot)}
    }

    #arm(knob: int): void {
        if (this.#armed.has(knob)) {return}
        const skipped = SchnipselPattern.skippedOf(this.#context).getValue()
        this.#armed.set(knob, Array.from({length: Steps}, (_, slot) => slot).filter(slot => !SchnipselPattern.has(skipped, slot)).length)
        this.#sendArmed()
    }

    #disarm(): void {
        if (this.#armed.size === 0) {return}
        this.#armed.clear()
        this.#sendArmed()
    }

    // a recorded knob follows the hand, not what it moved before
    #sendArmed(): void {
        const knobs = Array.from(this.#armed.keys()).reduce((bits, knob) => bits | 1 << knob, 0)
        const part = SchnipselPattern.selected(this.#context).getValue()
        this.#context.project.override(LiveField, knobs === 0 ? 0 : knobs | part << SchnipselPattern.Knobs.length)
    }

    #recordMotion(slot: int): void {
        if (this.#armed.size === 0) {return}
        const part = SchnipselPattern.selected(this.#context).getValue()
        this.#context.edit(() => this.#armed.forEach((_, knob) => this.#write(part, slot, knob)), false)
        const before = this.#armed.size
        Array.from(this.#armed).forEach(([knob, steps]) => {
            if (steps <= 1) {this.#armed.delete(knob)} else {this.#armed.set(knob, steps - 1)}
        })
        if (this.#armed.size !== before) {this.#sendArmed()}
        // one round recorded every moved knob
        if (this.#armed.size === 0) {this.recording.setValue(false)}
    }

    #print(parameter: PluginEditorContext.Parameter<number>): void {
        const {value, unit} = parameter.getPrintValue()
        this.display.show(`${value}${unit === "%" ? "" : unit}`)
    }

    // the part and its sound with the number to find it again
    #soundText(): string {
        const part = SchnipselPattern.selected(this.#context).getValue()
        return `P${part + 1} ${SchnipselPattern.knobOf(this.#context, part, "Sample").getPrintValue().value}`
    }

    #modeText(): string {
        const {parameters} = this.#context
        const mode = this.mode.getValue()
        const first = SchnipselPattern.current(this.#context) + 1
        const chain = parameters.number("chain").getValue()
        if (mode === "record") {return `REC ${this.#cursor + 1}`}
        if (mode === "memory") {return `${ModeNames[mode]} ${chain === 1 ? first : `${first}-${first + chain - 1}`}`}
        return mode === "keys" || mode === "steps" ? this.#soundText() : ModeNames[mode]
    }
}
