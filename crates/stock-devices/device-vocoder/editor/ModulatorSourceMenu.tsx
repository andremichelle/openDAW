import css from "./ModulatorSourceMenu.sass?inline"
import {Html} from "@opendaw/lib-dom"
import {createElement} from "@opendaw/lib-jsx"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

const className = Html.adoptStyleSheet(css, "ModulatorSourceMenu")

type ModulatorMode = "noise-white" | "noise-pink" | "noise-brown" | "self" | "external"

const parseMode = (raw: string): ModulatorMode => {
    switch (raw) {
        case "noise-white":
        case "noise-pink":
        case "noise-brown":
        case "self":
        case "external":
            return raw
        default:
            return "noise-pink"
    }
}

// the modulator: a noise, the vocoder's own input, or an output it listens to through its sidechain
export const ModulatorSourceMenu = (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, fields, ui, project, edit} = context
    const factory = DefaultFactory.of(context)
    const modulatorSource = fields.string("modulatorSource")
    const sideChain = fields.pointer("sideChain")
    const mode = () => parseMode(modulatorSource.getValue())
    const internal = (label: string, next: ModulatorMode, separatorBefore?: boolean) => ({
        label, separatorBefore, checked: mode() === next,
        action: () => edit(() => {
            modulatorSource.setValue(next)
            sideChain.defer()
        })
    })
    const resolveLabel = (): string => {
        switch (mode()) {
            case "noise-white": return "White"
            case "noise-pink": return "Pink"
            case "noise-brown": return "Brown"
            case "self": return "Self"
            case "external": return project.sidechainLabel(sideChain).unwrapOrElse("External")
        }
    }
    const label: HTMLElement = <span>Pink</span>
    const button = factory.menuButton(label, () => [
        {label: "Noise", header: {icon: "OpenDAW", color: "orange"}},
        internal("White", "noise-white"),
        internal("Pink", "noise-pink"),
        internal("Brown", "noise-brown"),
        internal("Self Modulation", "self", true),
        ...ui.sidechainEntries(sideChain, () => modulatorSource.setValue("external"))
    ])
    button.classList.add(className)
    const update = () => {label.textContent = resolveLabel()}
    lifecycle.ownAll(modulatorSource.catchupAndSubscribe(update), sideChain.catchupAndSubscribe(update))
    return button
}
