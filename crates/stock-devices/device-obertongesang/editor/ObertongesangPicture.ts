import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DroneCanvas} from "../../synth-parts/editor/DroneCanvas"
import type {DroneMachine} from "../../synth-parts/editor/DroneMachine"
import {DronePads} from "../../synth-parts/editor/DronePads"
import type {StagePoint} from "../../synth-parts/editor/DroneStage"
import {ObertongesangField} from "./ObertongesangField"
import {ObertongesangPainter} from "./ObertongesangPainter"

/** the voices beside the overtones, which are played by sweeping over them */
export const ObertongesangPicture = (context: PluginEditorContext, machine: DroneMachine, large: boolean): HTMLElement => {
    const {edit, parameters} = context
    const {Large, Small, Voices, focusAt, overtoneAt} = ObertongesangField
    const layout = large ? Large : Small
    const {size, voices, field} = layout
    const [overtone, focus] = [parameters.number("overtone"), parameters.number("focus")]
    const painter = new ObertongesangPainter(layout)
    // the overtones belong to the player, not to the voice
    const voiceNow = () => Voices.findIndex(({knobs}) => ["press", "throat", "trill"]
        .every(name => Math.abs(parameters.number(name).getValue() - knobs[name]) < 0.02))
    const choose = (point: StagePoint) => {
        overtone.setValue(overtoneAt(field, point))
        focus.setValue(focusAt(field, point))
    }
    return DroneCanvas(context, {
        size,
        paint: (canvas, seconds) => painter.paint(canvas, {
            level: machine.level, seconds, chosen: overtone.getValue(), focus: focus.getValue(), hertz: machine.hertz, voice: voiceNow(),
            overtone: machine.level > 0 ? machine.shown[4] : overtone.getValue()
        }),
        grip: point => {
            const voice = voices.findIndex(box => DronePads.contains(box, point))
            if (voice !== -1) {
                edit(() => Object.entries(Voices[voice].knobs).forEach(([name, value]) => parameters.number(name).setValue(value)))
                return undefined
            }
            return DronePads.contains(field, point) ? machine.hold(choose, point) : undefined
        }
    })
}
