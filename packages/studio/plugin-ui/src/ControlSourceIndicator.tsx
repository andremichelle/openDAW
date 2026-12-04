import css from "./ControlSourceIndicator.sass?inline"
import {ControlSource, ControlSourceListener, isNull, Lifecycle, ObservableValue, Subscription, Terminable} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {AnimationFrame, Html} from "@opendaw/lib-dom"

export type ControlSources = { catchupAndSubscribeControlSources(listener: ControlSourceListener): Subscription }

// The control-source ring every automatable control shows: it follows the control's own bounds and lights up per source
// (automation, midi, modulation, external)
export namespace ControlSourceIndicator {
    // the class of the element holding a control and its ring
    export const className = Html.adoptStyleSheet(css, "AutomationControl")

    const getChildrenBounds = (element: Element, offset: number): DOMRect => {
        const rect = element.getBoundingClientRect()
        if (rect.width > 0 || rect.height > 0) {
            return new DOMRect(rect.left - offset, rect.top - offset,
                rect.width + offset * 2, rect.height + offset * 2)
        }
        let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity
        for (const child of element.children) {
            const childRect = child.getBoundingClientRect()
            if (childRect.width === 0 && childRect.height === 0) {continue}
            left = Math.min(left, childRect.left)
            top = Math.min(top, childRect.top)
            right = Math.max(right, childRect.right)
            bottom = Math.max(bottom, childRect.bottom)
        }
        if (left === Infinity) {return new DOMRect()}
        return new DOMRect(left - offset, top - offset,
            right - left + offset * 2, bottom - top + offset * 2)
    }

    const syncIndicator = (indicator: HTMLElement, target: Element, offset: number): void => {
        const bounds = getChildrenBounds(target, offset)
        const offsetParent = indicator.offsetParent
        if (isNull(offsetParent)) {
            indicator.style.left = `${bounds.left}px`
            indicator.style.top = `${bounds.top}px`
        } else {
            const parentRect = offsetParent.getBoundingClientRect()
            const {clientLeft, clientTop, scrollLeft, scrollTop} = offsetParent
            indicator.style.left = `${bounds.left - parentRect.left - clientLeft + scrollLeft}px`
            indicator.style.top = `${bounds.top - parentRect.top - clientTop + scrollTop}px`
        }
        indicator.style.width = `${bounds.width}px`
        indicator.style.height = `${bounds.height}px`
    }

    // appends the ring to `host`, drawn around `target`, `mapMode` shows it while controls are mapped to MIDI
    export const install = (lifecycle: Lifecycle, sources: ControlSources, mapMode: ObservableValue<boolean>,
                            host: HTMLElement, target: Element, offset: number = 0): HTMLElement => {
        const indicator: HTMLElement = (<div className="automation-indicator hidden"/>)
        host.appendChild(indicator)
        const state: { sync: Terminable, count: number } = {sync: Terminable.Empty, count: 0}
        const updateVisibility = () => {
            const visible = state.count > 0 || mapMode.getValue()
            if (visible === !indicator.classList.contains("hidden")) {return}
            indicator.classList.toggle("hidden", !visible)
            state.sync.terminate()
            state.sync = visible ? AnimationFrame.add(() => syncIndicator(indicator, target, offset)) : Terminable.Empty
        }
        lifecycle.ownAll(
            sources.catchupAndSubscribeControlSources({
                onControlSourceAdd: (source: ControlSource) => {
                    indicator.classList.add(source)
                    state.count++
                    updateVisibility()
                },
                onControlSourceRemove: (source: ControlSource) => {
                    indicator.classList.remove(source)
                    state.count--
                    updateVisibility()
                }
            }),
            mapMode.catchupAndSubscribe(updateVisibility),
            Terminable.create(() => state.sync.terminate())
        )
        return indicator
    }
}
