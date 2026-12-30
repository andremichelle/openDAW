import {panic, TimeSpan} from "@opendaw/lib-std"
import {Promises, Wait} from "@opendaw/lib-runtime"
import type * as MonacoEditor from "monaco-editor"
import {TopLevelReturn} from "./TopLevelReturn"

export type CompiledScript =
    | { readonly status: "compiled", readonly js: string }
    | { readonly status: "failed", readonly errors: ReadonlyArray<string> }

// TypeScript to the JavaScript a script host runs, checked against the scripting API
export namespace ProjectScriptCompiler {
    const RegisterTimeout = TimeSpan.seconds(20)

    export const compile = async (monaco: typeof MonacoEditor, uri: MonacoEditor.Uri): Promise<CompiledScript> => {
        const worker = await typeScriptWorker(monaco)
        const client = await worker(uri)
        const file = uri.toString()
        const diagnostics = [...await client.getSemanticDiagnostics(file), ...await client.getSyntacticDiagnostics(file)]
            .filter(({code}) => code !== TopLevelReturn)
        if (diagnostics.length > 0) {
            return {status: "failed", errors: diagnostics.map(({messageText}) => textOf(messageText))}
        }
        const {outputFiles} = await client.getEmitOutput(file)
        if (outputFiles.length === 0) {return panic("No output files generated.")}
        return {status: "compiled", js: outputFiles[0].text.replace(/^["']use strict["'];?/, "")}
    }

    // monaco loads its TypeScript mode with the first model and refuses until it is there
    const typeScriptWorker = async (monaco: typeof MonacoEditor) => {
        const deadline = performance.now() + RegisterTimeout.millis()
        while (true) {
            const {status, value, error} = await Promises.tryCatch(monaco.languages.typescript.getTypeScriptWorker())
            if (status === "resolved") {return value}
            if (performance.now() > deadline) {return Promise.reject(error)}
            await Wait.timeSpan(TimeSpan.millis(50))
        }
    }

    const textOf = (message: string | { readonly messageText: string }): string =>
        typeof message === "string" ? message : message.messageText
}
