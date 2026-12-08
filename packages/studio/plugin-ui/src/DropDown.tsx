import css from "./DropDown.sass?inline"
import {Func, isDefined, Lifecycle, MutableObservableValue, Procedure} from "@opendaw/lib-std"
import {createElement, Inject} from "@opendaw/lib-jsx"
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
    const injectLabel = Inject.value(mapping(owner.getValue()))
    lifecycle.own(owner.subscribe(owner => {injectLabel.value = mapping(owner.getValue())}))
    const label: HTMLLabelElement = (
        <label>
            <span className="text">{injectLabel}</span>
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
