import {
    DefaultObservableValue,
    Errors,
    isDefined,
    isInstanceOf,
    MutableObservableOption,
    Nullable,
    ObservableOption,
    ObservableValue,
    Option,
    Optional,
    RuntimeNotifier,
    Terminable,
    tryCatch,
    UUID
} from "@opendaw/lib-std"
import {Browser} from "@opendaw/lib-dom"
import {Promises} from "@opendaw/lib-runtime"
import {Vertex} from "@opendaw/lib-box"
import {ppqn} from "@opendaw/lib-dsp"
import {IconSymbol} from "@opendaw/studio-enums"
import {ScriptHost} from "@opendaw/studio-scripting"
import {StudioService} from "@/service/StudioService"
import {StudioScriptHost} from "@/script/StudioScriptHost"
import {AgentTask} from "@/script/AgentTask"
import {AgentTaskDialog} from "@/script/AgentTaskDialog"
import {AgentTexts} from "@/script/AgentTexts"
import {ProjectHistory} from "@/history/ProjectHistory"
import {CommunityConnection} from "@/community/CommunityConnection"

export type AgentConnectionState = "off" | "waiting" | "connected"

export type AgentRelayMode = "server" | "local"

export type AgentToken = { readonly token: string, readonly expires: number }

type AgentToolCall = { readonly id: number, readonly kind: "tool", readonly name: string, readonly arguments: unknown }

type AgentToolResult = { readonly text: string, readonly isError: boolean }

type AgentRunResult = { readonly result: Nullable<string>, readonly error: Nullable<string> }

type AgentObject = { readonly type: string, readonly uuid: string }

type AgentContext = {
    readonly project: Nullable<string>
    readonly editingDevice: Nullable<AgentObject>
    readonly editingRegion: Nullable<AgentObject>
    readonly selection: ReadonlyArray<AgentObject>
    readonly playhead: ppqn
    readonly loop: { readonly enabled: boolean, readonly from: ppqn, readonly to: ppqn }
}

const isToolCall = (value: unknown): value is AgentToolCall =>
    typeof value === "object" && value !== null && typeof Reflect.get(value, "id") === "number"
    && Reflect.get(value, "kind") === "tool" && typeof Reflect.get(value, "name") === "string"

const argumentOf = (args: unknown, name: string): unknown =>
    typeof args === "object" && args !== null ? Reflect.get(args, name) : undefined

const isTokenMessage = (value: unknown): value is { readonly type: "token", readonly token?: string, readonly expires: number } =>
    typeof value === "object" && value !== null && Reflect.get(value, "type") === "token"
    && typeof Reflect.get(value, "expires") === "number"

const isAgentToken = (value: unknown): value is AgentToken =>
    typeof value === "object" && value !== null
    && typeof Reflect.get(value, "token") === "string" && typeof Reflect.get(value, "expires") === "number"

const readStorage = (key: string): Nullable<string> => {
    const result = tryCatch(() => localStorage.getItem(key))
    return result.status === "success" ? result.value : null
}

const writeStorage = (key: string, value: string): void => {tryCatch(() => localStorage.setItem(key, value))}

const ok = (text: string): AgentToolResult => ({text, isError: false})
const failure = (text: string): AgentToolResult => ({text, isError: true})

const notify = (message: string): void => RuntimeNotifier.notify({message, icon: IconSymbol.toName(IconSymbol.Robot)})

const describe = (vertex: Vertex): AgentObject =>
    ({type: vertex.box.name, uuid: UUID.toString(vertex.box.address.uuid)})

export class AgentConnection {
    static readonly LocalUrl = "ws://127.0.0.1:8790"
    static readonly ServerUrl = Browser.isLocalHost() ? "ws://127.0.0.1:8791/agent/studio" : "wss://live.opendaw.studio/agent/studio"
    static readonly ServerMcpUrl = Browser.isLocalHost() ? "http://127.0.0.1:8791/agent/mcp" : "https://live.opendaw.studio/agent/mcp"
    static readonly TokenKey = "agent-relay-token"
    static readonly ModeKey = "agent-relay-mode"
    static readonly RetryMillis = 2000
    static readonly ConnectMillis = 5000
    static readonly ServerUnreachable = Browser.isLocalHost()
        ? "The openDAW server is not running on this computer. Start it or choose Local Relay."
        : "The openDAW server is not reachable."
    static readonly LocalUnreachable = "No Claude session found on this computer. Start one, then connect again."
    static readonly IdleMillis = 120_000
    static readonly ReadingTitle = "The agent is reading the project."
    static readonly ChangingTitle = "The agent is changing the project."
    static readonly CancelledMessage = "The user cancelled. Stop and report what you did so far."

