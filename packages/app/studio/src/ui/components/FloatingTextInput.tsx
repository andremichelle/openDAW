import css from "./FloatingTextInput.sass?inline"
import {Errors, isDefined, Point} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Browser, Html} from "@opendaw/lib-dom"

const className = Html.adoptStyleSheet(css, "TextInput")

type Construct = {
    resolvers?: PromiseWithResolvers<string>
    position?: Point
    value?: boolean | number | string
    unit?: string
    numeric?: boolean
}

export const FloatingTextInput = ({resolvers, position, value, unit, numeric}: Construct) => {
    const focusElement = document.activeElement as HTMLElement
    const inputField: HTMLInputElement = (<input type="text" value={isDefined(value) ? String(value) : ""}/>)
    requestAnimationFrame(() => {
        inputField.select()
        inputField.focus()
    })
    if (isDefined(resolvers)) {
        const {reject, resolve} = resolvers
        const remove = () => {
            inputField.onblur = null
            inputField.onkeydown = null
            element.remove()
            focusElement?.focus()
        }
        const readValue = () => numeric ? inputField.value.replace(",", ".") : inputField.value
        const initial = inputField.value
        inputField.onblur = () => {
            remove()
            // closing the on-screen keyboard only blurs, the typed value must not get lost
            if (Browser.isCoarsePointer() && inputField.value !== initial) {resolve(readValue())} else {reject(Errors.AbortError)}
        }
        inputField.onkeydown = (event: KeyboardEvent) => {
            if (isDefined(event.key) && event.key.toLowerCase() === "enter") {
                remove()
                resolve(readValue())
            }
        }
    }
    const element: HTMLElement = (
        <div className={className} unit={unit}
             style={isDefined(position) ? {
                 position: "absolute",
                 transform: `translate(${position.x}px, ${position.y}px)`
             } : {}}>
            {inputField}
        </div>
    )
    return element
}