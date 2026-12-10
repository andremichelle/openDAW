import {Errors, Exec, Func, Nullable, Option, Predicate, Provider, RuntimeNotification, RuntimeNotifier} from "@opendaw/lib-std"
import {Communicator, Messenger, Port, Promises} from "@opendaw/lib-runtime"
import {PluginCatalogue} from "@opendaw/studio-adapters"
import {PluginScriptRef, ScriptExecutionContext, ScriptExecutionProtocol} from "./ScriptExecutionProtocol"
import {DialogRequest, DialogValue, ScriptHostProtocol} from "./ScriptHostProtocol"

export class ScriptHost implements ScriptExecutionProtocol {
    readonly #host: ScriptHostProtocol
    readonly #executor: ScriptExecutionProtocol
    readonly #sandbox: Option<ScriptHost.Sandbox>

    #progress: Option<RuntimeNotification.ProgressUpdater> = Option.None
    #executing: boolean = false

    readonly #plugins: Func<string, ReadonlyArray<PluginScriptRef>>

    // `plugins` names the script modules a script runs with, from its text and the project
    constructor(host: ScriptHostProtocol,
                scriptURL: string,
                plugins: Func<string, ReadonlyArray<PluginScriptRef>> = () => [],
                sandbox: Option<ScriptHost.Sandbox> = Option.None) {
        this.#host = host
        this.#plugins = plugins
        this.#sandbox = sandbox
        this.#executor = this.#connect(Messenger.for(new Worker(scriptURL, {type: "module"}), "script worker (main side)"))
    }

    #connect(messenger: Messenger): ScriptExecutionProtocol {
        const host = this.#host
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
        return Communicator.sender<ScriptExecutionProtocol>(messenger.channel("scripting-execution"),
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
        const {status, error} = await Promises.tryCatch(this.#run(script, context,
            (executor, prepared) => executor.executeScript(script, prepared)))
        this.#executing = false
        this.#hideProgress()
        if (status === "rejected" && !Errors.isAbort(error)) {
            console.warn(error)
            RuntimeNotifier.notify({message: "The script caused an error.", icon: "Warning"})
        }
    }

    evaluateScript(script: string, context: ScriptExecutionContext): Promise<Nullable<string>> {
        return this.#run(script, context, (executor, prepared) => executor.evaluateScript(script, prepared))
    }

    // a script with a module the sandbox is for runs in a sandbox of its own, closed with the run
    async #run<R>(script: string, context: ScriptExecutionContext,
                  run: (executor: ScriptExecutionProtocol, context: ScriptExecutionContext) => Promise<R>): Promise<R> {
        const plugins = this.#plugins(script)
        if (!this.#sandbox.mapOr(({needs}) => plugins.some(needs), false)) {return run(this.#executor, this.#contextOf(context, plugins))}
        const coded = await Promise.all(plugins.map(async plugin => ({...plugin, code: await ScriptHost.#codeOf(plugin.url)})))
        const {port, close} = await this.#sandbox.unwrap("sandbox").open()
        return run(this.#connect(Messenger.for(port, "script sandbox (main side)")), this.#contextOf(context, coded)).finally(close)
    }

    static async #codeOf(url: string): Promise<string> {
        const response = await fetch(url)
        return response.ok ? response.text() : Promise.reject(new Error(`${url}: ${response.status}`))
    }

    #contextOf(context: ScriptExecutionContext, plugins: ReadonlyArray<PluginScriptRef>): ScriptExecutionContext {
        return {...context, plugins,
            ...(PluginCatalogue.isInstalled() ? {catalogue: PluginCatalogue.json()} : {}), added: PluginCatalogue.addedJson()}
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

export namespace ScriptHost {
    // a script worker without the host's origin, for the scripts that run with a module `needs` names
    export type Sandbox = { readonly needs: Predicate<PluginScriptRef>, readonly open: Provider<Promise<Opened>> }
    // the sandbox's port and what closes it with everything the script started there
    export type Opened = { readonly port: Port, readonly close: Exec }
}
