import {MenuItem} from "@opendaw/studio-core"
import {Menu} from "@/ui/components/Menu.tsx"
import {Option, Subscription, Terminator} from "@opendaw/lib-std"
import {Layers} from "@/ui/surface/Layers.tsx"
import {AnimationFrame, Events, Html} from "@opendaw/lib-dom"

export namespace MenuToggle {
    // vertical "up" opens the menu above the element (one in the footer)
    export type Options = {
        readonly horizontal?: "left" | "right", readonly vertical?: "down" | "up", readonly groupId?: string
    }

    // a press on `element` opens the menu of `root` below it and marks it active, another press closes it
    export const install = (element: HTMLElement, root: MenuItem, options?: Options): Subscription => {
        const terminator = new Terminator()
        const state: { current: Option<Menu>, touchDown: boolean } = {current: Option.None, touchDown: false}
        const toggle = (): void => {
            state.current = state.current.match({
                none: () => {
                    element.classList.add("active")
                    const rect = element.getBoundingClientRect()
                    const menu = Menu.create(root, options?.groupId)
                    menu.moveTo(rect[options?.horizontal ?? "left"], rect.bottom + Menu.Padding)
                    menu.attach(Layers.get(element).flyout)
                    if (options?.vertical === "up") {
                        menu.moveTo(rect[options?.horizontal ?? "left"],
                            rect.top - Menu.Padding - menu.element.getBoundingClientRect().height)
                    }
                    menu.own({terminate: toggle})
                    menu.own(AnimationFrame.add(() => {if (!element.isConnected) {menu.terminate()}}))
                    return Option.wrap(menu)
                },
                some: menu => {
                    element.classList.remove("active")
                    menu.terminate()
                    return Option.None
                }
            })
        }
        terminator.ownAll(
            Events.subscribe(element, "pointerdown", (event: PointerEvent) => {
                state.touchDown = event.pointerType === "touch"
                // iOS focuses on the compat mousedown after release, blurring the menu away
                if (state.touchDown) {return}
                if (event.ctrlKey || !Events.isPrimaryButton(event) || !root.hasChildren) {return}
                event.stopPropagation()
                toggle()
            }),
            Events.subscribe(element, "click", (event: MouseEvent) => {
                if (!state.touchDown) {return}
                state.touchDown = false
                if (!root.hasChildren) {return}
                event.stopPropagation()
                toggle()
            }),
            Events.subscribe(element, "pointerenter", (event: PointerEvent) => {
                if (event.pointerType === "touch") {return}
                const focus = element.ownerDocument.activeElement
                if (focus instanceof HTMLElement && focus.getAttribute("data-menu-group-id") === options?.groupId) {
                    Html.unfocus(focus.ownerDocument.defaultView ?? window)
                    toggle()
                }
            }))
        return terminator
    }
}
