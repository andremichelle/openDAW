import {Option} from "@opendaw/lib-std"
import {InstrumentDeviceSchemaBox} from "@opendaw/lib-box"
import {Soundfont} from "@opendaw/studio-adapters"
import {StudioService} from "@/service/StudioService"
import type {PluginImports} from "@/ui/devices/PluginImports"

// A soundfont of the library into the plugin that takes soundfonts (the Sampler), loaded on demand
export namespace SoundfontImport {
    export const run = async (service: StudioService, soundfont: Soundfont,
                              target: Option<InstrumentDeviceSchemaBox> = Option.None,
                              place?: PluginImports.Placement): Promise<void> => {
        const {PluginImports} = await import("@/ui/devices/PluginImports")
        return PluginImports.importSoundfont(service, soundfont, target, place)
    }
}
