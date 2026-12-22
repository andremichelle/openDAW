import {CardLayout, Rect, Size} from "@/ui/tour/TourPlacement"

export namespace TutorialMenuPlacement {
    const Gap = 12
    const Margin = 8
    // room for a submenu, so that the card moves only once
    const SubmenuWidth = 240

    // beside an open menu that would cover the card
    export const avoid = (layout: CardLayout, card: Size, menu: Rect, viewport: Size): CardLayout => {
        const end = menu.x + menu.width + SubmenuWidth
        if (layout.x >= end || layout.x + card.width <= menu.x) {return layout}
        const right = end + Gap
        const left = menu.x - card.width - Gap
        if (right + card.width + Margin <= viewport.width) {return {...layout, x: Math.round(right), side: undefined}}
        return left >= Margin ? {...layout, x: Math.round(left), side: undefined} : layout
    }
}
