import css from "./MurmelPicture.sass?inline"
import {int, isDefined} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {AnimationFrame, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {PadDrag} from "../../synth-parts/editor/PadDrag"
import {MurmelLabels} from "./MurmelLabels"
import {MurmelPainter} from "./MurmelPainter"

const className = Html.adoptStyleSheet(css, "MurmelPicture")

/** the living picture of a page, a finger on it moves the yellow and the pink knob */
export const MurmelPicture = (context: PluginEditorContext, page: int): HTMLElement => {
    const {lifecycle, parameters, project} = context
    const {Live} = MurmelPainter
    const {choice, name, paths} = MurmelLabels.Pages[page]
    const knobs = paths.map(path => parameters.number(path))
    const kind = parameters.number(choice?.path ?? "wobbleTarget")
    const live = new Float32Array(Live.pieces + 12 * Live.perPiece)
    const wave = new Float32Array(256)
    const wobbles = name === "Wackeln"
    const clock = {seconds: 0, last: performance.now(), dirty: true}
    const canvas = DefaultFactory.of(context).canvas(({context: pen, width, height}) => MurmelPainter.paint(pen, width, height, {
        page, kind: kind.getControlledValue(), knobs: knobs.map(knob => knob.getControlledUnitValue()), live, wave, seconds: clock.seconds
    }))
    const changed = () => {clock.dirty = true}
    lifecycle.ownAll(
        project.floats(0, values => live.set(values.subarray(0, live.length))),
        project.floats(1, values => wave.set(values.subarray(0, wave.length))),
        project.subscribeToUpdates(changed),
        ...[...knobs, kind].map(parameter => parameter.subscribe(changed)),
        PadDrag.attach(context, canvas.element, ({x, y}) => {
            const [first, second] = knobs
            if (isDefined(choice) && choice.kinds[kind.getValue()].name === "Aus") {return}
            first.setUnitValue(x)
            second.setUnitValue(y)
        }),
        AnimationFrame.add(() => {
            const now = performance.now()
            const moves = wobbles || live[Live.level] > 1e-4 || live[Live.count] > 0
            // at rest it is not drawn again
            if (moves) {clock.seconds += Math.min(0.1, (now - clock.last) / 1000)}
            clock.last = now
            if (!moves && !clock.dirty) {return}
            clock.dirty = moves
            canvas.update()
        })
    )
    return <div className={className}>{canvas.element}</div>
}
