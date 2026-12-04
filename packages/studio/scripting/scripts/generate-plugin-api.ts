import {writeFileSync} from "node:fs"
import {
    PLUGIN_API_FILE,
    PLUGIN_IMPLS_FILE,
    PLUGIN_INSTRUMENT_IMPLS_FILE,
    PLUGIN_MIDI_IMPLS_FILE,
    renderPluginApi,
    renderPluginImpls
} from "./plugin-api"

writeFileSync(PLUGIN_API_FILE, renderPluginApi())
console.log(`wrote ${PLUGIN_API_FILE}`)
writeFileSync(PLUGIN_IMPLS_FILE, renderPluginImpls(undefined, "audio-effect"))
console.log(`wrote ${PLUGIN_IMPLS_FILE}`)
writeFileSync(PLUGIN_MIDI_IMPLS_FILE, renderPluginImpls(undefined, "midi-effect"))
console.log(`wrote ${PLUGIN_MIDI_IMPLS_FILE}`)
writeFileSync(PLUGIN_INSTRUMENT_IMPLS_FILE, renderPluginImpls(undefined, "instrument"))
console.log(`wrote ${PLUGIN_INSTRUMENT_IMPLS_FILE}`)
