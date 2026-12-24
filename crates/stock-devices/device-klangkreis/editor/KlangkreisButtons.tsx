import {Exec} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {MachineButton, MachineButtonFactory} from "../../step-machine/editor/MachineButton"
import {KlangkreisMachine, KlangkreisMode} from "./KlangkreisMachine"

/** the row of buttons over the keys */
export namespace KlangkreisButtons {
    export const create = ({lifecycle, project}: PluginEditorContext, machine: KlangkreisMachine, compact: boolean = false): ReadonlyArray<HTMLElement> => {
        const {mode, shift, recording} = machine
        const button = (name: string, press: Exec, second?: string, release?: Exec): MachineButton =>
            MachineButtonFactory.create({lifecycle, name, press, release, func: shift.active, second, compact})
        const play = button("▶\uFE0E", () => machine.togglePlay())
        const record = button("●\uFE0E", () => recording.setValue(!recording.getValue()))
        const strike = button("ANSCHLAG", () => machine.pressMode("strike"))
        const rub = button("REIBEN", () => machine.pressMode("rub"))
        const accent = button("BETONT", () => machine.pressMode("accent"))
        const active = button("LÄNGE", () => machine.pressMode("active"))
        const memory = button("SPEICHER", () => machine.pressMode("memory", "write"), "SICHERN")
        const func = button("FUNC", () => shift.press(), undefined, () => shift.release())
        const lit = ({lamp}: MachineButton, first: KlangkreisMode, second: KlangkreisMode = first) => {
            const current = mode.getValue()
            lamp.classList.toggle("lit", current === first || current === second)
            lamp.classList.toggle("second", current === second && first !== second)
        }
        record.lamp.classList.add("red")
        lifecycle.ownAll(
            mode.catchupAndSubscribe(() => {
                lit(strike, "strike")
                lit(rub, "rub")
                lit(accent, "accent")
                lit(active, "active")
                lit(memory, "memory", "write")
            }),
            shift.active.catchupAndSubscribe(owner => func.lamp.classList.toggle("lit", owner.getValue())),
            recording.catchupAndSubscribe(owner => record.lamp.classList.toggle("lit", owner.getValue())),
            project.isPlaying.catchupAndSubscribe(owner => play.lamp.classList.toggle("lit", owner.getValue()))
        )
        return [play, record, strike, rub, accent, active, memory, func].map(({element}) => element)
    }
}
