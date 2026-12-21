import css from "./Column.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {createElement, JsxValue} from "@opendaw/lib-jsx"
import {Color, isDefined} from "@opendaw/lib-std"

const className = Html.adoptStyleSheet(css, "Column")

type Construct = {
    ems: ReadonlyArray<number>
    space?: number,
    color?: Color
    // moves the column down by that many em
    offset?: number
    style?: Partial<CSSStyleDeclaration>
}

export const Column = ({ems, space, color, offset, style}: Construct, children: JsxValue) => {
    const element: HTMLElement = (<div className={Html.buildClassList(className, isDefined(color) && "colored")}>{children}</div>)
    element.style.setProperty("--column-rows", ems.map(em => em === 0 ? "auto" : `${em}em`).join(" "))
    element.style.setProperty("--column-space", `${space ?? 0}em`)
    element.style.setProperty("--column-offset", `${offset ?? 0}em`)
    if (isDefined(color)) {element.style.setProperty("--column-color", color.toString())}
    if (isDefined(style)) {Object.assign(element.style, style)}
    return element
}