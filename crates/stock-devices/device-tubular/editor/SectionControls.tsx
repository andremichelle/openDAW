import {int, isAbsent, MutableObservableValue, ObservableValue, Observer, Subscription} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

type Parameter = PluginEditorContext.Parameter<number>

// Vaporisateur's label controls in the section grid (display column, six control columns, the title column)
export namespace SectionControls {
    // a caption over a framed, draggable value
    export const label = (context: PluginEditorContext, parameter: Parameter, name?: string, span: int = 1) => (
        <div className={`control span-${span}`}>
            <h3>{name ?? parameter.name}</h3>
            {DefaultFactory.of(context).parameterLabel(parameter)}
        </div>
    )

    export const radio = (context: PluginEditorContext, title: string, parameter: Parameter, labels: ReadonlyArray<string>) => (
        <div className="control span-1">
            <h3>{title}</h3>
            {DefaultFactory.of(context).radioGroup(parameter, labels.map((label, value) => ({value, label})), {framed: false, className: "size-9"})}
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
        DefaultFactory.of(context).checkbox(switchModel(context, parameter), {icon: "Shutdown"}, {framed: false, tooltip, className: "size-10"})

    export const switchControl = (context: PluginEditorContext, title: string, parameter: Parameter, tooltip: string) => (
        <div className="control">
            <h3>{title}</h3>
            {switchBox(context, parameter, tooltip)}
        </div>
    )

    // Gate/Delay's tinted band behind a group of controls and, when it reaches the trailing column, Delay's rotated title
    export const band = (color: string, rows: [int, int], columns: [int, int], title?: string) => [
        <div className={`label grid-rows-${rows[0]}-${rows[1]} grid-columns-${columns[0]}-${isAbsent(title) ? columns[1] : 9} color-${color}`}/>,
        isAbsent(title) ? null
            : <h3 className={`rotated grid-rows-${rows[0]}-${rows[1]} grid-columns-8-9 color-${color}`}>{title}</h3>
    ]

    // an operator in the ALGO overview: name, level and switch stacked in one control
    export const stack = (context: PluginEditorContext, title: string, parameter: Parameter, enabled: Parameter, tooltip: string) => (
        <div className="control">
            <h3>{title}</h3>
            {DefaultFactory.of(context).parameterLabel(parameter)}
            {switchBox(context, enabled, tooltip)}
        </div>
    )

    // icons only, spread over the control's width
    export const iconRadio = (context: PluginEditorContext, parameter: Parameter,
                              choices: ReadonlyArray<PluginEditorContext.Choice>, span: int) => (
        <div className={`control spread span-${span}`}>
            {DefaultFactory.of(context).radioGroup(parameter, choices, {framed: false, className: "spread size-11"})}
        </div>
    )

    export const display = (rows: [int, int], columns: [int, int], content: HTMLElement) => (
        <div className={`display grid-rows-${rows[0]}-${rows[1]} grid-columns-${columns[0]}-${columns[1]}`}>{content}</div>
    )
}
