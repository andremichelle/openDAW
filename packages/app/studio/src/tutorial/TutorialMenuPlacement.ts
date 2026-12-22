import {CardLayout, Rect, Size} from "@/ui/tour/TourPlacement"

export namespace TutorialMenuPlacement {
    const Gap = 12
    const Margin = 8
    // room for a submenu, so that the card moves only once
    const SubmenuWidth = 240

    // beside an open menu that would cover the card
    export const avoid = (layout: CardLayout, card: Size, menu: Rect, viewport: Size): CardLayout =>
        goBeside(layout, card, {...menu, width: menu.width + SubmenuWidth}, viewport)

    // beside the window of a plugin that would be covered by the card
    export const avoidWindow = (layout: CardLayout, card: Size, window: Rect, viewport: Size): CardLayout =>
        layout.y >= window.y + window.height || layout.y + card.height <= window.y ? layout : goBeside(layout, card, window, viewport)

    const goBeside = (layout: CardLayout, card: Size, {x, width}: Rect, viewport: Size): CardLayout => {
        const end = x + width
        if (layout.x >= end || layout.x + card.width <= x) {return layout}
        const right = end + Gap
        const left = x - card.width - Gap
        if (right + card.width + Margin <= viewport.width) {return {...layout, x: Math.round(right), side: undefined}}
        return left >= Margin ? {...layout, x: Math.round(left), side: undefined} : layout
    }
}
