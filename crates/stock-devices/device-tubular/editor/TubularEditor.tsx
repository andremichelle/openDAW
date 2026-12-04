import css from "./TubularEditor.sass?inline"
import {DefaultObservableValue, EmptyExec, EmptyProcedure, int, Option, Terminable, tryCatch} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {Dx7Sysex} from "./Dx7Sysex"
import {TubularAlgorithmDisplay} from "./TubularAlgorithmDisplay"
import {TubularAudition} from "./TubularAudition"
import {TubularCartridges} from "./TubularCartridges"
import {TubularPreset} from "./TubularPreset"
import {TubularSections} from "./TubularSections"

const className = Html.adoptStyleSheet(css, "TubularEditor")

export const TubularAuditionView = TubularAudition.view

// a 2 × 5 grid of round tab buttons (Out, Algo, LFO, Pitch, OP 1-6) on the left, the selected section on the right
type Tab = { label: string, group: string, icon?: string }
const Tabs: ReadonlyArray<Tab> = [
    {label: "Output", group: "out", icon: "Volume"},
    {label: "Algorithm", group: "algo", icon: "Algorithm"},
    {label: "LFO", group: "lfo", icon: "Sine"},
    {label: "Pitch Envelope", group: "pitch", icon: "Adsr"},
    ...Array.from({length: 6}, (_, index): Tab => ({label: `Operator ${index + 1}`, group: "op"}))
]
const AlgorithmTab = 1
const FirstOperatorTab = 4
// shared by every Tubular editor: a preset load replaces the device box (and its editor), the tab must survive that
const selectedTab = new DefaultObservableValue<int>(0)

// Tubular's controls area: the section tabs with the algorithm miniature, the selected section
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, fields, ui} = context
    const factory = DefaultFactory.of(context)
    const cartridges = TubularCartridges.load()
    cartridges.catch((error: unknown) => console.warn(error))
    const sections: Record<string, (scope: PluginEditorContext, index: int) => HTMLElement> = {
        op: (scope, index) => TubularSections.operator(scope, index - FirstOperatorTab),
        algo: scope => TubularSections.algorithm(scope),
        lfo: scope => TubularSections.lfo(scope),
        pitch: scope => TubularSections.pitch(scope),
        out: scope => TubularSections.out(scope)
    }
    const loadFile = (): void => {
        context.services.openFiles({types: [{description: "DX7 SysEx", accept: {"application/octet-stream": [".syx"]}}]})
            .then(async ([file]) => {
                const bytes = new Uint8Array(await file.arrayBuffer())
                const decoded = tryCatch(() => Dx7Sysex.decode(bytes))
                if (decoded.status === "failure") {
                    console.warn("Not a DX7 dump:", file.name, decoded.error)
                    return
                }
                context.edit(() => TubularPreset.apply(fields, decoded.value[0].data))
            }, EmptyExec)
    }
    const tabs: ReadonlyArray<HTMLElement> = Tabs.map(({label, group, icon}, index) => {
        const element: HTMLElement = (
            <div className={`tab ${group}`}>{icon === undefined ? <span>{String(index - FirstOperatorTab + 1)}</span> : factory.icon(icon)}</div>
        )
        lifecycle.ownAll(
            Events.subscribe(element, "click", () => selectedTab.setValue(index)),
            ui.tooltip(element, () => label))
        return element
    })
    const section: HTMLElement = <section/>
    const shown: { scope: Option<Terminable> } = {scope: Option.None}
    lifecycle.own(selectedTab.catchupAndSubscribe(owner => {
        const selected = owner.getValue()
        tabs.forEach((element, index) => element.classList.toggle("selected", index === selected))
        section.className = Tabs[selected].group
        shown.scope.ifSome(scope => scope.terminate())
        const scope = context.scope()
        shown.scope = Option.wrap(scope)
        replaceChildren(section, sections[Tabs[selected].group](scope.context, selected))
    }))
    ui.deviceMenu(() => [
        ...(context.development ? [{
            label: "Audition cartridges…", separatorBefore: true, selectable: TubularCartridges.loaded().nonEmpty(),
            action: () => ui.dialog({headline: "Audition Cartridges", icon: "System", growWidth: true}, TubularAudition.view, null, EmptyProcedure)
        }] : []),
        {label: "Load DX7 .syx…", separatorBefore: true, action: loadFile}
    ], {last: true})
    const algorithmTab: HTMLElement = (
        <div className="algorithm">
            <TubularAlgorithmDisplay context={context} algorithm={parameters.number("algorithm")} box={6} padding={0} labels={false}/>
        </div>
    )
    lifecycle.own(Events.subscribe(algorithmTab, "click", () => selectedTab.setValue(AlgorithmTab)))
    return (
        <div className={className}>
            <nav>
                {tabs}
                {algorithmTab}
            </nav>
            {section}
        </div>
    )
}
