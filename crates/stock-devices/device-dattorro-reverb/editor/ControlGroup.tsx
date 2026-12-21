import css from "./ControlGroup.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {createElement, Frag} from "@opendaw/lib-jsx"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import type {Colors} from "@opendaw/studio-enums"
import {DefaultFactory} from "@opendaw/plugin-ui"

const className = Html.adoptStyleSheet(css, "ControlGroup")

// a coloured group of parameters, each a name and its framed value
export const ControlGroup = (context: PluginEditorContext, name: string, color: keyof typeof Colors,
                             parameters: ReadonlyArray<PluginEditorContext.Parameter<number>>): HTMLElement => {
    const {theme} = context
    const factory = DefaultFactory.of(context)
    const group: HTMLElement = (
        <div className={Html.buildClassList(className, name.toLowerCase().replace(" ", "-"))}>
            <h1>{name}</h1>
            <div className="controls">
                {parameters.map(parameter => (
                    <Frag>
                        <span className="parameter-name">{parameter.name}</span>
                        {factory.parameterLabel(parameter, {align: "end"})}
                    </Frag>
                ))}
            </div>
        </div>
    )
    group.style.setProperty("--background-color", theme.color(color))
    return group
}
