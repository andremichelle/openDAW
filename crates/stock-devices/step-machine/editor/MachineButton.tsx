import css from "./MachineButton.sass?inline"
import {Exec, isDefined, Lifecycle, ObservableValue} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"

const className = Html.adoptStyleSheet(css, "MachineButton")

export type MachineButton = { readonly element: HTMLElement, readonly lamp: HTMLElement }

type Construct = {
    lifecycle: Lifecycle
    name: string
    press: Exec
    /** the finger left */
    release?: Exec
    /** while on, the buttons point out their second function */
    func: ObservableValue<boolean>
    second?: string
    compact?: boolean
}

/** a button with a lamp: its name above, the second function under FUNC below */
export namespace MachineButtonFactory {
    export const create = ({lifecycle, name, press, release, func, second, compact}: Construct): MachineButton => {
        const lamp: HTMLElement = <div className="lamp"/>
        const element: HTMLElement = (
            <div className={Html.buildClassList(className, compact === true && "compact")}>
                <span className="name">{name}</span>
                {lamp}
                <span className={Html.buildClassList("function", !isDefined(second) && "none")}>{second ?? ""}</span>
            </div>
        )
        lifecycle.ownAll(
            Events.subscribe(element, "pointerdown", (event: PointerEvent) => {
                if (event.button !== 0) {return}
                element.setPointerCapture(event.pointerId)
                press()
            }),
            Events.subscribe(element, "lostpointercapture", () => release?.()),
            func.catchupAndSubscribe(owner => element.classList.toggle("func", owner.getValue()))
        )
        return {element, lamp}
    }
}
