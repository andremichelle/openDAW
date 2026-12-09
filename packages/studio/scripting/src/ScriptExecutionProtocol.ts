import {Nullable} from "@opendaw/lib-std"

// a plugin's script module the script runs with: its device box type and where its script.js is, or its code
export type PluginScriptRef = { readonly boxType: string, readonly url: string, readonly code?: string }

export type ScriptExecutionContext = {
    sampleRate: number, baseFrequency: number
    // the script modules of the plugins the script names and of those in the project (plans/opendaw-plugins.md, decision 15)
    plugins?: ReadonlyArray<PluginScriptRef>
    catalogue?: string // the served plugin catalogue as JSON
    added?: string // the plugins installed from an .odplug as JSON
}

export interface ScriptExecutionProtocol {
    executeScript(script: string, context: ScriptExecutionContext): Promise<void>
    evaluateScript(script: string, context: ScriptExecutionContext): Promise<Nullable<string>>
}