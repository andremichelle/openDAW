import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DronePage} from "../../synth-parts/editor/DronePage"
import {ObertongesangPage} from "./ObertongesangPage"

export default (context: PluginEditorContext): HTMLElement => DronePage.editor(context, ObertongesangPage.create)
