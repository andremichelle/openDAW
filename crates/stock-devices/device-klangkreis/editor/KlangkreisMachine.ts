import {DefaultObservableValue, Exec, int, isDefined, Terminable, Terminator, unitValue} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {KeyTouch, KeyView, MachineKeys, MachineKeysFactory} from "../../step-machine/editor/MachineKeys"
import {MachineClears} from "../../step-machine/editor/MachineClears"
import {MachineDisplay} from "../../step-machine/editor/MachineDisplay"
import {MachineShift} from "../../step-machine/editor/MachineShift"
import {StepStrips} from "../../step-machine/editor/StepStrip"
import {KlangkreisLane, KlangkreisPattern} from "./KlangkreisPattern"
import {KlangkreisVoices} from "./KlangkreisVoices"

export type KlangkreisMode = "keys" | KlangkreisLane | "active" | "memory" | "write"

const Voices = KlangkreisVoices.All.length
const Prints: ReadonlyArray<string> = [...KlangkreisPattern.Paces, "DÄMP-\nFEN", "SCHALE\nLEER", "ALLES\nLEER", "LÄNGE\nZURÜCK",
    ...KlangkreisVoices.All.map(({short}) => short.toUpperCase())]
const Legends: ReadonlyArray<readonly [string, int]> = [["SCHRITT-DAUER", 4], ["", 1], ["LÖSCHEN", 3], ["SCHALE WÄHLEN", 8]]
const Knobs: ReadonlyArray<string> = ["pitch", "beating", "decay", "mallet", "reverb", "human", "volume",
    ...KlangkreisVoices.All.flatMap(({tune, level}) => [tune, level])]
const RubFields = 90
const DampField = 98

/** what the bowls, keys and buttons of one surface (the device or its window) do */
export class KlangkreisMachine {
    readonly mode: DefaultObservableValue<KlangkreisMode>
    /** the voice touched last, the steps and its knobs belong to it */
    readonly voice: DefaultObservableValue<int>
    /** the next key uses its second function */
    readonly shift: MachineShift
    readonly recording: DefaultObservableValue<boolean>
    readonly display: MachineDisplay
    readonly keys: MachineKeys
    readonly #context: PluginEditorContext
    readonly #clears: MachineClears
    readonly #sticks: Map<int, { readonly voice: int, readonly speed: unitValue }> = new Map()
    readonly #sent: Array<unitValue> = new Array<unitValue>(Voices).fill(0)
    readonly #struck: Array<int> = new Array<int>(Voices).fill(0)
    #before: KlangkreisMode = "keys"
    #stickId: int = 0

