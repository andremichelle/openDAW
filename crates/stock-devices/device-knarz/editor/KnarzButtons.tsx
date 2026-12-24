import {Exec, int} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {MachineButton, MachineButtonFactory} from "../../step-machine/editor/MachineButton"
import {KnarzMachine, KnarzMode} from "./KnarzMachine"

/** the row of buttons over the keys */
export namespace KnarzButtons {
    export const create = ({lifecycle, project, parameters}: PluginEditorContext, machine: KnarzMachine, compact: boolean = false): ReadonlyArray<HTMLElement> => {
        const {mode, shift, recording, oscillator} = machine
        const button = (name: string, press: Exec, second?: string, release?: Exec): MachineButton =>
            MachineButtonFactory.create({lifecycle, name, press, release, func: shift.active, second, compact})
        const memory = button("MEMORY", () => machine.pressMemory(), "WRITE")
        const stepMode = button("STEP MODE", () => machine.pressStepMode(), "SLIDE EDIT")
        const play = button("▶\uFE0E", () => machine.pressPlay(), "ACTIVE STEP")
        const record = button("●\uFE0E", () => machine.pressRecord(), "STEP REC")
        const oscillators = [0, 1, 2].map(index => button(`VCO${index + 1}`, () => machine.pressOscillator(index), "MUTE"))
        const func = button("FUNC", () => machine.pressFunc(), undefined, () => shift.release())
        const lit = ({lamp}: MachineButton, first: boolean, second: KnarzMode) => {
            const active = mode.getValue() === second
            lamp.classList.toggle("lit", first || active)
            lamp.classList.toggle("second", active)
        }
        // under FUNC the lamps show which oscillators are not muted
        const updateOscillators = () => oscillators.forEach(({lamp}, index: int) => lamp.classList.toggle("lit",
            shift.active.getValue() ? !parameters.boolean(`mute${index + 1}`).getValue() : machine.isSelected(index)))
        const update = () => {
            lit(memory, mode.getValue() === "memory", "write")
            lit(stepMode, mode.getValue() === "steps", "slide")
            lit(play, project.isPlaying.getValue(), "active")
            lit(record, recording.getValue(), "stepRec")
        }
        record.lamp.classList.add("red")
        update()
        lifecycle.ownAll(
            mode.subscribe(update), recording.subscribe(update), project.isPlaying.subscribe(update),
            oscillator.subscribe(updateOscillators),
            parameters.number("group").subscribe(updateOscillators),
            ...oscillators.map((_, index) => parameters.boolean(`mute${index + 1}`).subscribe(updateOscillators)),
            shift.active.catchupAndSubscribe(owner => {
                func.lamp.classList.toggle("lit", owner.getValue())
                updateOscillators()
            })
        )
        return [memory, stepMode, play, record, ...oscillators, func].map(({element}) => element)
    }
}
