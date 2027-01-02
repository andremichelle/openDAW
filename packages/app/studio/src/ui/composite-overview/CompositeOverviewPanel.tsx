import css from "./CompositeOverviewPanel.sass?inline"
import {Lifecycle} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import {IconSymbol} from "@opendaw/studio-enums"
import {Button} from "@opendaw/plugin-ui"
import {Icon} from "@/ui/components/Icon"
import {StudioService} from "@/service/StudioService"
import {EditorHeader} from "@/ui/code-editor/EditorHeader"
import {CompositeOverviewState} from "./CompositeOverviewState"
import {CompositeOverviewRows} from "./CompositeOverviewRows"

const className = Html.adoptStyleSheet(css, "CompositeOverviewPanel")

type Construct = {
    lifecycle: Lifecycle
    service: StudioService
    state: CompositeOverviewState
}

export const CompositeOverviewPanel = ({lifecycle, service, state}: Construct) => {
    const {composite, cells} = state
    const name: HTMLElement = <span className="name"/>
    const rows: HTMLElement = <div className="rows"/>
    const updateFade = () => {
        const fadeZone = 24
        const below = rows.scrollHeight - rows.clientHeight - rows.scrollTop
        rows.style.setProperty("--fade-top", `${Math.min(1, rows.scrollTop / fadeZone)}`)
        rows.style.setProperty("--fade-bottom", `${Math.max(0, Math.min(1, below / fadeZone))}`)
    }
    const close = () => service.closeCodeEditor()
    const parent = CompositeOverviewState.parentOf(state).match({
        none: () => null,
        some: parentState => (
            <Button lifecycle={lifecycle}
                    onClick={() => service.openCodeEditor(parentState)}
                    appearance={{tooltip: `Up to ${parentState.composite.labelField.getValue()}`, framed: true, cursor: "pointer"}}>
                <Icon symbol={IconSymbol.ArrowUp}/>
            </Button>
        )
    })
    lifecycle.ownAll(
        composite.labelField.catchupAndSubscribe(owner => name.textContent = owner.getValue()),
        CompositeOverviewRows.install({service, composite, cells, container: rows, onUpdate: updateFade}),
        composite.box.subscribeDeletion(close),
        Events.subscribe(rows, "scroll", updateFade, {passive: true}),
        Html.watchResize(rows, updateFade)
    )
    if (!composite.box.isAttached()) {queueMicrotask(close)}
    return (
        <div className={className}>
            <EditorHeader lifecycle={lifecycle} onClose={close} closeTooltip="Close overview">{parent}{name}</EditorHeader>
            {rows}
        </div>
    )
}
