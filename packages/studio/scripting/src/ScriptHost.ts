import {Errors, Func, Nullable, Option, RuntimeNotification, RuntimeNotifier} from "@opendaw/lib-std"
import {Communicator, Messenger, Promises} from "@opendaw/lib-runtime"
import {PluginCatalogue} from "@opendaw/studio-adapters"
import {PluginScriptRef, ScriptExecutionContext, ScriptExecutionProtocol} from "./ScriptExecutionProtocol"
import {DialogRequest, DialogValue, ScriptHostProtocol} from "./ScriptHostProtocol"

export class ScriptHost implements ScriptExecutionProtocol {
    readonly #executor: ScriptExecutionProtocol

    #progress: Option<RuntimeNotification.ProgressUpdater> = Option.None
    #executing: boolean = false

    readonly #plugins: Func<string, ReadonlyArray<PluginScriptRef>>

    // `plugins` names the script modules a script runs with, from its text and the project
    constructor(host: ScriptHostProtocol, scriptURL: string,
                plugins: Func<string, ReadonlyArray<PluginScriptRef>> = () => []) {
        this.#plugins = plugins
        const messenger = Messenger.for(new Worker(scriptURL, {type: "module"}))
        Communicator.executor<ScriptHostProtocol>(messenger.channel("scripting-host"), {
            openProject: (buffer, name) => host.openProject(buffer, name),
            applyUpdates: (updates, checksum) => host.applyUpdates(updates, checksum),
            hasProject: () => host.hasProject(),
            fetchProject: () => host.fetchProject(),
            showInfo: (headline, message) => host.showInfo(headline, message),
            showDialog: (request) => this.#showDialog(host, request),
            addSample: (data, name) => host.addSample(data, name),
            listSamples: () => host.listSamples(),
            renderMixdown: (buffer, options) => host.renderMixdown(buffer, options),
            saveFile: (buffer, fileName, mimeType) => host.saveFile(buffer, fileName, mimeType)
        })
        this.#executor = Communicator.sender<ScriptExecutionProtocol>(messenger.channel("scripting-execution"),
            dispatcher => new class implements ScriptExecutionProtocol {
                executeScript(script: string, context: ScriptExecutionContext): Promise<void> {
                    return dispatcher.dispatchAndReturn(this.executeScript, script, context)
                }
                evaluateScript(script: string, context: ScriptExecutionContext): Promise<Nullable<string>> {
                    return dispatcher.dispatchAndReturn(this.evaluateScript, script, context)
                }
            })
    }

    async executeScript(script: string, context: ScriptExecutionContext): Promise<void> {
        this.#executing = true
        this.#showProgress()
        const {status, error} = await Promises.tryCatch(this.#executor.executeScript(script, this.#contextOf(script, context)))
        this.#executing = false
        this.#hideProgress()
        if (status === "rejected" && !Errors.isAbort(error)) {
            console.warn(error)
            RuntimeNotifier.notify({message: "The script caused an error.", icon: "Warning"})
        }
    }

    evaluateScript(script: string, context: ScriptExecutionContext): Promise<Nullable<string>> {
        return this.#executor.evaluateScript(script, this.#contextOf(script, context))
    }

    #contextOf(script: string, context: ScriptExecutionContext): ScriptExecutionContext {
        return {...context, plugins: this.#plugins(script),
            ...(PluginCatalogue.isInstalled() ? {catalogue: PluginCatalogue.json()} : {})}
    }

    async #showDialog(host: ScriptHostProtocol, request: DialogRequest): Promise<Nullable<ReadonlyArray<DialogValue>>> {
        this.#hideProgress()
        const {status, value, error} = await Promises.tryCatch(host.showDialog(request))
        if (this.#executing) {this.#showProgress()}
        return status === "rejected" ? Promise.reject(error) : value
    }

    #showProgress(): void {
        this.#hideProgress()
        this.#progress = Option.wrap(RuntimeNotifier.progress({headline: "Executing Script..."}))
    }

    #hideProgress(): void {
        this.#progress.ifSome(progress => progress.terminate())
        this.#progress = Option.None
    }
}
