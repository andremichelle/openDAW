import css from "./ParameterLabelKnob.sass?inline"
import {createElement, JsxValue} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"

const className = Html.adoptStyleSheet(css, "ParameterLabelKnob")

// the frame around a dragged knob and its value label
export const KnobFrame = (_: {}, children: JsxValue) => (<div className={className}>{children}</div>)
