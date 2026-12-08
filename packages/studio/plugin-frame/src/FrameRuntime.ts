import * as LibStd from "@opendaw/lib-std"
import {EmptyExec, isDefined, Option, Terminator, tryCatch} from "@opendaw/lib-std"
import * as LibJsx from "@opendaw/lib-jsx"
import * as LibDom from "@opendaw/lib-dom"
import * as PluginUi from "@opendaw/plugin-ui"
import {SharedModules, UiHost} from "@opendaw/plugin-ui"
import {DeviceSchemaBox} from "@opendaw/lib-box"
import {PluginEditorContext, PluginImportModule, PluginImportModules, PluginModules} from "@opendaw/studio-adapters"
import {FrameProtocol} from "./FrameProtocol"
import {FrameReplica} from "./FrameReplica"
import {FrameContext} from "./FrameContext"
import {FrameOverlays} from "./FrameOverlays"
import {FrameProject} from "./FrameProject"
import {FrameDrops} from "./FrameDrops"
import {FrameNotifier} from "./FrameNotifier"

type Editor = { readonly default: LibStd.Func<PluginEditorContext, HTMLElement> }

const isEditor = (value: unknown): value is Editor =>
    isDefined(value) && typeof Reflect.get(Object(value), "default") === "function"

const isHostMessage = (value: unknown): value is FrameProtocol.HostMessage =>
    typeof value === "object" && isDefined(value) && typeof Reflect.get(value, "type") === "string"

export namespace FrameRuntime {
    const instances: Readonly<Record<string, LibStd.Optional<object>>> = {
        "@opendaw/lib-std": LibStd, "@opendaw/lib-jsx": LibJsx, "@opendaw/lib-dom": LibDom, "@opendaw/plugin-ui": PluginUi
    }
    const shared: ReadonlyMap<string, object> = new Map(SharedModules.map(name =>
        [name, instances[name] ?? LibStd.panic(`${name} is not shared with the frame`)]))

