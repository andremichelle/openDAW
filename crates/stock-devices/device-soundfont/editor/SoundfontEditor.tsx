import type {PluginEditorContext} from "@opendaw/studio-adapters"

// Soundfont's controls area: the studio's soundfont library and the chosen preset
export default ({ui, fields}: PluginEditorContext): HTMLElement =>
    ui.soundfont(fields.pointer("file"), fields.number("presetIndex"))
