import {clamp, int, isDefined, Option, Optional} from "@opendaw/lib-std"
import {Dragging} from "@opendaw/lib-dom"
import {Workspace} from "@/ui/workspace/Workspace.ts"
import {ContentGlue} from "@/ui/workspace/ContentGlue.ts"
import {AxisProperty} from "@/ui/workspace/AxisProperty.ts"
import {PanelContents} from "@/ui/workspace/PanelContents.tsx"

/** moves the border between two panels, closed ones in between move along */
export namespace PanelResizing {
    type Side = { readonly constrains: Workspace.FlexLayoutConstrains, readonly element: HTMLElement }

    // the open panels up to a fixed one, nearest first
    const openSides = (glues: ReadonlyArray<ContentGlue>, panelContents: PanelContents): ReadonlyArray<Side> => {
        const sides: Array<Side> = []
        for (const {content, element} of glues) {
            if (panelContents.isClosed(content)) {continue}
            if (content.constrains.type !== "flex") {break}
            sides.push({constrains: content.constrains, element})
        }
        return sides
    }

    // a panel at its smallest leaves the border to the one behind it
    const movable = (sides: ReadonlyArray<Side>, size: "clientWidth" | "clientHeight"): Optional<Side> =>
        sides.find(({element, constrains}) => element[size] > constrains.minSize + 1) ?? sides[0]

    /** `border` is the index of the panel behind the border */
    export const begin = (siblings: ReadonlyArray<ContentGlue>,
                          border: int,
                          panelContents: PanelContents,
                          orientation: Workspace.Orientation,
                          beginEvent: Dragging.Event): Option<Dragging.Process> => {
        const direction = AxisProperty[orientation]
        const curr = movable(openSides(siblings.slice(0, border).reverse(), panelContents), direction.size)
        const next = movable(openSides(siblings.slice(border), panelContents), direction.size)
        if (!isDefined(curr) || !isDefined(next)) {return Option.None}
        const beginPointer = beginEvent[direction.pointer]
        const beginSize = curr.element[direction.size]
        const sumSize = beginSize + next.element[direction.size]
        const sumFlex = curr.constrains.flex + next.constrains.flex
        const minSize = Math.max(curr.constrains.minSize, sumSize - (next.constrains.maxSize ?? Number.MAX_SAFE_INTEGER))
        const maxSize = Math.min(curr.constrains.maxSize ?? Number.MAX_SAFE_INTEGER, sumSize - next.constrains.minSize)
        return Option.wrap({
            update: (event: Dragging.Event): void => {
                const size = clamp(beginSize + event[direction.pointer] - beginPointer, minSize, maxSize)
                curr.constrains.flex = size / sumSize * sumFlex
                next.constrains.flex = sumFlex - curr.constrains.flex
                curr.element.style.flexGrow = curr.constrains.flex.toString()
                next.element.style.flexGrow = next.constrains.flex.toString()
            }
        })
    }
}