    readonly #service: StudioService
    readonly #state: DefaultObservableValue<AgentConnectionState>
    readonly #mode: DefaultObservableValue<AgentRelayMode>
    readonly #token: MutableObservableOption<AgentToken>
    readonly #publishing: Set<AbortController> = new Set()

    #host: Option<ScriptHost> = Option.None
    #socket: Option<WebSocket> = Option.None
    #retry: Option<number> = Option.None
    #timeout: Option<number> = Option.None
    #task: Option<{ readonly task: AgentTask, readonly dialog: Terminable }> = Option.None
    #idle: Option<number> = Option.None
    #cancelled: boolean = false
    #apiParts: Option<Promise<ReadonlyArray<string>>> = Option.None

    constructor(service: StudioService) {
        this.#service = service
        this.#state = new DefaultObservableValue<AgentConnectionState>("off")
        this.#mode = new DefaultObservableValue<AgentRelayMode>(readStorage(AgentConnection.ModeKey) === "local" ? "local" : "server")
        this.#token = new MutableObservableOption<AgentToken>()
        const stored = tryCatch(() => JSON.parse(readStorage(AgentConnection.TokenKey) ?? "null"))
        if (stored.status === "success" && isAgentToken(stored.value) && stored.value.expires > Date.now()) {
            this.#token.wrap(stored.value)
        }
    }

    get state(): ObservableValue<AgentConnectionState> {return this.#state}
    get mode(): ObservableValue<AgentRelayMode> {return this.#mode}
    get token(): ObservableOption<AgentToken> {return this.#token}

    connect(mode: AgentRelayMode): void {
        this.#close()
        this.#mode.setValue(mode)
        writeStorage(AgentConnection.ModeKey, mode)
        this.#state.setValue("waiting")
        this.#timeout = Option.wrap(window.setTimeout(() => {
            this.#close()
            notify(mode === "server" ? AgentConnection.ServerUnreachable : AgentConnection.LocalUnreachable)
        }, AgentConnection.ConnectMillis))
        this.#open()
    }

