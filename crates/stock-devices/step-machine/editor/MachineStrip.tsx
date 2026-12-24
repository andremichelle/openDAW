import css from "./MachineStrip.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Exec, ObservableValue, Provider} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {HelpDialog} from "./HelpDialog"

const className = Html.adoptStyleSheet(css, "MachineStrip")

type Construct = {
    name: string
    groups: ReadonlyArray<readonly [name: string, knobs: ReadonlyArray<string>]>
    display: ObservableValue<string>
    menu: { readonly label: string, readonly entries: Provider<ReadonlyArray<PluginEditorContext.MenuEntry>> }
    help: HelpDialog.Entries
    open: Exec
    buttons: ReadonlyArray<HTMLElement>
    keys: HTMLElement
}

/** a machine as a device: every knob in one row over the buttons and keys */
export const MachineStrip = (context: PluginEditorContext, {name, groups, display, menu, help, open, buttons, keys}: Construct): HTMLElement => {
    const {parameters, ui, lifecycle} = context
    const factory = DefaultFactory.of(context)
    const screen: HTMLElement = <div className="display"/>
    lifecycle.own(display.catchupAndSubscribe(owner => {screen.textContent = owner.getValue()}))
    ui.deviceMenu(() => [{label: menu.label, separatorBefore: true, children: menu.entries}], {last: true})
    return (
        <div className={className} data-multi-touch>
            <div className="knobs">
                {groups.map(([title, knobs]) => (
                    <div className="group">
                        <span>{title}</span>
                        <div>{knobs.map(path => factory.knob(parameters.number(path)))}</div>
                    </div>
                ))}
            </div>
            <div className="controls">
                <div className="side">
                    {screen}
                    <div className="actions">
                        {factory.menuButton(<span>{menu.label}</span>, menu.entries, {color: "blue", tinyTriangle: true})}
                        {HelpDialog.button(context, name, help)}
                        {factory.button("Open Machine", open, {framed: true, color: "orange"})}
                    </div>
                </div>
                <div className="buttons">{buttons}</div>
            </div>
            <div className="keys">{keys}</div>
        </div>
    )
}
