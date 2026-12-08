import {
    AudioData,
    Chord,
    ClassicWaveform,
    dbToGain,
    FFT,
    gainToDb,
    Interpolation,
    midiToHz,
    Mixing,
    PPQN,
    WavFile
} from "@opendaw/lib-dsp"
import {isDefined} from "@opendaw/lib-std"
import {PluginCatalogue} from "@opendaw/studio-adapters"
import {AudioSendRouting, TransientPlayMode, VoicingMode} from "@opendaw/studio-enums"
import {ScriptHostProtocol} from "./ScriptHostProtocol"
import {ScriptExecutionContext} from "./ScriptExecutionProtocol"
import {Api} from "./Api"
import {ApiImpl} from "./impl/ApiImpl"
import {PluginScriptLoader} from "./PluginScriptLoader"

export namespace ScriptGlobals {
    export const create = (api: Api, context: ScriptExecutionContext): Record<string, unknown> => ({
        ...context,
        openDAW: api,
        AudioData, WavFile, midiToHz, PPQN, FFT, Chord, Interpolation, dbToGain, gainToDb,
        ClassicWaveform, VoicingMode, Mixing, TransientPlayMode, AudioSendRouting
    })
}

export class ScriptRunner {
    readonly #api: Api

    constructor(protocol: ScriptHostProtocol) {this.#api = new ApiImpl(protocol)}

    get api(): Api {return this.#api}

    async run(jsCode: string, context: ScriptExecutionContext): Promise<void> {
        await this.evaluate(jsCode, context)
    }

    async evaluate(jsCode: string, context: ScriptExecutionContext): Promise<unknown> {
        if (isDefined(context.catalogue)) {PluginCatalogue.install(JSON.parse(context.catalogue))}
        if (isDefined(context.added)) {PluginCatalogue.installAdded(context.added)}
        await PluginScriptLoader.install(context.plugins ?? [])
        Object.assign(globalThis, ScriptGlobals.create(this.#api, context))
        // Runs as a function body, not a module, so a script may `return` early
        const AsyncFunction = (async () => {}).constructor as new (body: string) => () => Promise<unknown>
        return new AsyncFunction(jsCode.replace(/^\s*export\s*\{\s*\};?/m, ""))()
    }
}
