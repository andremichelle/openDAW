import css from "./FlexSpacer.sass?inline"
import {isDefined} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"

const className = Html.adoptStyleSheet(css, "FlexSpacer")

export const FlexSpacer = ({pixels}: { pixels?: number }) => {
    const element: HTMLElement = (<div className={Html.buildClassList(className, isDefined(pixels) && "fixed")}/>)
    if (isDefined(pixels)) {element.style.setProperty("--flex-spacer-pixels", `${pixels}px`)}
    return element
}