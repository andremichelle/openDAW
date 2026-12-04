import css from "./FoldEditor.sass?inline"
import {TAU} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {dbToGain, wavefold} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

const className = Html.adoptStyleSheet(css, "FoldEditor")

// Fold's controls area: the oversampling, the folded sine at the current drive, drive and volume
// (plans/opendaw-plugin-fold.md, section 3)
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, fields, theme} = context
    const factory = DefaultFactory.of(context)
    const drive = parameters.number("drive")
    const volume = parameters.number("volume")
    const display = factory.canvas(({context, devicePixelRatio, width, height}) => {
        const scale = 16 // oversampling of the drawing
        const w = width * scale
        const h2 = height * scale * 0.5
        const amountGain = dbToGain(drive.getControlledValue())
        const toY = (value: number) => h2 - (h2 - devicePixelRatio * 2 * scale) * value
        context.save()
        context.scale(1.0 / scale, 1.0 / scale)
        context.lineWidth = devicePixelRatio * scale
        context.beginPath()
        context.moveTo(0, toY(0.0))
        context.lineTo(w, toY(0.0))
        context.strokeStyle = theme.color("shadow")
        context.stroke()
        context.beginPath()
        context.moveTo(0, toY(0.0))
        for (let x = 1; x <= w; x++) {
            context.lineTo(x, toY(wavefold(Math.sin(x / w * TAU) * amountGain)))
        }
        context.strokeStyle = theme.display(0.75)
        context.stroke()
        context.restore()
    })
    lifecycle.own(drive.catchupAndSubscribe(display.update))
    return (
        <div className={className}>
            <div className="oversampling">
                <h1>Oversampling</h1>
                {factory.radioGroup(fields.number("overSampling"), [
                    {value: 0, label: "2"}, {value: 1, label: "4"}, {value: 2, label: "8"}
                ])}
            </div>
            {display.element}
            <div className="controls">
                <div className="drive">{factory.knob(drive)}</div>
                <div className="volume">{factory.knob(volume)}</div>
            </div>
        </div>
    )
}
