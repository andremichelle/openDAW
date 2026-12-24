import {Exec} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {MachineButton, MachineButtonFactory} from "../../step-machine/editor/MachineButton"
import {WummsMachine, WummsMode} from "./WummsMachine"

/** the row of buttons over the keys */
export namespace WummsButtons {
    export const create = ({lifecycle, project}: PluginEditorContext, machine: WummsMachine, compact: boolean = false): ReadonlyArray<HTMLElement> => {
        const {mode, shift, recording} = machine
        const button = (name: string, press: Exec, second?: string, release?: Exec): MachineButton =>
            MachineButtonFactory.create({lifecycle, name, press, release, func: shift.active, second, compact})
        const play = button("▶\uFE0E", () => machine.togglePlay())
        const record = button("●\uFE0E", () => recording.setValue(!recording.getValue()))
        const stepMode = button("STEP MODE", () => machine.toggleStepMode())
        const touch = button("TOUCH FX", () => machine.pressMode("touch"))
        const accent = button("ACCENT", () => machine.pressMode("accent", "slide"), "SLIDE")
        const active = button("ACTIVE STEP", () => machine.pressMode("active", "reverse"), "BEND REVERSE")
        const memory = button("MEMORY", () => machine.pressMode("memory", "write"), "WRITE")
        const func = button("FUNC", () => shift.press(), undefined, () => shift.release())
        const lit = ({lamp}: MachineButton, first: WummsMode, second: WummsMode = first) => {
            const current = mode.getValue()
            lamp.classList.toggle("lit", current === first || current === second)
            lamp.classList.toggle("second", current === second && first !== second)
        }
        record.lamp.classList.add("red")
        lifecycle.ownAll(
            mode.catchupAndSubscribe(() => {
                lit(stepMode, "steps")
                lit(touch, "touch")
                lit(accent, "accent", "slide")
                lit(active, "active", "reverse")
                lit(memory, "memory", "write")
            }),
            shift.active.catchupAndSubscribe(owner => func.lamp.classList.toggle("lit", owner.getValue())),
            recording.catchupAndSubscribe(owner => record.lamp.classList.toggle("lit", owner.getValue())),
            project.isPlaying.catchupAndSubscribe(owner => play.lamp.classList.toggle("lit", owner.getValue()))
        )
        return [play, record, stepMode, touch, accent, active, memory, func].map(({element}) => element)
    }
}
