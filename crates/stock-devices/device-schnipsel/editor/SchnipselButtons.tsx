import {Exec} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {MachineButton, MachineButtonFactory} from "../../step-machine/editor/MachineButton"
import {SchnipselMachine, SchnipselMode} from "./SchnipselMachine"

/** the eight buttons, two rows of four on the machine */
export namespace SchnipselButtons {
    export const create = ({lifecycle, project}: PluginEditorContext, machine: SchnipselMachine, compact: boolean = false): ReadonlyArray<HTMLElement> => {
        const {mode, shift, recording} = machine
        const button = (name: string, press: Exec, second?: string, release?: Exec): MachineButton =>
            MachineButtonFactory.create({lifecycle, name, press, release, func: shift.active, second, compact})
        const previous = button("PART ◀\uFE0E", () => machine.pressPart(-1), "REVERSE")
        const next = button("PART ▶\uFE0E", () => machine.pressPart(1), "REVERB")
        const mute = button("MUTE", () => machine.pressMode("mute", "solo"), "SOLO")
        const func = button("FUNC", () => machine.pressFunc(), undefined, () => machine.releaseFunc())
        const memory = button("MEMORY", () => machine.pressMode("memory", "write"), "WRITE")
        const stepMode = button("STEP MODE", () => machine.pressStepMode(), "STEP JUMP")
        const play = button("▶\uFE0E", () => machine.pressPlay(), "ACTIVE STEP")
        const record = button("●\uFE0E", () => machine.pressRecord(), "STEP REC")
        const light = ({lamp}: MachineButton, lit: boolean, second: boolean) => {
            lamp.classList.toggle("lit", lit || second)
            lamp.classList.toggle("second", second)
        }
        const is = (...modes: ReadonlyArray<SchnipselMode>) => modes.includes(mode.getValue())
        const update = () => {
            light(previous, false, is("reverse"))
            light(next, false, is("reverb"))
            light(mute, is("mute"), is("solo"))
            light(memory, is("memory"), is("write"))
            light(stepMode, is("steps"), is("jump"))
            light(play, project.isPlaying.getValue(), is("active"))
            light(record, recording.getValue() || is("record"), false)
            light(func, shift.active.getValue(), is("loop"))
        }
        record.lamp.classList.add("red")
        lifecycle.ownAll(
            mode.catchupAndSubscribe(update), shift.active.subscribe(update), recording.subscribe(update), project.isPlaying.subscribe(update)
        )
        return [previous, next, mute, func, memory, stepMode, play, record].map(({element}) => element)
    }
}
