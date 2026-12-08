import type {PluginEditorContext} from "@opendaw/studio-adapters"

export default ({ui, fields}: PluginEditorContext): HTMLElement =>
    ui.soundfont(fields.pointer("file"), fields.number("presetIndex"))
