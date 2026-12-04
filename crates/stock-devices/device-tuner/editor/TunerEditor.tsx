import css from "./TunerEditor.sass?inline"
import {clamp, isDefined, MutableObservableValue, Option, Optional} from "@opendaw/lib-std"
import {Dragging, Events, Html} from "@opendaw/lib-dom"
import {createElement} from "@opendaw/lib-jsx"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {TunerRangeGesture} from "./TunerRangeGesture"
import {TunerRenderer} from "./TunerRenderer"
import {TunerRange, TunerTiming, TunerViewState} from "./TunerViewState"

const className = Html.adoptStyleSheet(css, "TunerEditor")

// Tuner's controls area: view, display or range, readout and reference above the meter or the pitch history
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, fields, theme, project, edit} = context
    const factory = DefaultFactory.of(context)
    const enabled = fields.boolean("enabled")
    const reference = parameters.number("reference")
    const view = fields.number("view")
    const showFrequency = fields.boolean("showFrequency")
    const autoFollow = fields.boolean("autoFollow")
    const historyCenter = fields.number("historyCenter")
    const historySpan = fields.number("historySpan")
    const strobe = fields.boolean("strobe")
    const state = new TunerViewState(historyCenter.getValue(), historySpan.getValue())
    const renderer = new TunerRenderer(state, theme)
    const pending: { timer: Optional<number> } = {timer: undefined}
    const range = (): TunerRange => ({center: historyCenter.getValue(), span: historySpan.getValue()})
    const update = () => state.update(performance.now(), enabled.getValue(),
        reference.getControlledValue(), autoFollow.getValue(), range())
    const display = factory.canvas(canvas => {
        update()
        renderer.paint(canvas, performance.now(), view.getValue() === 1, strobe.getValue(),
            showFrequency.getValue(), reference.getControlledValue())
    })
    const canvas = display.element
    const refresh = () => {
        update()
        display.update()
        if (isDefined(pending.timer) || !state.animating(view.getValue() === 1)) {return}
        pending.timer = window.setTimeout(() => {
            pending.timer = undefined
            refresh()
        }, TunerTiming.interval)
    }
    lifecycle.ownAll(
        {terminate: () => {if (isDefined(pending.timer)) {window.clearTimeout(pending.timer)}}},
        project.floats(0, values => {
            if (state.receive(values, performance.now())) {refresh()}
        }),
        reference.subscribe(refresh),
        enabled.subscribe(refresh),
        ...[view, showFrequency, strobe, autoFollow, historyCenter, historySpan].map(field => field.subscribe(refresh)),
        Dragging.attach(canvas, event => {
            if (view.getValue() !== 1) {return Option.None}
            const gesture = new TunerRangeGesture(state, canvas.clientWidth, canvas.clientHeight,
                next => edit(() => {
                    autoFollow.setValue(false)
                    historyCenter.setValue(next.center)
                    historySpan.setValue(next.span)
                }))
            return Option.wrap({
                update: (position: Dragging.Event) => {
                    gesture.move(position.clientX - event.clientX, position.clientY - event.clientY)
                    refresh()
                },
                approve: () => gesture.approve(),
                cancel: () => gesture.cancel(),
                finally: refresh
            })
        }),
        Events.subscribe(canvas, "dblclick", () => {
            if (view.getValue() === 1) {edit(() => autoFollow.setValue(true))}
        })
    )
    const follow: MutableObservableValue<boolean> = {
        getValue: () => autoFollow.getValue(),
        setValue: (value: boolean) => edit(() => {
            if (!value && autoFollow.getValue()) {historyCenter.setValue(clamp(state.center, 12, 120))}
            autoFollow.setValue(value)
        }),
        subscribe: observer => autoFollow.subscribe(() => observer(follow)),
        catchupAndSubscribe: observer => {
            observer(follow)
            return follow.subscribe(observer)
        }
    }
    const displayHeading: HTMLElement = <h1/>
    const meterDisplay = factory.radioGroup(strobe, [
        {value: false, label: "Needle", tooltip: "A marker points at the deviation"},
        {value: true, label: "Strobe", tooltip: "Stripes move while out of tune and stand still in tune"}
    ], {framed: false})
    const historyDisplay = factory.radioGroup(follow, [
        {value: true, label: "Follow", tooltip: "The note range follows the played note"},
        {value: false, label: "Fixed", tooltip: "Drag to pan and zoom, double-click to follow again"}
    ], {framed: false})
    lifecycle.own(view.catchupAndSubscribe(field => {
        const history = field.getValue() === 1
        displayHeading.textContent = history ? "Range" : "Display"
        meterDisplay.classList.toggle("hidden", history)
        historyDisplay.classList.toggle("hidden", !history)
    }))
    return (
        <div className={className}>
            <div className="controls">
                <div>
                    <h1>View</h1>
                    {factory.radioGroup(view, [
                        {value: 0, label: "Meter", tooltip: "Deviation from the nearest note"},
                        {value: 1, label: "History", tooltip: "Pitch of the last eight seconds"}
                    ], {framed: false})}
                </div>
                <div>
                    {displayHeading}
                    <div className="stack">{meterDisplay}{historyDisplay}</div>
                </div>
                <div>
                    <h1>Readout</h1>
                    {factory.radioGroup(showFrequency, [
                        {value: false, label: "Cents", tooltip: "Deviation in cents"},
                        {value: true, label: "Hz", tooltip: "Frequency in Hertz"}
                    ], {framed: false})}
                </div>
                <div>
                    <h1>Reference</h1>
                    {factory.parameterLabel(reference, {align: "end", flyout: true, automation: false})}
                </div>
            </div>
            {canvas}
        </div>
    )
}
