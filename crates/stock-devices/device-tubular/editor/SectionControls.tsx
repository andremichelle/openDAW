import {int, MutableObservableValue, ObservableValue, Observer, Subscription} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import type {AutomatableParameterFieldAdapter, PluginEditorContext} from "@opendaw/studio-adapters"

type Parameter = AutomatableParameterFieldAdapter<number>

// Vaporisateur's label controls in the section grid (display column, six control columns, the title column)
export namespace SectionControls {
    // a caption over a framed, draggable value
    export const label = ({ui}: PluginEditorContext, parameter: Parameter, name?: string, span: int = 1) => (
        <div className={`control span-${span}`}>
            <h3>{name ?? parameter.name}</h3>
            {ui.parameterLabel(parameter)}
        </div>
    )

    export const radio = ({ui}: PluginEditorContext, title: string, parameter: Parameter, labels: ReadonlyArray<string>) => (
        <div className="control span-1">
            <h3>{title}</h3>
            {ui.radioGroup(parameter, labels.map((label, value) => ({value, label})), {framed: false, className: "size-9"})}
        </div>
    )

    // a 0/1 choice parameter (the DX7 switches) as a switch, one undo step a click
    const switchModel = (context: PluginEditorContext, parameter: Parameter): MutableObservableValue<boolean> => {
        const model: MutableObservableValue<boolean> = {
            getValue: () => parameter.getValue() > 0,
            setValue: (value: boolean) => context.edit(() => parameter.setValue(value ? 1 : 0)),
            subscribe: (observer: Observer<ObservableValue<boolean>>): Subscription => parameter.subscribe(() => observer(model)),
            catchupAndSubscribe: (observer: Observer<ObservableValue<boolean>>): Subscription => {
                observer(model)
                return model.subscribe(observer)
            }
        }
        return model
    }

    const switchBox = (context: PluginEditorContext, parameter: Parameter, tooltip: string) =>
        context.ui.checkbox(switchModel(context, parameter), {icon: "Shutdown"}, {framed: false, tooltip, className: "size-10"})

    export const switchControl = (context: PluginEditorContext, title: string, parameter: Parameter, tooltip: string) => (
        <div className="control">
            <h3>{title}</h3>
            {switchBox(context, parameter, tooltip)}
        </div>
    )

    // Gate/Delay's tinted band behind a group of controls and, when it reaches the trailing column, Delay's rotated title
    export const band = (color: string, rows: [int, int], columns: [int, int], title?: string) => [
        <div className={`label grid-rows-${rows[0]}-${rows[1]} grid-columns-${columns[0]}-${title === undefined ? columns[1] : 9} color-${color}`}/>,
        title === undefined ? null
            : <h3 className={`rotated grid-rows-${rows[0]}-${rows[1]} grid-columns-8-9 color-${color}`}>{title}</h3>
    ]

    // an operator in the ALGO overview: name, level and switch stacked in one control
    export const stack = (context: PluginEditorContext, title: string, parameter: Parameter, enabled: Parameter, tooltip: string) => (
        <div className="control">
            <h3>{title}</h3>
            {context.ui.parameterLabel(parameter)}
            {switchBox(context, enabled, tooltip)}
        </div>
    )

    // icons only, spread over the control's width
    export const iconRadio = ({ui}: PluginEditorContext, parameter: Parameter,
                              choices: ReadonlyArray<PluginEditorContext.Choice>, span: int) => (
        <div className={`control spread span-${span}`}>
            {ui.radioGroup(parameter, choices, {framed: false, className: "spread size-11"})}
        </div>
    )

    export const display = (rows: [int, int], columns: [int, int], content: HTMLElement) => (
        <div className={`display grid-rows-${rows[0]}-${rows[1]} grid-columns-${columns[0]}-${columns[1]}`}>{content}</div>
    )
}
