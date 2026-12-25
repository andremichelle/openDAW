import css from "./DroneCanvas.sass?inline"
import {Optional} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {AnimationFrame, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {DroneStage, StageGrip, StagePoint, StageSize} from "./DroneStage"

const className = Html.adoptStyleSheet(css, "DroneCanvas")

/** draws a stage that fits its box with `paint` and gives its places to fingers */
export const DroneCanvas = (context: PluginEditorContext, {size, paint, grip}: {
    readonly size: StageSize
    readonly paint: (context: CanvasRenderingContext2D, seconds: number) => void
    readonly grip: (point: StagePoint) => Optional<StageGrip>
}): HTMLElement => {
    const canvas = DefaultFactory.of(context).canvas(({context, width, height}) => {
        const {scale, x, y} = DroneStage.fit(size, width, height)
        context.clearRect(0, 0, width, height)
        context.save()
        context.translate(x, y)
        context.scale(scale, scale)
        paint(context, performance.now() / 1000)
        context.restore()
    })
    const element: HTMLElement = <div className={className}>{canvas.element}</div>
    context.lifecycle.ownAll(DroneStage.attach(element, size, grip), AnimationFrame.add(() => canvas.update()))
    return element
}
