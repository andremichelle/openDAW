import css from "./PitchEditor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

const className = Html.adoptStyleSheet(css, "PitchEditor")

// Pitch's controls area: octaves, semitones and cents as rows of names and values
export default ({parameters, ui}: PluginEditorContext): HTMLElement => {
    const row = (name: string): Array<HTMLElement> => {
        const parameter = parameters.number(name)
        return [<div className="name">{parameter.name}</div>, ui.parameterLabel(parameter, {align: "end", flyout: true})]
    }
    return (
        <div className={className}>
            <div className="parameter-stack pitch">
                <div className="label">Pitch</div>
                {row("octaves")}
                {row("semiTones")}
                {row("cents")}
            </div>
        </div>
    )
}
