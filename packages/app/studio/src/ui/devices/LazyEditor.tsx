import css from "./LazyEditor.sass?inline"
import {Func, isDefined, Lifecycle} from "@opendaw/lib-std"
import {createElement, JsxValue, replaceChildren} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"

const className = Html.adoptStyleSheet(css, "LazyEditor")

export namespace LazyEditor {
    // a device editor whose module loads the first time it is shown (its own chunk), laid out as if it were there
    // a failed load shows `failed` (if given) and still rejects, so the error is reported
    export const of = <M, >(lifecycle: Lifecycle, load: () => Promise<M>, render: Func<M, JsxValue>,
                            failed?: Func<unknown, JsxValue>): HTMLElement => {
        const element: HTMLElement = <div className={className} data-drag/>
        const state = {alive: true}
        lifecycle.own({terminate: () => state.alive = false})
        load().then(module => {
            if (state.alive) {replaceChildren(element, render(module))}
        }, (reason: unknown) => {
            if (state.alive && isDefined(failed)) {replaceChildren(element, failed(reason))}
            throw reason
        })
        return element
    }
}