    constructor(context: PluginEditorContext) {
        const {parameters, project} = context
        const lifecycle = context.lifecycle.own(new Terminator())
        this.#context = context
        this.mode = lifecycle.own(new DefaultObservableValue<KlangkreisMode>("keys"))
        this.voice = lifecycle.own(new DefaultObservableValue<int>(0))
        this.shift = new MachineShift(lifecycle)
        this.recording = lifecycle.own(new DefaultObservableValue<boolean>(false))
        this.display = new MachineDisplay(lifecycle, () => this.#idleText())
        this.#clears = new MachineClears(context)
        this.keys = MachineKeysFactory.create({
            lifecycle, prints: Prints, legends: Legends, dark: true, active: column => this.#isActive(column),
            view: column => this.#view(column), press: column => this.#press(column)
        })
        const update = () => {
            this.keys.update()
            this.display.rest()
        }
        const index = parameters.number("patternIndex")
        const bind = StepStrips.rebinding(lifecycle.own(new Terminator()), inner => {
            Array.from({length: KlangkreisPattern.Steps}, (_, slot) =>
                inner.own(KlangkreisPattern.stepOf(context, slot).subscribe(this.keys.update)))
            update()
        })
        lifecycle.ownAll(
            index.catchupAndSubscribe(bind),
            parameters.number("pace").subscribe(update),
            this.mode.subscribe(update),
            this.voice.subscribe(update),
            this.shift.active.subscribe(this.keys.update),
            Terminable.create(() => {
                this.#sticks.clear()
                this.#sendSticks()
            }),
            project.integers(0, ([slot, pattern]) => {
                const here = pattern === index.getValue()
                this.keys.play(here ? slot : -1)
                if (here && slot >= 0) {this.#recordSticks(slot)}
            })
        )
        Knobs.forEach(name => lifecycle.own(parameters.number(name).subscribe(parameter => {
            const {value, unit} = parameter.getPrintValue()
            this.display.show(`${value}${unit === "%" ? "" : ` ${unit}`}`)
        })))
    }

    /** how often a voice was struck by hand, for whoever draws it */
    struck(voice: int): int {return this.#struck[voice]}

    strike(voice: int, velocity: unitValue): Terminable {
        this.voice.setValue(voice)
        this.#struck[voice]++
        this.display.show(KlangkreisVoices.All[voice].name.toUpperCase())
        this.#record(voice, velocity > 0.8)
        return this.#context.project.audition(KlangkreisPattern.RootKey + voice, velocity)
    }

    /** a stick on the rim, call `move` with its speed */
    rub(voice: int): { readonly move: (speed: unitValue) => void, readonly end: Exec } {
        const id = this.#stickId++
        this.voice.setValue(voice)
        // a soft touch, it wakes the bowl
        const touch = this.#context.project.audition(KlangkreisPattern.RootKey + voice, 0.15)
        const move = (speed: unitValue) => {
            this.#sticks.set(id, {voice, speed})
            this.#sendSticks()
        }
        return {
            move,
            end: () => {
                touch.terminate()
                this.#sticks.delete(id)
                this.#sendSticks()
            }
        }
    }

    damp(): void {
        const {project} = this.#context
        project.override(DampField, 1)
        project.override(DampField, 0)
    }

    pressMode(mode: KlangkreisMode, second: KlangkreisMode = mode): void {
        const target = this.shift.take() ? second : mode
        const current = this.mode.getValue()
        if (current !== "memory" && current !== "write") {this.#before = current}
        this.mode.setValue(current !== target ? target : mode === "memory" ? this.#before : "keys")
    }

    togglePlay(): void {
        const {project} = this.#context
        const starts = !project.isPlaying.getValue()
        project.play(starts)
        if (starts && !KlangkreisPattern.isUsed(this.#context)) {this.display.show("LEER")}
    }

    #sendSticks(): void {
        const speeds = new Array<unitValue>(Voices).fill(0)
        this.#sticks.forEach(({voice, speed}) => {speeds[voice] = Math.max(speeds[voice], speed)})
        speeds.forEach((speed, voice) => {
            const sent = this.#sent[voice]
            if (speed === sent || (speed > 0 && Math.abs(speed - sent) < 0.02)) {return}
            this.#sent[voice] = speed
            this.#context.project.override(RubFields + voice, speed)
        })
        this.keys.update()
    }

    #record(voice: int, accent: boolean): void {
        const context = this.#context
        const {project, edit} = context
        if (!this.recording.getValue()) {return}
        const slot = KlangkreisPattern.nearest(project.position.getValue(), KlangkreisPattern.stepPulses(context), KlangkreisPattern.read(context))
        if (isDefined(slot)) {
            const field = KlangkreisPattern.stepOf(context, slot)
            const word = KlangkreisPattern.write(field.getValue(), "strike", voice, true)
            edit(() => field.setValue(KlangkreisPattern.write(word, "accent", voice, accent)))
        }
        // a strike while ready to record starts the sequence
        if (!project.isPlaying.getValue()) {project.play(true)}
    }

    #recordSticks(slot: int): void {
        if (!this.recording.getValue()) {return}
        const rubbed = this.#sent.flatMap((speed, voice) => speed > 0.2 ? [voice] : [])
        const field = KlangkreisPattern.stepOf(this.#context, slot)
        const word = rubbed.reduce((word, voice) => KlangkreisPattern.write(word, "rub", voice, true), field.getValue())
        if (word !== field.getValue()) {this.#context.edit(() => field.setValue(word))}
    }

    // whether the function FUNC gives a key is on
    #isActive(column: int): boolean {
        return column < 4 ? this.#context.parameters.number("pace").getValue() === column
            : column >= Voices && this.voice.getValue() === column - Voices
    }

    #view(column: int): KeyView {
        const context = this.#context
        const mode = this.mode.getValue()
        const number = String(column + 1)
        if (this.shift.active.getValue()) {return {lit: this.#isActive(column), text: number}}
        const word = KlangkreisPattern.stepOf(context, column).getValue()
        const dim = KlangkreisPattern.has(word, KlangkreisPattern.Skipped)
        switch (mode) {
            case "keys": {
                const voice = column % Voices
                return {lit: column >= Voices && this.#sent[voice] > 0, text: column < Voices ? KlangkreisVoices.All[voice].short : "◯\uFE0E"}
            }
            case "active":
                return {lit: !dim, dim, text: number}
            case "memory":
            case "write":
                return {
                    lit: KlangkreisPattern.isUsed(context, column), selected: column === KlangkreisPattern.current(context), text: number
                }
            default:
                return {lit: KlangkreisPattern.has(word, KlangkreisPattern.bitOf(mode, this.voice.getValue())), dim, text: number}
        }
    }

    #press(column: int): KeyTouch {
        if (this.shift.take()) {
            this.#function(column)
            return {}
        }
        const context = this.#context
        const mode = this.mode.getValue()
        switch (mode) {
            case "keys": return column < Voices ? this.#playKeys(column) : this.#rubKey(column - Voices)
            case "active":
                return this.#paint(column, KlangkreisPattern.has(KlangkreisPattern.stepOf(context, column).getValue(), KlangkreisPattern.Skipped),
                    (word, value) => value ? word & ~KlangkreisPattern.Skipped : word | KlangkreisPattern.Skipped)
            case "memory":
            case "write": {
                const words = KlangkreisPattern.read(context)
                context.edit(() => {
                    if (mode === "write") {KlangkreisPattern.store(context, words, column)}
                    context.parameters.number("patternIndex").setValue(column)
                })
                this.#clears.forget()
                this.mode.setValue(this.#before)
                return {}
            }
            default: {
                const voice = this.voice.getValue()
                return this.#paint(column,
                    !KlangkreisPattern.has(KlangkreisPattern.stepOf(context, column).getValue(), KlangkreisPattern.bitOf(mode, voice)),
                    (word, value) => KlangkreisPattern.write(word, mode, voice, value))
            }
        }
    }

    #paint(start: int, value: boolean, write: (word: int, value: boolean) => int): KeyTouch {
        const context = this.#context
        const set = (column: int, first: boolean) => {
            const field = KlangkreisPattern.stepOf(context, column)
            context.edit(() => field.setValue(write(field.getValue(), value)), first)
        }
        set(start, true)
        return {enter: column => set(column, false)}
    }

    #playKeys(start: int): KeyTouch {
        const sounding = {note: this.strike(start, 0.6)}
        return {
            // a stroke over the keys plays one after the other
            enter: column => {
                if (column >= Voices) {return}
                sounding.note.terminate()
                sounding.note = this.strike(column, 0.6)
            },
            end: () => sounding.note.terminate()
        }
    }

    #rubKey(voice: int): KeyTouch {
        const {move, end} = this.rub(voice)
        move(0.75)
        return {end}
    }

    // FUNC and a key
    #function(column: int): void {
        const context = this.#context
        const {parameters, edit} = context
        if (column < 4) {return edit(() => parameters.number("pace").setValue(column))}
        if (column >= Voices) {return this.voice.setValue(column - Voices)}
        const words = KlangkreisPattern.read(context)
        const voice = this.voice.getValue()
        const clear = (name: string, empty: ReadonlyArray<int>) =>
            this.#clears.clear(name, words, empty, values => KlangkreisPattern.store(context, values))
        switch (column) {
            case 4: return this.damp()
            case 5: return clear(`voice-${voice}`, words.map(word => KlangkreisPattern.without(word, voice)))
            case 6: return clear("all", words.map(() => 0))
            default: return clear("length", words.map(word => word & ~KlangkreisPattern.Skipped))
        }
    }

    #idleText(): string {
        const mode = this.mode.getValue()
        return mode === "memory" ? "LADEN" : mode === "write" ? "SICHERN" : mode === "active" ? "LÄNGE"
            : KlangkreisVoices.All[this.voice.getValue()].name.toUpperCase()
    }
}
