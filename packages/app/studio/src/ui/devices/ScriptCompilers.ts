import {InstrumentFactories, ScriptCompiler} from "@opendaw/studio-adapters"
import {EffectFactories} from "@opendaw/studio-core"

export namespace ScriptCompilers {
    export const Apparat: ScriptCompiler.Config = {
        headerTag: "apparat", registryName: "apparatProcessors", functionName: "apparat",
        get defaultName(): string {return InstrumentFactories.Apparat.defaultName}
    }
    export const Werkstatt: ScriptCompiler.Config = {
        headerTag: "werkstatt", registryName: "werkstattProcessors", functionName: "werkstatt",
        get defaultName(): string {return EffectFactories.Werkstatt.defaultName}
    }
    export const Spielwerk: ScriptCompiler.Config = {
        headerTag: "spielwerk", registryName: "spielwerkProcessors", functionName: "spielwerk",
        get defaultName(): string {return EffectFactories.Spielwerk.defaultName}
    }
}
