import {isDefined, Optional} from "@opendaw/lib-std"
import {CardLayout, intersectRect, Rect, Size} from "@/ui/tour/TourPlacement"

export namespace TutorialMenuPlacement {
    const Gap = 12
    const Margin = 8
    // room for a submenu, so that the card moves only once
    const SubmenuWidth = 240

    // beside an open menu that would cover the card, a DOMRect has nothing to spread
    export const avoid = (layout: CardLayout, card: Size, {x, y, width, height}: Rect, viewport: Size): CardLayout =>
        goBeside(layout, card, {x, y, width: width + SubmenuWidth, height}, viewport)

    // beside the window of a plugin that would be covered by the card
    export const avoidWindow = (layout: CardLayout, card: Size, window: Rect, viewport: Size, target?: Rect): CardLayout => {
        if (layout.y >= window.y + window.height || layout.y + card.height <= window.y) {return layout}
        if (layout.x >= window.x + window.width || layout.x + card.width <= window.x) {return layout}
        const beside = goBeside(layout, card, window, viewport, target)
        return beside === layout ? inCorner(layout, card, window, viewport, target) : beside
    }

    // a window that leaves no room is covered where it has the least to show
    const inCorner = (layout: CardLayout, card: Size, {x, width}: Rect, viewport: Size, target: Optional<Rect>): CardLayout => {
        const y = Math.max(Margin, viewport.height - card.height - Margin)
        const right = Math.max(Margin, viewport.width - card.width - Margin)
        const free = (viewport.width - x - width >= x ? [right, Margin] : [Margin, right])
            .find(x => isFree({x, y, ...card}, target))
        return isDefined(free) ? {...layout, side: undefined, x: free, y} : layout
    }

    const isFree = (card: Rect, target: Optional<Rect>): boolean => !isDefined(target) || intersectRect(card, target).isEmpty()

    const goBeside = (layout: CardLayout, card: Size, {x, width}: Rect, viewport: Size, target?: Rect): CardLayout => {
        const end = x + width
        if (layout.x >= end || layout.x + card.width <= x) {return layout}
        const right = end + Gap
        const left = x - card.width - Gap
        const isBeside = (x: number): boolean => x >= Margin && x + card.width + Margin <= viewport.width
            && isFree({x, y: layout.y, ...card}, target)
        const free = [right, left].find(isBeside)
        return isDefined(free) ? {...layout, x: Math.round(free), side: undefined} : layout
    }
}
