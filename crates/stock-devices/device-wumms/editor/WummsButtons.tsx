import css from "./WummsButtons.sass?inline"
import {Exec} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {WummsMachine, WummsMode} from "./WummsMachine"

const className = Html.adoptStyleSheet(css, "WummsButtons")

/** the row of buttons over the keys: name, lamp and the second function under FUNC */
export namespace WummsButtons {
    export const create = ({lifecycle, project}: PluginEditorContext, machine: WummsMachine): HTMLElement => {
        const {mode, func, recording} = machine
        const button = (name: string, press: Exec, second?: string): { element: HTMLElement, lamp: HTMLElement } => {
            const lamp: HTMLElement = <div className="lamp"/>
            const element: HTMLElement = (
                <div className="button">
                    <span className="name">{name}</span>
                    {lamp}
                    <span className={Html.buildClassList("second", second === undefined && "none")}>{second ?? ""}</span>
                </div>
            )
            lifecycle.own(Events.subscribe(element, "pointerdown", (event: PointerEvent) => {
                if (event.button === 0) {press()}
            }))
            return {element, lamp}
        }
        const play = button("▶", () => machine.togglePlay())
        const record = button("●", () => recording.setValue(!recording.getValue()))
        const stepMode = button("STEP MODE", () => machine.toggleStepMode())
        const touch = button("TOUCH FX", () => machine.pressMode("touch"))
        const accent = button("ACCENT", () => machine.pressMode("accent", "slide"), "SLIDE")
        const active = button("ACTIVE STEP", () => machine.pressMode("active", "reverse"), "BEND REVERSE")
        const memory = button("MEMORY", () => machine.pressMode("memory", "write"), "WRITE")
        const shift = button("FUNC", () => func.setValue(!func.getValue()))
        const lit = ({lamp}: { lamp: HTMLElement }, first: WummsMode, second: WummsMode = first) => {
            const current = mode.getValue()
            lamp.classList.toggle("lit", current === first || current === second)
            lamp.classList.toggle("blink", current === second && first !== second)
        }
        record.lamp.classList.add("red")
        const element: HTMLElement = (
            <div className={className}>
                {[play, record, stepMode, touch, accent, active, memory, shift].map(({element}) => element)}
            </div>
        )
        lifecycle.ownAll(
            mode.catchupAndSubscribe(() => {
                lit(stepMode, "steps")
                lit(touch, "touch")
                lit(accent, "accent", "slide")
                lit(active, "active", "reverse")
                lit(memory, "memory", "write")
            }),
            func.catchupAndSubscribe(owner => {
                shift.lamp.classList.toggle("lit", owner.getValue())
                element.classList.toggle("func", owner.getValue())
            }),
            recording.catchupAndSubscribe(owner => record.lamp.classList.toggle("lit", owner.getValue())),
            project.isPlaying.catchupAndSubscribe(owner => play.lamp.classList.toggle("lit", owner.getValue()))
        )
        return element
    }
}
