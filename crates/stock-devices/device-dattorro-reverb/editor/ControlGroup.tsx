import css from "./ControlGroup.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {createElement, Frag} from "@opendaw/lib-jsx"
import type {AutomatableParameterFieldAdapter, PluginEditorContext} from "@opendaw/studio-adapters"
import type {Colors} from "@opendaw/studio-enums"

const className = Html.adoptStyleSheet(css, "ControlGroup")

// a coloured group of parameters, each a name and its framed value
export const ControlGroup = ({ui, theme}: PluginEditorContext, name: string, color: keyof typeof Colors,
                             parameters: ReadonlyArray<AutomatableParameterFieldAdapter<number>>): HTMLElement => {
    const group: HTMLElement = (
        <div className={Html.buildClassList(className, name.toLowerCase().replace(" ", "-"))}>
            <h1>{name}</h1>
            <div className="controls">
                {parameters.map(parameter => (
                    <Frag>
                        <span className="parameter-name">{parameter.name}</span>
                        {ui.parameterLabel(parameter, {align: "end"})}
                    </Frag>
                ))}
            </div>
        </div>
    )
    group.style.setProperty("--background-color", theme.color(color))
    return group
}
