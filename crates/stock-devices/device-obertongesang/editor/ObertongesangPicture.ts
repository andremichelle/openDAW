import {clamp} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DroneCanvas} from "../../synth-parts/editor/DroneCanvas"
import type {DroneMachine} from "../../synth-parts/editor/DroneMachine"
import type {StagePoint} from "../../synth-parts/editor/DroneStage"
import {ObertongesangPainter} from "./ObertongesangPainter"
import {ObertongesangSky} from "./ObertongesangSky"

/** a singing mouth under an arc of stars, a star is an overtone */
export const ObertongesangPicture = (context: PluginEditorContext, machine: DroneMachine): HTMLElement => {
    const {parameters} = context
    const {Mouth, isSky, overtoneAt} = ObertongesangSky
    const [vowel, open, overtone] = [parameters.number("vowel"), parameters.number("open"), parameters.number("overtone")]
    const painter = new ObertongesangPainter()
    const choose = (point: StagePoint) => overtone.setValue(overtoneAt(point))
    const shape = ({x, y}: StagePoint) => {
        vowel.setValue(clamp(0.5 + (x - Mouth.x) / (Mouth.width * 2), 0, 1))
        open.setValue(clamp(0.5 + (y - Mouth.y) / (Mouth.height * 1.6), 0, 1))
    }
    return DroneCanvas(context, {
        backdrop: (canvas, width, height) => painter.paintSky(canvas, width, height),
        paint: (canvas, seconds) => painter.paint(canvas, {
            level: machine.level, seconds, chosen: overtone.getValue(), focus: parameters.number("focus").getValue(),
            vowel: machine.level > 0 ? machine.shown[2] : vowel.getValue(), open: machine.level > 0 ? machine.shown[3] : open.getValue(),
            overtone: machine.level > 0 ? machine.shown[4] : overtone.getValue()
        }),
        grip: point => machine.hold(isSky(point) ? choose : shape, point)
    })
}
