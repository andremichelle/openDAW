import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DronePage} from "../../synth-parts/editor/DronePage"
import {DidgeridooPage} from "./DidgeridooPage"

export default (context: PluginEditorContext): HTMLElement => DronePage.editor(context, DidgeridooPage.create)
