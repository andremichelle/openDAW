import {Dragging} from "@opendaw/lib-dom"
import {Exec, Option, Procedure, Provider, Terminable} from "@opendaw/lib-std"

export namespace DigitDragging {
    export interface Hooks {
        begin: Exec
        end: Exec
    }

    export const Ratio = 0.25
    export const FineRatio = 0.25

    export const install = (target: HTMLElement,
                            unit: number,
                            read: Provider<number>,
                            write: Procedure<number>,
                            hooks: Hooks): Terminable =>
        Dragging.attach(target, (event: PointerEvent) => {
            if (document.activeElement === target) {return Option.None}
            const startValue = read()
            const drag = {lastY: event.clientY, delta: 0.0, moved: false}
            hooks.begin()
            return Option.wrap({
                update: ({clientY, altKey}: Dragging.Event): void => {
                    drag.delta += (drag.lastY - clientY) * (altKey ? FineRatio : 1.0)
                    drag.lastY = clientY
                    const steps = Math.round(drag.delta * Ratio)
                    if (steps === 0 && !drag.moved) {return}
                    drag.moved = true
                    write(startValue + steps * unit)
                },
                cancel: () => write(startValue),
                finally: () => {
                    if (drag.moved) {target.blur()} else {target.focus()}
                    hooks.end()
                }
            })
        }, {pointerLock: true, multiTouch: true})
}
