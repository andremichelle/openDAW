import css from "./GrooveEditor.sass?inline"
import containerCss from "./PluginGrooveEditor.sass?inline"
import {
    clamp, Exec, Func, int, isDefined, Lifecycle, MutableObservableValue, Option, Optional, Procedure, Provider, Subscription, Terminator
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Dragging, Events, Html} from "@opendaw/lib-dom"
import {PPQN} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {Colors, IconSymbol} from "@opendaw/studio-enums"
import {Icon} from "@opendaw/studio-icons"
import {installScrollbars} from "@opendaw/studio-scrollbars"
import {Edits} from "./Edits"
import {Button} from "./Button"
import {MenuButton} from "./MenuButton"
import {NumberInput} from "./NumberInput"
import {ParameterLabel} from "./ParameterLabel"
import {RelativeUnitValueDragging} from "./RelativeUnitValueDragging"
import {GrooveDisplay} from "./GrooveDisplay"

const className = Html.adoptStyleSheet(css, "GrooveEditor")
const containerClass = Html.adoptStyleSheet(containerCss, "PluginGrooveEditor")
const OffsetLimit = PPQN.fromSignature(1, 8)

// The editor of a groove: the menu choosing it (with a pointer), its type and duration, its parameters, its curve and
// a stack's members
export namespace GrooveEditor {
    export type Stack = {
        readonly names: Provider<ReadonlyArray<string>>
        readonly subscribe: Func<Exec, Subscription>
        readonly remove: Procedure<int>
        readonly reveal: Procedure<int>
        readonly move: Procedure<{ readonly index: int, readonly target: int }>
        // opens the menu adding a groove on a press of the button
        readonly add: Procedure<HTMLButtonElement>
    }

    export type Settings = {
        readonly type: HTMLElement
        readonly duration: Optional<HTMLElement>
        readonly parameters: ReadonlyArray<{ readonly slot: string, readonly parameter: PluginEditorContext.Parameter<number> }>
        readonly seed: Optional<{ readonly model: MutableObservableValue<number>, readonly max: int }>
        readonly offset: Optional<MutableObservableValue<number>>
        readonly curve: GrooveDisplay.Curve
        readonly stack: Optional<Stack>
    }

    export type View = {
        readonly element: HTMLElement
        // how many pointers share the groove, shown next to the chooser
        readonly shared: Procedure<int>
    }

    // the element a plugin's groove editor is drawn into again when its groove changes
    export const container = (): HTMLElement => <div className={containerClass}/>

    export const create = (lifecycle: Lifecycle, edits: Edits, chooser: Optional<HTMLElement>, settings: Optional<Settings>): View => {
        const field = (label: string, control: HTMLElement, extra?: HTMLElement): HTMLElement => (
            <div className="field"><h3>{label}{extra ?? ""}</h3>{control}</div>
        )
        const left: HTMLElement = <div className="left"/>
        const right: HTMLElement = <div className="right"/>
        const shared: HTMLElement = <span className="shared"/>
        const view: View = {
            element: <div className={className}>{left}{right}</div>,
            shared: count => shared.textContent = count > 1 ? `shared ×${count}` : ""
        }
        if (isDefined(chooser)) {left.append(field("Groove", chooser, shared))}
        if (!isDefined(settings)) {return view}
        const settingsElement: HTMLElement = <div className="settings"/>
        right.append(settingsElement)
        settingsElement.append(field("Type", settings.type))
        settingsElement.append(isDefined(settings.duration) ? field("Duration", settings.duration) : <div className="field"/>)
        const parameters: HTMLElement = <div className="parameters"/>
        settings.parameters.forEach(({slot, parameter}) => parameters.append(
            <div className={`slot ${slot}`}>
                <div className="control">
                    <h3>{parameter.name}</h3>
                    <RelativeUnitValueDragging lifecycle={lifecycle} editing={edits} parameter={parameter} supressValueFlyout={true}>
                        <ParameterLabel lifecycle={lifecycle} parameter={parameter} classList={["center"]} framed={true}/>
                    </RelativeUnitValueDragging>
                </div>
            </div>))
        if (isDefined(settings.seed)) {
            const {model, max} = settings.seed
            parameters.append(
                <div className="slot seed">
                    <div className="control">
                        <h3>Seed</h3>
                        <NumberInput lifecycle={lifecycle} maxChars={6} guard={{guard: value => clamp(value, 0, max)}} model={model}/>
                    </div>
                </div>)
        }
        if (isDefined(settings.offset)) {
            parameters.append(
                <div className="slot offset">
                    <div className="control">
                        <h3>Offset</h3>
                        <NumberInput lifecycle={lifecycle} maxChars={4}
                                     guard={{guard: value => clamp(Math.round(value), -OffsetLimit, OffsetLimit)}}
                                     model={settings.offset}/>
                        <span className="hint">{`1/16 = ${PPQN.fromSignature(1, 16)}`}</span>
                    </div>
                </div>)
        }
        if (isDefined(settings.stack)) {
            parameters.classList.add("stack")
            parameters.append(members(lifecycle, settings.stack))
        }
        left.append(GrooveDisplay.create(lifecycle, settings.curve))
        right.append(parameters)
        return view
    }

    const members = (lifecycle: Lifecycle, {names, subscribe, remove, reveal, move, add}: Stack): HTMLElement => {
        const rows: HTMLElement = <div className="rows" onConnect={element => lifecycle.own(installScrollbars(element))}/>
        const owner = lifecycle.own(new Terminator())
        const render = () => {
            owner.terminate()
            Html.empty(rows)
            const list = names()
            if (list.length === 0) {rows.append(<div className="placeholder">No grooves</div>)}
            const elements: Array<HTMLElement> = []
            list.forEach((name, index) => {
                const element: HTMLElement = (
                    <div className="member">
                        <span className="name">{name}</span>
                        <Button lifecycle={owner} onClick={() => remove(index)}
                                appearance={{color: Colors.gray, tooltip: "Remove from stack"}}>
                            <Icon symbol={IconSymbol.Close}/>
                        </Button>
                    </div>
                )
                elements.push(element)
                rows.append(element)
                owner.own(Events.subscribe(element, "dblclick", () => reveal(index)))
                owner.own(Dragging.attach(element, (event: PointerEvent) => {
                    if (event.target instanceof Element && isDefined(event.target.closest("button, input, label"))) {
                        return Option.None
                    }
                    const state = {target: index}
                    const mark = () => elements.forEach((other, position) => {
                        const shown = position === index ? state.target
                            : position < index && position >= state.target ? position + 1
                                : position > index && position <= state.target ? position - 1 : position
                        other.style.order = String(shown)
                    })
                    mark()
                    return Option.wrap({
                        update: (event: Dragging.Event) => {
                            const top = rows.getBoundingClientRect().top
                            const height = element.getBoundingClientRect().height + 1
                            state.target = clamp(Math.floor((event.clientY - top) / height), 0, elements.length - 1)
                            mark()
                        },
                        cancel: () => {
                            state.target = index
                            mark()
                        },
                        approve: () => {
                            if (state.target !== index) {move({index, target: state.target})}
                            state.target = index
                            mark()
                        }
                    })
                }))
            })
        }
        lifecycle.own(subscribe(render))
        render()
        return (
            <div className="slot members">
                <div className="head">
                    <MenuButton menu={add} appearance={{color: Colors.gray, tooltip: "Add a groove"}}>
                        <Icon symbol={IconSymbol.Add}/>
                    </MenuButton>
                </div>
                {rows}
            </div>
        )
    }
}
