import {clamp, int} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DroneCanvas} from "../../synth-parts/editor/DroneCanvas"
import type {DroneMachine} from "../../synth-parts/editor/DroneMachine"
import type {StagePoint} from "../../synth-parts/editor/DroneStage"
import {DidgeridooCalls} from "./DidgeridooCalls"
import {DidgeridooPainter} from "./DidgeridooPainter"

// the field of the device that calls
const CallField = 91

/** a tube under an evening sky, its mouth is shaped in the circle, the stones call animals */
export const DidgeridooPicture = (context: PluginEditorContext, machine: DroneMachine): HTMLElement => {
    const {parameters, project} = context
    const {All, Mouth, Radius} = DidgeridooCalls
    const [tongue, open] = [parameters.number("tongue"), parameters.number("open")]
    const painter = new DidgeridooPainter()
    // the last one pressed sounds
    const pressed: Array<int> = []
    const call = () => project.override(CallField, (pressed.at(-1) ?? -1) + 1)
    const shape = ({x, y}: StagePoint) => {
        tongue.setValue(clamp(0.5 + (x - Mouth.x) / Mouth.radius * 0.6, 0, 1))
        open.setValue(clamp(0.5 + (y - Mouth.y) / Mouth.radius * 0.6, 0, 1))
    }
    return DroneCanvas(context, {
        backdrop: (canvas, width, height) => painter.paintSky(canvas, width, height),
        paint: (canvas, seconds) => painter.paint(canvas, {
            level: machine.level, plays: machine.plays, seconds, pressed,
            tongue: machine.plays ? machine.shown[2] : tongue.getValue(), open: open.getValue(), push: machine.shown[4]
        }),
        grip: point => {
            const index = All.findIndex(({x, y}) => Math.hypot(point.x - x, point.y - y) < Radius * 1.15)
            if (index !== -1) {
                pressed.push(index)
                call()
                return {end: () => {
                    pressed.splice(pressed.indexOf(index), 1)
                    call()
                }}
            }
            return Math.hypot(point.x - Mouth.x, point.y - Mouth.y) < Mouth.radius * 1.15 ? machine.hold(shape, point) : undefined
        }
    })
}
