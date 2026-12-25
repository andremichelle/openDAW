import {clamp, int} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DroneCanvas} from "../../synth-parts/editor/DroneCanvas"
import type {DroneMachine} from "../../synth-parts/editor/DroneMachine"
import {DronePads} from "../../synth-parts/editor/DronePads"
import type {StagePoint} from "../../synth-parts/editor/DroneStage"
import {DidgeridooField} from "./DidgeridooField"
import {DidgeridooPainter} from "./DidgeridooPainter"

// the field of the device that calls
const CallField = 91

/** the rhythms, the mouth and the calls side by side */
export const DidgeridooPicture = (context: PluginEditorContext, machine: DroneMachine, large: boolean): HTMLElement => {
    const {edit, parameters, project} = context
    const {Large, Small, Speeds, indexAt, openAt, tongueAt} = DidgeridooField
    const layout = large ? Large : Small
    const {size, rhythms, speed: speeds, mouth, calls} = layout
    const [tongue, open, rhythm, speed] = ["tongue", "open", "rhythm", "speed"].map(name => parameters.number(name))
    const painter = new DidgeridooPainter(layout)
    // the last one pressed sounds
    const pressed: Array<int> = []
    const call = () => project.override(CallField, (pressed.at(-1) ?? -1) + 1)
    const shape = (point: StagePoint) => {
        tongue.setValue(tongueAt(mouth, point))
        open.setValue(openAt(mouth, point))
    }
    return DroneCanvas(context, {
        size,
        paint: canvas => painter.paint(canvas, {
            level: machine.level, plays: machine.plays, pressed, rhythm: rhythm.getValue(), speed: speed.getValue(),
            chosen: [tongue.getValue(), open.getValue()], tongue: machine.plays ? machine.shown[2] : tongue.getValue(), push: machine.shown[4]
        }),
        grip: point => {
            const [beat, pace, voice] = [rhythms, speeds, calls].map(boxes => indexAt(boxes, point))
            if (beat !== -1) {
                edit(() => rhythm.setValue(beat))
                return undefined
            }
            if (pace !== -1) {
                edit(() => speed.setValue(clamp(speed.getValue() + pace - 1, 0, Speeds.length - 1)))
                return undefined
            }
            if (voice !== -1) {
                pressed.push(voice)
                call()
                return {end: () => {
                    pressed.splice(pressed.indexOf(voice), 1)
                    call()
                }}
            }
            return DronePads.contains(mouth, point) ? machine.hold(shape, point) : undefined
        }
    })
}
