import css from "./UpdateBubble.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {Lifecycle, Observer, Provider, Subscription, VitalSigns} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"

const className = Html.adoptStyleSheet(css, "UpdateBubble")

type Construct = {
    lifecycle: Lifecycle
    // what can be updated, one text each
    find: Provider<Promise<ReadonlyArray<string>>>
    // the update dialog
    open: Provider<Promise<unknown>>
    // tells when to look again besides after the dialog
    subscribe?: (observer: Observer<void>) => Subscription
}

// a bubble beside a tab of the dashboard while something in it has an update, a click opens the update dialog
export const UpdateBubble = ({lifecycle, find, open, subscribe}: Construct) => {
    // a check that ends after the dashboard is gone is dropped
    const vitals = lifecycle.own(new VitalSigns())
    const element: HTMLElement = (
        <span className={Html.buildClassList(className, "hidden")}
              onclick={(event: MouseEvent) => {
                  event.preventDefault() // the label would pick the tab
                  event.stopPropagation() // the dialog, not the tab
                  open().then(refresh)
              }}>Updates available</span>
    )
    const checks = {generation: 0}
    const refresh = (): Promise<void> => {
        const generation = ++checks.generation
        return find().then(updates => {
            if (vitals.isTerminated || generation !== checks.generation) {return}
            element.title = `Updates: ${updates.join(", ")}`
            element.classList.toggle("hidden", updates.length === 0)
        }, error => console.warn("UpdateBubble: the check failed", error))
    }
    if (subscribe !== undefined) {lifecycle.own(subscribe(() => refresh()))}
    refresh()
    return element
}
