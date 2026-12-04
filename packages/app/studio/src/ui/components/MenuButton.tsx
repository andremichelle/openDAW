import {createElement, JsxValue} from "@opendaw/lib-jsx"
import {Procedure} from "@opendaw/lib-std"
import {MenuItem} from "@opendaw/studio-core"
import {MenuButton as HouseMenuButton, MenuButtonAppearance} from "@opendaw/plugin-ui"
import {MenuToggle} from "@/ui/components/MenuToggle"

type Construct = {
    root: MenuItem
    onInit?: Procedure<HTMLButtonElement>
    style?: Partial<CSSStyleDeclaration>
    appearance?: MenuButtonAppearance
    horizontal?: "left" | "right"
    stretch?: boolean
    pointer?: boolean
    groupId?: string
    className?: string
}

export const MenuButton =
    ({root, onInit, style, appearance, horizontal, stretch, pointer, groupId, className}: Construct, children: JsxValue) => (
        <HouseMenuButton menu={button => MenuToggle.install(button, root, {horizontal, groupId})} onInit={onInit} style={style}
                         appearance={appearance} stretch={stretch} pointer={pointer} className={className}>
            {children}
        </HouseMenuButton>
    )
