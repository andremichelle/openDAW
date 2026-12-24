import css from "./SchnipselSlot.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {SchnipselPattern} from "./SchnipselPattern"

const className = Html.adoptStyleSheet(css, "SchnipselSlot")

/** the own sample of a part: dropped, browsed or recorded, a new one is chosen at once */
export const SchnipselSlot = (context: PluginEditorContext, part: number): HTMLElement => {
    const {lifecycle, ui, project, fields, edit} = context
    const factory = DefaultFactory.of(context)
    const file = fields.pointer(SchnipselPattern.nameOf(part, "File"))
    const sample = SchnipselPattern.knobOf(context, part, "Sample")
    const name: HTMLElement = <span className="file"/>
    const browse: HTMLElement = <div className="browse">{factory.icon("AudioFile")}<span>Load</span></div>
    const record: HTMLElement = <div className="record">{factory.icon("Microphone")}<span>Rec</span></div>
    const element: HTMLElement = <div className={className}>{name}{browse}{record}</div>
    ui.sampleTarget(file, {drop: element, browse, menu: name, record})
    let known = true
    let title = ""
    const showName = () => {
        const own = sample.getValue() === 0
        name.textContent = own ? title === "" ? "no own sample yet" : title : `built in: ${sample.getPrintValue().value}`
        name.classList.toggle("own", own && title !== "")
    }
    lifecycle.ownAll(
        project.subscribeAudioFile(file, state => {
            const isNew = !known && state.type !== "none"
            known = state.type !== "none"
            if (state.type === "none") {title = ""}
            if (state.type === "file" || state.type === "loaded") {title = state.name}
            if (state.type === "progress") {title = `${Math.round(state.progress * 100)} %`}
            if (state.type === "error") {title = state.reason}
            showName()
            // the pointer changed inside an edit of its own
            if (isNew) {queueMicrotask(() => edit(() => sample.setValue(0), false))}
        }),
        sample.subscribe(showName),
        ui.tooltip(browse, () => "Load an own sample"),
        ui.tooltip(record, () => "Record a sample")
    )
    known = !project.audioFile(file).isEmpty()
    return element
}
