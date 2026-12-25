import {int, Terminable} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DroneCanvas} from "../../synth-parts/editor/DroneCanvas"
import type {DroneMachine} from "../../synth-parts/editor/DroneMachine"
import {DronePads} from "../../synth-parts/editor/DronePads"
import type {StageGrip, StagePoint} from "../../synth-parts/editor/DroneStage"
import {HandpanField} from "./HandpanField"
import {HandpanPainter} from "./HandpanPainter"

// the key of the lowest field
const FirstKey = 36
// where the device tells how loud the fields are
const Levels = 2

/** the steel to play on, beside what it is and how it is tuned */
export const HandpanPicture = (context: PluginEditorContext, machine: DroneMachine, large: boolean): HTMLElement => {
    const {edit, parameters, project} = context
    const {Count, Large, Small, distance, fieldOf, indexAt} = HandpanField
    const layout = large ? Large : Small
    const {size, kinds, scales, body} = layout
    const [kind, scale] = [parameters.number("kind"), parameters.number("scale")]
    const painter = new HandpanPainter(layout)
    // the middle of a field is full, its rim is light
    const strike = (field: int, point: StagePoint, strength: number): Terminable =>
        project.audition(FirstKey + field, (0.9 - 0.35 * Math.min(1, distance(fieldOf(body, field), point))) * strength)
    const play = (start: StagePoint): StageGrip => {
        const held = {field: indexAt(body, start), note: Terminable.Empty}
        if (held.field !== -1) {held.note = strike(held.field, start, 1)}
        return {
            move: point => {
                const field = indexAt(body, point)
                if (field === held.field) {return}
                held.note.terminate()
                held.field = field
                held.note = field === -1 ? Terminable.Empty : strike(field, point, 0.75)
            },
            end: () => held.note.terminate()
        }
    }
    return DroneCanvas(context, {
        size,
        paint: (canvas, seconds) => painter.paint(canvas, {
            seconds, kind: kind.getValue(), scale: scale.getValue(), hertz: machine.hertz,
            levels: Array.from({length: Count}, (_, field) => machine.shown[Levels + field])
        }),
        grip: point => {
            const [chosen, tuned] = [kinds, scales].map(boxes => boxes.findIndex(box => DronePads.contains(box, point)))
            if (chosen !== -1) {
                edit(() => kind.setValue(chosen))
                return undefined
            }
            if (tuned !== -1) {
                edit(() => scale.setValue(tuned))
                return undefined
            }
            return distance(body, point) <= 1 ? play(point) : undefined
        }
    })
}
