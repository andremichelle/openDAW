import {isDefined, Lifecycle, ObservableValue, Procedure} from "@opendaw/lib-std"
import {createElement, JsxValue} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Appearance, ButtonCheckboxRadio} from "./ButtonCheckboxRadio"

export type ButtonParameters = {
    lifecycle: Lifecycle
    onClick: Procedure<MouseEvent>
    onInit?: Procedure<HTMLElement>
    style?: Partial<CSSStyleDeclaration>
    className?: string
    appearance?: Appearance
    disabled?: ObservableValue<boolean>
}

export const Button = ({
                           lifecycle,
                           onClick,
                           onInit,
                           style,
                           className,
                           appearance,
                           disabled
                       }: ButtonParameters, children: JsxValue) => {
    const id = Html.nextID()
    const input: HTMLInputElement = <input type="button" id={id} onclick={onClick} onInit={onInit}/>
    const label: HTMLLabelElement = (<label htmlFor={id}>{children}</label>)
    label.style.setProperty("--label-cursor", appearance?.cursor ?? "auto")
    const wrapper: HTMLElement = (
        <ButtonCheckboxRadio lifecycle={lifecycle}
                             style={style}
                             className={className}
                             appearance={appearance}
                             dataClass="button">
            {input}
            {label}
        </ButtonCheckboxRadio>
    )
    if (isDefined(disabled)) {
        lifecycle.own(disabled.catchupAndSubscribe(owner =>
            wrapper.classList.toggle("disabled", owner.getValue())))
    }
    return wrapper
}