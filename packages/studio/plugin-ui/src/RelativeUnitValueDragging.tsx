import {
    clampUnit,
    EmptyExec,
    Lifecycle,
    Nullable,
    Option,
    panic,
    StringResult,
    Terminable,
    Terminator,
    unitValue,
    ValueGuide
} from "@opendaw/lib-std"
import {createElement, Group, JsxValue} from "@opendaw/lib-jsx"
import {Events} from "@opendaw/lib-dom"
import {Runtime} from "@opendaw/lib-runtime"
import {ValueDragging} from "./ValueDragging"
import {Edits} from "./Edits"
import {UiHost} from "./UiHost"

export type DraggedValue = {
    readonly valueMapping: { floating(): boolean }
    getPrintValue(): Readonly<StringResult>
    setPrintValue(text: string): void
    getUnitValue(): unitValue
    setUnitValue(value: unitValue): void
}

type Construct = {
    lifecycle: Lifecycle
    editing: Edits
    parameter: DraggedValue
    supressValueFlyout?: boolean
    options?: ValueGuide.Options
}

const lookForSolidElement = (element: Element): Element => {
    let elem: Nullable<Element> = element
    while (getComputedStyle(elem).display === "contents") {
        elem = elem.firstElementChild
        if (elem === null) {
            return panic("Illegal State. No solid element found.")
        }
    }
    return elem
}

export const RelativeUnitValueDragging = ({
                                              lifecycle, editing, parameter, supressValueFlyout, options
                                          }: Construct, children: JsxValue) => {
    const element: HTMLElement = (<Group>{children}</Group>)
    lifecycle.ownAll(
        Events.subscribeDblDwn(element, () => {
            const solid: Element = lookForSolidElement(element)
            const rect = solid.getBoundingClientRect()
            const printValue = parameter.getPrintValue()
            const resolvers = Promise.withResolvers<string>()
            resolvers.promise.then(value => {
                editing.modify(() => parameter.setPrintValue(value))
                editing.mark()
            }, EmptyExec)
            UiHost.get().textInput(element, {
                position: {x: rect.left, y: rect.top + (rect.height >> 1)},
                value: printValue.value, unit: printValue.unit, numeric: true, resolvers
            })
        }),
        supressValueFlyout === true ? Terminable.Empty : UiHost.get().valueTooltip(element, () => {
            const clientRect = lookForSolidElement(element).getBoundingClientRect()
            return ({
                clientX: clientRect.left + 8,
                clientY: clientRect.top + clientRect.height + 8,
                ...parameter.getPrintValue()
            })
        }),
        ValueDragging.installUnitValueRelativeDragging((_event: PointerEvent) => Option.wrap({
            start: (): unitValue => {
                editing.mark()
                element.classList.add("modifying")
                return parameter.getUnitValue()
            },
            modify: (value: unitValue) => editing.modify(() => parameter.setUnitValue(value), false),
            cancel: (prevValue: unitValue) => editing.modify(() => parameter.setUnitValue(prevValue), false),
            finalise: (_prevValue: unitValue, _newValue: unitValue): void => editing.mark(),
            finally: (): void => element.classList.remove("modifying")
        }), element, options),
        UiHost.get().subscribeWheelControls((() => {
            const terminator = lifecycle.own(new Terminator())
            return (enabled) => {
                terminator.terminate()
                if (!enabled) {return}
                let value: Nullable<unitValue> = null
                const debounceApprove = Runtime.debounce(() => {
                    value = null
                    editing.mark()
                })
                terminator.own(Events.subscribe(element, "wheel", event => {
                    value ??= parameter.getUnitValue()
                    const ratio = parameter.valueMapping.floating() ? 0.008 : 0.01
                    value = clampUnit(value - Math.sign(event.deltaY) * ratio)
                    editing.modify(() => parameter.setUnitValue(value!), false)
                    debounceApprove()
                    event.preventDefault()
                    event.stopImmediatePropagation()
                }))
            }
        })())
    )
    return element
}