    const start = (port: MessagePort): void => {
        const send = (message: FrameProtocol.FrameMessage): void => port.postMessage(message)
        const report = (reason: unknown): void => send({type: "error", message: String(reason instanceof Error ? reason.stack ?? reason.message : reason)})
        const restart = (reason: unknown): void =>
            send({type: "restart", message: String(reason instanceof Error ? reason.stack ?? reason.message : reason)})
        // the browser's notice of a resize loop is no error of the editor
        globalThis.addEventListener("error", event => {
            if (String(event.message).startsWith("ResizeObserver loop")) {return}
            report(event.error ?? event.message)
        })
        globalThis.addEventListener("unhandledrejection", event => report(event.reason))
        const lifecycle = new Terminator()
        const overlays = lifecycle.own(new FrameOverlays(send))
        const drops = new FrameDrops(send)
        const notifier = new FrameNotifier(send)
        LibStd.RuntimeNotifier.install(notifier)
        // updates, controlled values and sources arriving while the fonts load wait for the replica
        const state: {
            replica: Option<FrameReplica>, parameters: Option<FrameContext.Parameters>, project: Option<FrameProject>,
            waiting: Array<FrameProtocol.HostMessage>, initialised: boolean, terminated: boolean,
            importer: Option<{ readonly module: PluginImportModule, readonly context: PluginEditorContext }>
        } = {
            replica: Option.None, parameters: Option.None, project: Option.None, waiting: [], initialised: false, terminated: false,
            importer: Option.None
        }
        // the plugin's soundfont import on the device, its edit joins the studio's pending step, which the studio closes
        const importSoundfont = async ({bank, name, existing}: Extract<FrameProtocol.HostMessage, { type: "import-soundfont" }>) => {
            const {module, context} = state.importer.unwrap("The frame is no import frame")
            const importer = module.default.soundfont
            if (!isDefined(importer)) {return send({type: "import-done", imported: false, error: "The plugin imports no soundfont"})}
            const procedure = await importer(context.services, bank, name, existing)
            procedure.match({
                none: () => send({type: "import-done", imported: false, error: undefined}),
                some: write => {
                    context.edit(() => write(context), false)
                    send({type: "import-done", imported: true, error: undefined})
                }
            })
        }
        const parameterOf = (key: string) => state.parameters.flatMap(({numbers, booleans}) =>
            Option.wrap([...numbers, ...booleans].find(parameter => parameter.key === key)))
        const init = async (message: FrameProtocol.Init): Promise<void> => {
            if (state.initialised) {return}
            state.initialised = true
            const project = lifecycle.own(new FrameProject(send, message.shortcuts))
            state.project = Option.wrap(project)
            await Promise.all(message.fonts.map(({weight, bytes}) => {
                const face = new FontFace(message.fontFamily, bytes, {weight: String(weight)})
                document.fonts.add(face)
                return face.load()
            }))
            if (state.terminated) {return}
            const replica = new FrameReplica(message.schemas)
            replica.apply(message.tasks)
            const box = replica.graph.findBox(message.device)
                .map(found => found instanceof DeviceSchemaBox ? found : LibStd.panic(`${found.name} is no device`))
                .unwrap("The device box was not sent")
            const parameters = FrameContext.parametersOf(box, replica)
            lifecycle.own(replica.graph.subscribeTransaction({onBeginTransaction: EmptyExec, onEndTransaction: () => overlays.syncDeviceMenu()}))
            state.replica = Option.wrap(replica)
            state.parameters = Option.wrap(parameters)
            message.controlled.forEach(({key, value}) => parameterOf(key).ifSome(parameter => parameter.control(value)))
            message.sources.forEach(({key, sources}) => parameterOf(key).ifSome(parameter => parameter.setSources(sources)))
            state.waiting.splice(0).forEach(receive)
            UiHost.install(overlays.host)
            const exports: { module: LibStd.Option<object> } = {module: Option.None}
            const {view} = message
            const context = FrameContext.create({
                lifecycle, replica, box, ownTypes: message.ownTypes, parameters, project,
                sampleRate: message.sampleRate, development: message.development, fontFamily: message.fontFamily, send, overlays, drops, exports,
                root: !isDefined(view)
            })
            const module = await PluginModules.loadCode(message.editor, shared, url => import(/* @vite-ignore */ url))
            if (state.terminated) {return}
            if (view?.kind === "import") {
                if (!PluginImportModules.isModule(module)) {return LibStd.panic("The import module exports no import")}
                state.importer = Option.wrap({module, context})
                return send({type: "ready"})
            }
            if (!isEditor(module)) {return LibStd.panic("The editor exports no default function")}
            exports.module = Option.wrap(module)
            document.body.style.cssText = message.inherited
            const root = document.createElement("div")
            root.className = isDefined(view) ? `frame-root ${view.kind}` : "frame-root"
            const editor = isDefined(view) ? buildView(view, module, context) : module.default(context)
            root.append(editor)
            document.body.append(root)
            lifecycle.own(LibDom.Html.watchResize(editor, () => {
                const {width, height} = editor.getBoundingClientRect()
                send({type: "size", width: Math.ceil(width), height: Math.ceil(height)})
            }))
            overlays.syncDeviceMenu()
            send({type: "ready"})
        }
        // a dialog's view reports its buttons, a press runs the button's action, which may close the dialog
        const buttons: Array<LibStd.Procedure<LibStd.Exec>> = []
        const buildView = ({kind, name, input}: FrameProtocol.View, module: object, context: PluginEditorContext): HTMLElement => {
            const exported: unknown = Reflect.get(module, name)
            if (typeof exported !== "function") {return LibStd.panic(`The editor module exports no view '${name}'`)}
            if (kind === "window") {
                const element: unknown = exported(context)
                return element instanceof HTMLElement ? element : LibStd.panic(`The view '${name}' returns no element`)
            }
            const body: unknown = exported(context, input, (value: LibStd.JSONValue) => send({type: "view-output", value}))
            const element: unknown = Reflect.get(Object(body), "element")
            const list: unknown = Reflect.get(Object(body), "buttons")
            if (!(element instanceof HTMLElement) || !Array.isArray(list)) {return LibStd.panic(`The view '${name}' returns no dialog body`)}
            const shown = list.flatMap(button => {
                const text: unknown = Reflect.get(Object(button), "text")
                const action: unknown = Reflect.get(Object(button), "action")
                if (typeof text !== "string" || typeof action !== "function") {return []}
                buttons.push(close => action(close))
                return [{text, primary: Reflect.get(Object(button), "primary") === true}]
            })
            send({type: "view-buttons", buttons: shown})
            return element
        }
        const receive = (message: FrameProtocol.HostMessage): void => {
            if (overlays.receive(message) || drops.receive(message) || notifier.receive(message) || state.project.mapOr(project => project.receive(message), false)) {return}
            switch (message.type) {
                case "init":
                    init(message).catch(report)
                    break
                case "updates":
                case "controlled":
                case "sources":
                    if (state.replica.isEmpty()) {
                        state.waiting.push(message)
                        return
                    }
                    break
            }
            switch (message.type) {
                case "updates":
                    state.replica.ifSome(replica => {
                        const applied = tryCatch(() => replica.apply(message.tasks))
                        if (applied.status === "failure") {restart(applied.error)}
                    })
                    break
                case "controlled":
                    parameterOf(message.key).ifSome(parameter => parameter.control(message.value))
                    break
                case "sources":
                    parameterOf(message.key).ifSome(parameter => parameter.setSources(message.sources))
                    break
                case "import-soundfont":
                    importSoundfont(message).catch(reason =>
                        send({type: "import-done", imported: false, error: String(reason instanceof Error ? reason.message : reason)}))
                    break
                case "dialog-button":
                    buttons.at(message.index)?.(() => send({type: "dialog-close"}))
                    break
                case "terminate":
                    state.terminated = true
                    lifecycle.terminate()
                    port.close()
                    break
            }
        }
        port.onmessage = (event: MessageEvent) => {
            const message: unknown = event.data
            if (!isHostMessage(message)) {return}
            receive(message)
            if (!state.terminated && message.type !== "stream" && message.type !== "transport") {overlays.syncDeviceMenu()}
        }
    }

    // the studio hands over the port once, with the first message to the frame's window
    export const listen = (): void => {
        LibDom.AnimationFrame.start(window)
        globalThis.addEventListener("message", (event: MessageEvent) => {
            const [port] = event.ports
            if (isDefined(port)) {start(port)}
        }, {once: true})
    }
}

FrameRuntime.listen()
