import css from "./LazyEditor.sass?inline"
import {Func, Lifecycle} from "@opendaw/lib-std"
import {createElement, JsxValue, replaceChildren} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"

const className = Html.adoptStyleSheet(css, "LazyEditor")

export namespace LazyEditor {
    // a device editor whose module loads the first time it is shown (its own chunk), laid out as if it were there
    export const of = <M, >(lifecycle: Lifecycle, load: () => Promise<M>, render: Func<M, JsxValue>): HTMLElement => {
        const element: HTMLElement = <div className={className} data-drag/>
        const state = {alive: true}
        lifecycle.own({terminate: () => state.alive = false})
        load().then(module => {
            if (state.alive) {replaceChildren(element, render(module))}
        })
        return element
    }
}
