import css from "./PanelResizer.sass?inline"
import {Lifecycle} from "@opendaw/lib-std"
import {Dragging, Html} from "@opendaw/lib-dom"
import {createElement} from "@opendaw/lib-jsx"
import {Workspace} from "@/ui/workspace/Workspace.ts"
import {ContentGlue} from "@/ui/workspace/ContentGlue.ts"
import {PanelContents} from "@/ui/workspace/PanelContents.tsx"
import {PanelResizing} from "@/ui/workspace/PanelResizing.ts"

const className = Html.adoptStyleSheet(css, "PanelResizer")

type Construct = {
    lifecycle: Lifecycle
    orientation: Workspace.Orientation
    siblings: ReadonlyArray<ContentGlue>
    panelContents: PanelContents
    target: Element
}

export const PanelResizer = ({lifecycle, orientation, siblings, panelContents, target}: Construct) => {
    const element: HTMLElement = <div className={Html.buildClassList(className, orientation)}/>
    lifecycle.own(Dragging.attach(element, event => PanelResizing.begin(siblings,
        siblings.findIndex(({element}) => element === target) + 1, panelContents, orientation, event)))
    return element
}
