import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DronePage} from "../../synth-parts/editor/DronePage"
import {HandpanPage} from "./HandpanPage"

export default (context: PluginEditorContext): HTMLElement => DronePage.editor(context, HandpanPage.create)
