import {Editing, Lifecycle} from "@opendaw/lib-std"
import {BoxGraph, PointerField} from "@opendaw/lib-box"
import {NamModelControls as NamModelView} from "@opendaw/plugin-ui"
import {MenuToggle} from "@/ui/components/MenuToggle"
import {PluginEditorMenus} from "@/ui/devices/PluginEditorMenus"
import {NamModelState} from "./NamModelState"

// The studio's Neural Amp Modeler model of a pointer: browse TONE3000 or the hard drive, step through the pack's models
export namespace NamModelControls {
    export const create = (lifecycle: Lifecycle, boxGraph: BoxGraph, editing: Editing, pointer: PointerField): HTMLElement => {
        const state = NamModelState.create(lifecycle, boxGraph, editing, pointer)
        const menu = PluginEditorMenus.rootOf(state.menu, () => undefined)
        const view = NamModelView.create(lifecycle, {
            tone3000: state.tone3000, local: state.local, step: state.step, info: state.info,
            menu: button => MenuToggle.install(button, menu)
        })
        view.logo("images/tone3000.svg")
        state.bind(view)
        return view.element
    }
}
