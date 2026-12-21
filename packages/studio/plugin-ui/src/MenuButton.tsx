import css from "./MenuButton.sass?inline"
import {createElement, JsxValue} from "@opendaw/lib-jsx"
import {Color, getOrProvide, isDefined, Procedure, ValueOrProvider} from "@opendaw/lib-std"
import {Html} from "@opendaw/lib-dom"

const className = Html.adoptStyleSheet(css, "MenuButton")

export type MenuButtonAppearance = {
    color?: Color
    activeColor?: Color
    framed?: boolean
    tinyTriangle?: boolean
    tooltip?: ValueOrProvider<string>
}

type Construct = {
    // opens the menu on a press of the button
    menu: Procedure<HTMLButtonElement>
    onInit?: Procedure<HTMLButtonElement>
    style?: Partial<CSSStyleDeclaration>
    appearance?: MenuButtonAppearance
    stretch?: boolean
    pointer?: boolean
    className?: string
}

export const MenuButton =
    ({menu, onInit, style, appearance, stretch, pointer, className: externalClassName}: Construct,
     children: JsxValue) => {
        const button: HTMLButtonElement = (
            <button onInit={onInit}
                    className={Html.buildClassList(className,
                        appearance?.framed && "framed", appearance?.tinyTriangle && "tiny-triangle",
                        stretch && "stretch", pointer && "pointer", externalClassName)}
                    title={getOrProvide(appearance?.tooltip) ?? ""}>{children}</button>
        )
        menu(button)
        if (isDefined(appearance?.color)) {
            button.style.setProperty("--color", appearance.color.toString())
        }
        if (isDefined(appearance?.activeColor)) {
            button.style.setProperty("--color-active", appearance.activeColor.toString())
        }
        if (isDefined(style)) {
            Object.assign(button.style, style)
        }
        return button
    }