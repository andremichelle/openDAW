import type {PluginImport} from "@opendaw/studio-adapters"
import {SamplerImporter} from "../editor/SamplerImporter"

// Sampler's import module: a soundfont the studio hands over becomes zones, its preset chosen and its samples stored once
const SamplerImports: PluginImport = {
    soundfont: (services, bank, name, existing) => SamplerImporter.prepareBank(services, bank, name, existing)
}

export default SamplerImports
