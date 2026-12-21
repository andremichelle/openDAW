import css from "./DropDown.sass?inline"
import {Func, isDefined, Lifecycle, MutableObservableValue, Procedure} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {Icon} from "@opendaw/studio-icons"
import {Html} from "@opendaw/lib-dom"
import {Appearance} from "./ButtonCheckboxRadio"
import {MenuButton} from "./MenuButton"

const className = Html.adoptStyleSheet(css, "DropDown")

type Construct<T> = {
    lifecycle: Lifecycle
    owner: MutableObservableValue<T>
    mapping: Func<T, string>
    // opens the menu of the values on a press of the button
    menu: Procedure<HTMLButtonElement>
    appearance?: Appearance
    width?: string
}

export const DropDown = <T, >({lifecycle, owner, mapping, menu, appearance, width}: Construct<T>) => {
    const text: HTMLSpanElement = <span className="text">{mapping(owner.getValue())}</span>
    lifecycle.own(owner.subscribe(owner => {text.textContent = mapping(owner.getValue())}))
    const label: HTMLLabelElement = (
        <label>
            {text}
            <Icon symbol={IconSymbol.Dropdown}/>
        </label>
    )
    if (isDefined(width)) {label.style.setProperty("--drop-down-width", width)}
    return (
        <div className={className}>
            <MenuButton menu={menu} appearance={appearance ?? {framed: true, color: Colors.dark, activeColor: Colors.gray}}>
                {label}
            </MenuButton>
        </div>
    )
}
