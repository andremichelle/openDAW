import css from "./DuckerDisplay.sass?inline"
import {clamp, EmptyExec, isDefined, Option} from "@opendaw/lib-std"
import {Dragging, Events, Html} from "@opendaw/lib-dom"
import {createElement} from "@opendaw/lib-jsx"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {DuckerHistory, DuckerScale} from "./DuckerHistory"

const className = Html.adoptStyleSheet(css, "DuckerDisplay")

const GrabDistance = 6
const HandleSize = 5

const HistorySize = 512

export const DuckerDisplay = (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, fields, boxes, theme, ui, project, edit, mark, revert} = context
    const factory = DefaultFactory.of(context)
    const threshold = parameters.number("threshold")
    const range = parameters.number("range")
    const sideChain = fields.pointer("sideChain")
    const history = new DuckerHistory(HistorySize)
    const thresholdY = (height: number) => height * (1.0 - DuckerScale.dbToUnit(threshold.getControlledValue()))
    const display = factory.canvas(({context, width, height, devicePixelRatio}) => {
        context.clearRect(0, 0, width, height)
        const columns = Math.min(Math.ceil(width / devicePixelRatio), history.capacity)
        const step = devicePixelRatio
        const area = (value: number): Path2D => {
            const path = new Path2D()
            path.moveTo(width, height)
            for (let age = 0; age < columns; age++) {
                path.lineTo(width - age * step, height * (1.0 - DuckerScale.gainToUnit(history.value(age, value))))
            }
            path.lineTo(width - (columns - 1) * step, height)
            path.closePath()
            return path
        }
        const grey = area(isDefined(boxes.targetOf(sideChain)) ? 2 : 0)
        context.fillStyle = theme.color("white", 0.18)
        context.fill(grey)
        context.strokeStyle = theme.color("white", 0.35)
        context.lineWidth = devicePixelRatio
        context.stroke(grey)
        const blue = area(1)
        const gradient = context.createLinearGradient(0, 0, 0, height)
        gradient.addColorStop(0.0, theme.color("blue", 0.5))
        gradient.addColorStop(1.0, theme.color("blue", 0.05))
        context.fillStyle = gradient
        context.fill(blue)
        context.strokeStyle = theme.color("blue")
        context.lineWidth = devicePixelRatio * 1.5
        context.stroke(blue)
        const reduction = new Path2D()
        for (let age = 0; age < columns; age++) {
            const y = height * (1.0 - DuckerScale.reductionToUnit(history.value(age, 3)))
            if (age === 0) {reduction.moveTo(width, y)} else {reduction.lineTo(width - age * step, y)}
        }
        context.strokeStyle = theme.color("white", 0.8)
        context.lineWidth = devicePixelRatio
        context.stroke(reduction)
        const rangeValue = range.getControlledValue()
        if (rangeValue > 0.0 && rangeValue < 1.0) {
            const floorDb = threshold.getControlledValue() + 20.0 * Math.log10(1.0 - rangeValue)
            const y = Math.round(height * (1.0 - DuckerScale.dbToUnit(floorDb)))
            context.fillStyle = theme.color("blue")
            context.fillRect(0, y - devicePixelRatio * 0.5, width, devicePixelRatio)
        }
        const y = Math.round(thresholdY(height))
        context.fillStyle = theme.color("white")
        context.fillRect(0, y - devicePixelRatio * 0.5, width, devicePixelRatio)
        const size = HandleSize * devicePixelRatio
        context.beginPath()
        context.moveTo(0, y - size)
        context.lineTo(size * 1.4, y)
        context.lineTo(0, y + size)
        context.closePath()
        context.fill()
    })
    const canvas = display.element
    const nearThreshold = (event: PointerEvent | MouseEvent): boolean => {
        const rect = canvas.getBoundingClientRect()
        return Math.abs(event.clientY - rect.top - thresholdY(rect.height)) <= GrabDistance
    }
    lifecycle.ownAll(
        project.floats(0, values => {if (history.receive(values) > 0) {display.update()}}),
        threshold.subscribe(display.update),
        range.subscribe(display.update),
        sideChain.subscribe(display.update),
        Events.subscribe(canvas, "pointermove", event => canvas.classList.toggle("grab", nearThreshold(event))),
        Dragging.attach(canvas, event => {
            if (!nearThreshold(event)) {return Option.None}
            const rect = canvas.getBoundingClientRect()
            const startY = thresholdY(rect.height)
            mark()
            return Option.wrap({
                update: (position: Dragging.Event) => {
                    const db = DuckerScale.unitToDb(1.0 - (startY + position.clientY - event.clientY) / rect.height)
                    edit(() => threshold.setValue(clamp(db, DuckerScale.DbMin, DuckerScale.DbMax)), false)
                },
                cancel: () => revert(),
                approve: () => mark()
            })
        }),
        Events.subscribe(canvas, "dblclick", event => {
            if (!nearThreshold(event)) {return}
            const rect = canvas.getBoundingClientRect()
            const {value, unit} = threshold.getPrintValue()
            ui.floatingInput(canvas, value, {unit, numeric: true, at: {clientX: rect.left, clientY: rect.top + thresholdY(rect.height)}})
                .then(text => {
                    edit(() => threshold.setPrintValue(text))
                    mark()
                }, EmptyExec)
        })
    )
    return <div className={className}>{canvas}</div>
}