    renew(): void {
        if (this.#mode.getValue() !== "server") {return}
        this.#socket.ifSome(socket => {
            if (socket.readyState === WebSocket.OPEN) {socket.send(JSON.stringify({type: "renew"}))}
        })
    }

    disconnect(): void {
        const state = this.#state.getValue()
        if (state === "off") {return}
        this.#close()
        notify(state === "connected" ? "Agent disconnected" : "Connecting to the agent cancelled")
    }

    #close(): void {
        this.#clearTimeout()
        this.#endTask()
        this.#abortPublishing()
        this.#cancelled = false
        this.#state.setValue("off")
        this.#retry.ifSome(handle => clearTimeout(handle))
        this.#retry = Option.None
        this.#socket.ifSome(socket => socket.close())
        this.#socket = Option.None
    }

    #clearTimeout(): void {
        this.#timeout.ifSome(handle => clearTimeout(handle))
        this.#timeout = Option.None
    }

    #connected(): void {
        this.#clearTimeout()
        this.#state.setValue("connected")
    }

    #open(): void {
        this.#retry = Option.None
        const server = this.#mode.getValue() === "server"
        const socket = new WebSocket(server ? AgentConnection.ServerUrl : AgentConnection.LocalUrl)
        this.#socket = Option.wrap(socket)
        const sendAgent = () =>
            socket.send(JSON.stringify({type: "agent", instructions: AgentTexts.Instructions, tools: AgentTexts.Tools}))
        socket.onopen = () => {
            if (server) {
                socket.send(JSON.stringify({type: "hello", token: this.#token.match({none: () => null, some: ({token}) => token})}))
            } else {
                this.#connected()
                sendAgent()
            }
        }
        socket.onmessage = async (event: MessageEvent) => {
            const request: unknown = JSON.parse(String(event.data))
            if (isTokenMessage(request)) {
                this.#storeToken(request.token, request.expires)
                if (this.#state.getValue() !== "connected") {
                    this.#connected()
                    sendAgent()
                }
                return
            }
            if (!isToolCall(request)) {return}
            const called = await Promises.tryCatch(this.#callTool(request.name, request.arguments))
            if (called.status === "rejected") {console.warn(called.error)}
            const {text, isError} = called.status === "resolved" ? called.value : failure(String(called.error))
            socket.send(JSON.stringify({type: "tool-result", id: request.id, text, isError}))
        }
        socket.onclose = () => {
            if (this.#socket.unwrapOrNull() !== socket) {return}
            this.#socket = Option.None
            this.#endTask()
            this.#abortPublishing()
            this.#cancelled = false
            if (this.#state.getValue() === "off") {return}
            this.#state.setValue("waiting")
            this.#retry = Option.wrap(window.setTimeout(() => this.#open(), AgentConnection.RetryMillis))
        }
    }

    #storeToken(token: Optional<string>, expires: number): void {
        const value = isDefined(token) ? token : this.#token.match({none: () => null, some: current => current.token})
        if (!isDefined(value)) {return}
        const next: AgentToken = {token: value, expires}
        this.#token.wrap(next)
        writeStorage(AgentConnection.TokenKey, JSON.stringify(next))
    }

    async #callTool(name: string, args: unknown): Promise<AgentToolResult> {
        if (name !== "begin_task" && name !== "end_task" && name !== "test_tutorial" && !this.#cancelled && this.#task.isEmpty()) {
            this.#beginTask(AgentConnection.ReadingTitle)
        }
        switch (name) {
            case "get_api": {
                this.#countCall()
                const loaded = await Promises.tryCatch(this.#api())
                if (loaded.status === "rejected") {
                    this.#apiParts = Option.None
                    return failure(`The studio could not load the API: ${Errors.toString(loaded.error)}`)
                }
                const parts = loaded.value
                const part = argumentOf(args, "part")
                const text = typeof part === "number" ? parts.at(part - 1) : undefined
                return text === undefined ? failure(`There are ${parts.length} parts.`)
                    : ok(`Part ${part} of ${parts.length}\n\n${text}`)
            }
            case "run_script": {
                const code = argumentOf(args, "code")
                if (typeof code !== "string") {return failure("run_script needs code")}
                const {result, error} = await this.#runInTask(code)
                return error === null ? ok(result ?? "ok") : failure(error)
            }
            case "get_context":
                this.#countCall()
                return ok(JSON.stringify(this.#context(), null, 2))
            case "get_history":
                this.#countCall()
                return this.#service.optProject.match({
                    none: () => failure("No project is open."),
                    some: project => {
                        const {steps, complete} = ProjectHistory.read(project)
                        const last = argumentOf(args, "last")
                        const from = typeof last === "number" ? Math.max(0, steps.length - last) : 0
                        return ok(JSON.stringify({
                            total: steps.length, complete,
                            steps: steps.slice(from).map(({text, parts}, index) => ({step: from + index + 1, text, parts}))
                        }, null, 2))
                    }
                })
            case "test_tutorial":
                return this.#testTutorial(args)
            case "publish_tutorial":
                return this.#publishTutorial(args)
            case "begin_task": {
                const title = argumentOf(args, "title")
                const text = typeof title === "string" ? title : AgentConnection.ChangingTitle
                this.#task.match({
                    none: () => {
                        this.#beginTask(text)
                        this.#countCall()
                    },
                    some: ({task}) => {
                        task.rename(text)
                        this.#touch()
                    }
                })
                return ok("ok")
            }
            case "end_task":
                this.#endTask()
                return ok("ok")
            default:
                return failure(`Unknown tool ${name}`)
        }
    }

    // the dialog of a task would cover the tutorial
    async #testTutorial(args: unknown): Promise<AgentToolResult> {
        if (this.#cancelled) {return failure(AgentConnection.CancelledMessage)}
        this.#endTask()
        const {status, value: result, error} = await Promises.tryCatch(
            Promise.all([import("@/tutorial/TutorialFile"), import("@/tutorial/TutorialPlayer")])
                .then(([{TutorialFile}, {TutorialPlayer}]) =>
                    TutorialPlayer.start(this.#service, TutorialFile.parse(argumentOf(args, "tutorial")), "")))
        if (status === "rejected") {return failure(isInstanceOf(error, Error) ? error.message : String(error))}
        switch (result.type) {
            case "started":
                return ok("The tutorial runs in a new project of the studio, the user plays it. Nothing was uploaded.")
            case "mismatch":
                return failure(`A step does not fit the devices of this studio: ${result.error}`)
            case "cancelled":
                return failure("The user kept the open project, the tutorial did not start.")
        }
    }

    async #publishTutorial(args: unknown): Promise<AgentToolResult> {
        if (this.#cancelled) {return failure(AgentConnection.CancelledMessage)}
        const connection = CommunityConnection.current.unwrapOrUndefined()
        if (!isDefined(connection)) {
            return failure("This studio is not connected to the openDAW Community. The user connects it from their account there.")
        }
        const project = this.#service.optProject.unwrapOrUndefined()
        if (!isDefined(project)) {return failure("No project is open. Open the end result of the tutorial first.")}
        this.#countCall()
        // its own, since a new task takes the cancelling of the last one back
        const publishing = new AbortController()
        this.#publishing.add(publishing)
        const {status, value: url, error} = await Promises.tryCatch(import("@/community/CommunityTutorialShare")
            .then(({CommunityTutorialShare}) =>
                CommunityTutorialShare.share(CommunityTutorialShare.parse(args), project, connection, publishing.signal)))
        this.#publishing.delete(publishing)
        this.#touch()
        if (status === "resolved") {return ok(`The tutorial is a draft, the user looks at it and publishes it here: ${url}`)}
        if (Errors.isAbort(error)) {return failure(AgentConnection.CancelledMessage)}
        return failure(isInstanceOf(error, Error) ? error.message : String(error))
    }

    #beginTask(title: string): void {
        this.#endTask()
        this.#cancelled = false
        const task = new AgentTask(this.#service, title)
        this.#task = Option.wrap({task, dialog: AgentTaskDialog.show(task, () => this.#cancel())})
        this.#touch()
    }

    #endTask(): void {
        this.#idle.ifSome(handle => clearTimeout(handle))
        this.#idle = Option.None
        this.#task.ifSome(({task, dialog}) => {
            this.#task = Option.None
            dialog.terminate()
            task.finish()
        })
    }

    #abortPublishing(): void {
        this.#publishing.forEach(publishing => publishing.abort())
        this.#publishing.clear()
    }

    #cancel(): void {
        this.#endTask()
        this.#abortPublishing()
        this.#cancelled = true
    }

    #countCall(): void {
        this.#task.ifSome(({task}) => task.count())
        this.#touch()
    }

    #touch(): void {
        if (this.#task.isEmpty()) {return}
        this.#idle.ifSome(handle => clearTimeout(handle))
        this.#idle = Option.wrap(window.setTimeout(() => this.#onIdle(), AgentConnection.IdleMillis))
    }

    // rendering and uploading a tutorial may take longer
    #onIdle(): void {if (this.#publishing.size > 0) {this.#touch()} else {this.#endTask()}}

    async #runInTask(code: string): Promise<AgentRunResult> {
        if (this.#cancelled) {return {result: null, error: AgentConnection.CancelledMessage}}
        if (this.#task.isEmpty()) {this.#beginTask(AgentConnection.ChangingTitle)}
        this.#countCall()
        const outcome = await this.#run(code)
        this.#touch()
        return outcome
    }

    #scriptHost(): ScriptHost {
        if (this.#host.isEmpty()) {this.#host = Option.wrap(StudioScriptHost.create(this.#service))}
        return this.#host.unwrap()
    }

    async #run(code: string): Promise<AgentRunResult> {
        const {status, value, error} = await Promises.tryCatch(this.#scriptHost().evaluateScript(code, {
            sampleRate: this.#service.audioContext.sampleRate,
            baseFrequency: this.#service.optProject
                .map(project => project.rootBox.baseFrequency.getValue()).unwrapOrElse(440.0)
        }))
        return status === "rejected" ? {result: null, error: Errors.toString(error)} : {result: value, error: null}
    }

    #api(): Promise<ReadonlyArray<string>> {
        if (this.#apiParts.isEmpty()) {
            this.#apiParts = Option.wrap(Promise.all([
                import("@opendaw/studio-scripting/api.declaration?raw"),
                import("@opendaw/studio-scripting/library?raw")
            ]).then(modules => AgentTexts.apiParts(modules.map(module => module.default))))
        }
        return this.#apiParts.unwrap()
    }

    #context(): AgentContext {
        const playhead = this.#service.engine.position.getValue()
        return this.#service.optProject.match<AgentContext>({
            none: () => ({
                project: null, editingDevice: null, editingRegion: null, selection: [], playhead,
                loop: {enabled: false, from: 0, to: 0}
            }),
            some: ({userEditingManager, selection, timelineBox: {loopArea}}) => ({
                project: this.#service.profile.meta.name,
                editingDevice: userEditingManager.audioUnit.get().mapOr(describe, null),
                editingRegion: userEditingManager.timeline.get().mapOr(describe, null),
                selection: selection.selected().map(describe),
                playhead,
                loop: {enabled: loopArea.enabled.getValue(), from: loopArea.from.getValue(), to: loopArea.to.getValue()}
            })
        })
    }
}
