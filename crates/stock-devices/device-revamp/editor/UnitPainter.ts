import {asDefined, Exec, isNull, Nullable, Procedure} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {Scale} from "./Scales"

export class UnitPainter {
    readonly #xAxis: Scale
    readonly #yAxis: Scale
    readonly #display: PluginEditorContext.Display

    #canvas: Nullable<PluginEditorContext.Canvas> = null
    #isResized: boolean = true

    constructor(factory: DefaultFactory,
                xAxis: Scale,
                yAxis: Scale,
                render: Procedure<UnitPainter>) {
        this.#xAxis = xAxis
        this.#yAxis = yAxis
        this.#display = factory.canvas(canvas => {
            const previous = this.#canvas
            this.#isResized = isNull(previous) || previous.width !== canvas.width || previous.height !== canvas.height
                || previous.devicePixelRatio !== canvas.devicePixelRatio
            this.#canvas = canvas
            render(this)
        })
    }

    readonly requestUpdate: Exec = (): void => this.#display.update()

    xToUnit(x: number): number {return this.#xAxis.normToUnit(x / this.actualWidth)}
    unitToX(value: number): number {return this.#xAxis.unitToNorm(value) * this.actualWidth}
    yToUnit(y: number): number {return this.#yAxis.normToUnit(1.0 - y / this.actualHeight)}
    unitToY(value: number): number {return (1.0 - this.#yAxis.unitToNorm(value)) * this.actualHeight}
    get element(): HTMLCanvasElement {return this.#display.element}
    get context(): CanvasRenderingContext2D {return this.#current.context}
    get isResized(): boolean {return this.#isResized}
    get actualWidth(): number {return this.#current.width}
    get actualHeight(): number {return this.#current.height}

    get #current(): PluginEditorContext.Canvas {return asDefined(this.#canvas, "UnitPainter has not painted yet")}
}
