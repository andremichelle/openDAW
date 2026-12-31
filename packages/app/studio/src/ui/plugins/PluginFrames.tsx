import css from "./PluginFrames.sass?inline"
import headerCss from "./PluginFrameHeader.sass?inline"
import rootCss from "./PluginFrameRoot.sass?inline"
import {
    Arrays, ControlSource, isRecord, EmptyExec, EmptyProcedure, Exec, int, isDefined, JSONValue, Lifecycle, Option, Optional,
    Procedure, RuntimeNotifier, Terminable, Terminator, tryCatch, UUID
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {AnimationFrame, Events, Html} from "@opendaw/lib-dom"
import {Promises} from "@opendaw/lib-runtime"
import {
    Address, applyUpdateTasks, Box, DeviceSchemaBox, PointerField, PrimitiveField, PrimitiveType, SchemaRegistry, UpdateTasks
} from "@opendaw/lib-box"
import {
    AutomatableParameterFieldAdapter, PluginBoxes, PluginBoxNames, PluginDeviceAdapter, PluginEditorContext, Sample
} from "@opendaw/studio-adapters"
import {ContextMenu, MenuItem, StudioPreferences} from "@opendaw/studio-core"
import {Colors} from "@opendaw/studio-enums"
import {FrameProtocol, FrameTasks} from "@opendaw/plugin-frame"
import {StudioService} from "@/service/StudioService"
import {FontBytes} from "@/ui/FontBytes"
import {Fonts} from "@/ui/Fonts"
import {Menu} from "@/ui/components/Menu"
import {FloatingTextInput} from "@/ui/components/FloatingTextInput"
import {Layers} from "@/ui/surface/Layers"
import {Surface} from "@/ui/surface/Surface"
import {TextTooltip} from "@/ui/surface/TextTooltip"
import {parameterContextItems} from "@/ui/menu/automation"
import {PluginShortcuts} from "@/ui/plugins/PluginShortcuts"
import {PluginFrameNames} from "@/ui/plugins/PluginFrameNames"
import {PluginEditorMenus} from "@/ui/plugins/PluginEditorMenus"
import {PluginFrameProject} from "@/ui/plugins/PluginFrameProject"
import {PluginPresetSteps} from "@/ui/plugins/PluginPresetSteps"
import {PluginServices} from "@/ui/plugins/PluginServices"
import {PluginDialogs} from "@/ui/plugins/PluginDialogs"
import {PluginFrameNotifier} from "@/ui/plugins/PluginFrameNotifier"
import {PluginEditorContexts} from "@/ui/plugins/PluginEditorContexts"
import {IconLibrary} from "@/ui/IconLibrary"
import {PluginWindows} from "@/ui/plugins/PluginWindows"
import {PluginFrameEdits} from "@/ui/plugins/PluginFrameEdits"
import {GlobalShortcuts} from "@/ui/shortcuts/GlobalShortcuts"
import {SoftwareMIDIShortcuts} from "@/ui/shortcuts/SoftwareMIDIShortcuts"

const className = Html.adoptStyleSheet(css, "PluginFrames")
const headerClassName = Html.adoptStyleSheet(headerCss, "PluginFrameHeader")

type Construct = {
    readonly lifecycle: Lifecycle
    readonly service: StudioService
    readonly adapter: PluginDeviceAdapter
    readonly box: DeviceSchemaBox
    readonly ownTypes: ReadonlyArray<string>
    readonly editor: string
    // the studio's context of the device, the frame's device menu entries and header button go through it, none for a view
    readonly host: Optional<PluginEditorContext>
    // a dialog's or window's frame: the editor module's export it builds and where its buttons, output and close go
    readonly view?: View
}

type View = FrameProtocol.View & {
    readonly buttons: Procedure<ReadonlyArray<{ readonly text: string, readonly primary: boolean, readonly action: Procedure<Exec> }>>
    readonly output: Procedure<JSONValue>
    readonly close: Exec
    // an import's frame: the link once it is ready, then its end (an error, a reload or `import-done`)
    readonly ready?: Procedure<Procedure<FrameProtocol.HostMessage>>
    readonly done?: Procedure<{ readonly imported: boolean, readonly error: Optional<string> }>
}

type Link = Procedure<FrameProtocol.HostMessage>
type Parameter = AutomatableParameterFieldAdapter<number> | AutomatableParameterFieldAdapter<boolean>
type ContextRequest = Extract<FrameProtocol.FrameMessage, { type: "context-menu" }>
type TextInputRequest = Extract<FrameProtocol.FrameMessage, { type: "text-input" }>
type DialogRequest = Extract<FrameProtocol.FrameMessage, { type: "dialog" }>

const isBooleanParameter = (parameter: Parameter): parameter is AutomatableParameterFieldAdapter<boolean> =>
    typeof parameter.getValue() === "boolean"

export namespace PluginFrames {
    const CSP = "default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src data: blob:; form-action 'none'; base-uri 'none'"
    const INHERITED = ["font-family", "font-size", "font-weight", "color", "line-height", "letter-spacing"]

    const MAX_MENU_ENTRIES = 256
    const MAX_MENU_DEPTH = 8
    const MAX_RELOADS = 3
    const RELOAD_WINDOW_MS = 10_000
    // how long a studio control the user operated for the frame (a menu entry, a dialog button) counts as its gesture
    const GRANT_MS = 5_000
    // an import that waits for no dialog and no request for this long is stopped
    const IMPORT_IDLE_MS = 30_000
    // an import whose worker calls run this long without the user taking part is stopped
    const IMPORT_WORK_MS = 300_000

    // a frame asks for these only right after the user operated it
    const GESTURE_TYPES: ReadonlySet<string> = new Set([
        "dialog", "window", "select", "text-input", "menu", "open-files", "save-file"
    ])
    // at most one of these is open per frame
    const MODAL_TYPES: ReadonlySet<string> = new Set([
        "dialog", "select", "notifier-info", "notifier-approve", "notifier-progress"
    ])
    // answers to a control the user operated in the studio for the frame
    const GRANTING_TYPES: ReadonlySet<string> = new Set([
        "menu-action", "dialog-button", "header-click", "text-input", "notifier-answer", "select-result", "files-result"
    ])
    // studio shortcuts a frame may trigger besides the plugin's own
    const FORWARDED_SHORTCUTS = [
        "toggle-playback", "stop-playback", "project-undo", "project-redo", "toggle-software-keyboard"
    ] as const

    const text = (value: unknown, max: int): string => typeof value === "string" ? value.slice(0, max) : ""
    const finite = (value: unknown): number => typeof value === "number" && Number.isFinite(value) ? value : 0
    const isColorName = (name: unknown): name is keyof typeof Colors => typeof name === "string" && Object.hasOwn(Colors, name)

    const inlineScript = (source: string): string => source.replace(/<\/(script)/gi, "<\\/$1")
    const inlineStyle = (source: string): string => source.replace(/<\/(style)/gi, "<\\/$1")

    // the studio's own document styles and variables, the font faces arrive as bytes
    const studioStyles = (): string => {
        const rules = Array.from(document.styleSheets).flatMap(sheet => Option.tryCatch(() => Array.from(sheet.cssRules))
            .mapOr(list => list.filter(rule => !(rule instanceof CSSFontFaceRule) && !(rule instanceof CSSImportRule))
                .map(rule => rule.cssText), []))
        const computed = getComputedStyle(document.documentElement)
        const variables = Array.from(computed).filter(name => name.startsWith("--"))
            .map(name => `${name}: ${computed.getPropertyValue(name)};`).join(" ")
        return [...rules, `:root { ${variables} }`, rootCss].join("\n")
    }

    // the studio's icon symbols, serialised once: icons in a frame refer to them by id
    const sprite: { markup: Option<string> } = {markup: Option.None}
    const iconSprite = (): string => sprite.markup.unwrapOrElse(() => {
        const library: Element = <IconLibrary/>
        const markup = `<svg width="0" height="0" style="position: absolute">${library.outerHTML}</svg>`
        sprite.markup = Option.wrap(markup)
        return markup
    })

    // the frame runtime is a chunk of its own, loaded with the first editor, a failed load is tried again by the next
    const runtime: { source: Option<Promise<string>> } = {source: Option.None}
    const runtimeSource = (): Promise<string> => runtime.source.unwrapOrElse(() => {
        const source = Promises.guardedRetry(() => import("@opendaw/plugin-frame/runtime?raw")
            .then(module => module.default), (_reason, count) => count < 10)
        runtime.source = Option.wrap(source)
        source.catch(() => runtime.source = Option.None)
        return source
    })

    const buildSrcdoc = (source: string): string => `<!doctype html>
<html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}">
<style>${inlineStyle(studioStyles())}</style></head>
<body>${iconSprite()}<script>${inlineScript(source)}</script></body></html>`

    const isMessage = (value: unknown): value is FrameProtocol.FrameMessage =>
        isRecord(value) && typeof value.type === "string"

    export const create = (construct: Construct): HTMLElement => {
        const {lifecycle, service, adapter, box, ownTypes, editor, host, view} = construct
        const {project: {editing, midiLearning}} = service
        const draft = editing.draft()
        const graph = box.graph
        const parameters: ReadonlyArray<Parameter> = [...adapter.parameters.knobs, ...adapter.parameters.switches]
        const keyOf = (parameter: Parameter): string => FrameProtocol.keyOf(parameter.field.address.fieldKeys)
        const parameterAt = (address: Address): Option<Parameter> => Option.wrap(parameters
            .find(parameter => parameter.field.address.equals(address)))
        // the device box and every box of the plugin's own types pointing into it, directly or through another
        const members = (): ReadonlySet<Box> => {
            const found = new Set<Box>([box])
            const visit = (owner: Box): void => owner.incomingEdges().forEach(({box: source}) => {
                if (ownTypes.includes(source.name) && !found.has(source)) {
                    found.add(source)
                    visit(source)
                }
            })
            visit(box)
            return found
        }
        const definitionOf = (id: string) => PluginShortcuts.of(box.name)
            .flatMap(definitions => Object.hasOwn(definitions, id) ? Option.wrap(definitions[id]) : Option.None)
        const frame: HTMLIFrameElement = (<iframe sandbox="allow-scripts"/>)
        const wrapper: HTMLElement = (<div className={Html.buildClassList(className, view?.kind === "window" && "window")}/>)
        const page: { srcdoc: string } = {srcdoc: ""}
        const connection = lifecycle.own(new Terminator())
        const state: {
            send: Link, members: ReadonlySet<Box>, applying: boolean, expected: boolean, generation: number, pending: boolean,
            touched: Map<string, Address>, grantedAt: number, dialogs: int, inputs: int, reloads: Array<number>
        } = {
            send: EmptyProcedure, members: members(), applying: false, expected: true, generation: 0, pending: false,
            touched: new Map(), grantedAt: -Infinity, dialogs: 0, inputs: 0, reloads: []
        }
        // the user operates the frame or a studio control for it, an import runs because the user dropped a soundfont
        const gesture = (): boolean => view?.kind === "import" || (navigator.userActivation.isActive && (frame.ownerDocument.activeElement === frame
            || frame.matches(":hover") || performance.now() - state.grantedAt < GRANT_MS))
        const shortcutOf = (id: string): Optional<ReadonlyArray<string>> =>
            definitionOf(id).mapOr(definition => definition.shortcut.format(), undefined)
        const menus = new Map<int, Menu>()
        const overlay: {
            context: Option<{ readonly request: ContextRequest, readonly send: Link }>, project: Option<PluginFrameProject>,
            notifier: Option<PluginFrameNotifier>
        } = {context: Option.None, project: Option.None, notifier: Option.None}
        const tooltips = {
            text: {text: "", clientX: 0, clientY: 0},
            value: {value: "", unit: "", clientX: 0, clientY: 0}
        }
        const textTooltip = () => {
            const {left, top} = frame.getBoundingClientRect()
            return {...tooltips.text, clientX: left + tooltips.text.clientX, clientY: top + tooltips.text.clientY}
        }
        const valueTooltip = () => {
            const {left, top} = frame.getBoundingClientRect()
            return {...tooltips.value, clientX: left + tooltips.value.clientX, clientY: top + tooltips.value.clientY}
        }
        // a frame's menu entries as the studio's, an action sends its id back
        const entriesOf = (send: Link, id: int, list: unknown, depth: int): ReadonlyArray<PluginEditorContext.MenuEntry> =>
            !Array.isArray(list) || depth > MAX_MENU_DEPTH ? [] : list.slice(0, MAX_MENU_ENTRIES).filter(isRecord)
                .map(({label, checked, selectable, separatorBefore, shortcut, icon, header, children, action}) => ({
                    label: text(label, 256), checked: checked === true, selectable: selectable !== false,
                    separatorBefore: separatorBefore === true, shortcut: typeof shortcut === "string" ? shortcut : undefined,
                    icon: typeof icon === "string" ? icon.slice(0, 64) : undefined,
                    header: isRecord(header) && isColorName(header.color) ? {icon: text(header.icon, 64), color: header.color} : undefined,
                    children: Array.isArray(children) ? () => entriesOf(send, id, children, depth + 1) : undefined,
                    action: typeof action === "number" ? () => send({type: "menu-action", id, action}) : undefined
                }))
        const itemsOf = (send: Link, id: int, section: unknown): ReadonlyArray<MenuItem> => {
            if (!isRecord(section)) {return []}
            if (section.type === "entries") {
                return entriesOf(send, id, section.entries, 0).map(entry => PluginEditorMenus.itemOf(entry, shortcutOf))
            }
            if (section.type !== "parameter") {return []}
            const tracks = adapter.audioUnitBoxAdapter().tracks
            return Option.wrap(parameters.find(parameter => keyOf(parameter) === section.key)).mapOr(parameter =>
                isBooleanParameter(parameter)
                    ? parameterContextItems(editing, midiLearning, tracks, parameter)
                    : parameterContextItems(editing, midiLearning, tracks, parameter), [])
        }
        const openMenu = (send: Link, {id, x, y, entries}: Extract<FrameProtocol.FrameMessage, { type: "menu" }>): void => {
            if (menus.has(id)) {return}
            menus.forEach(menu => menu.terminate())
            const rect = frame.getBoundingClientRect()
            const menu = Menu.create(PluginEditorMenus.rootOf(() => entriesOf(send, id, entries, 0), shortcutOf))
            menu.moveTo(rect.left + finite(x), rect.top + finite(y) + Menu.Padding)
            menu.attach(Layers.get(frame).flyout)
            menus.set(id, menu)
            menu.own(Terminable.create(() => {
                menus.delete(id)
                send({type: "menu-closed", id})
            }))
            menu.own(AnimationFrame.add(() => {if (!frame.isConnected) {menu.terminate()}}))
        }
        const textInput = (send: Link, {id, x, y, value, unit, numeric}: TextInputRequest): void => {
            const rect = frame.getBoundingClientRect()
            const resolvers = Promise.withResolvers<string>()
            state.inputs++
            resolvers.promise.then(
                typed => send({type: "text-input", id, accepted: true, value: typed}),
                () => send({type: "text-input", id, accepted: false, value: ""})).finally(() => state.inputs--)
            const unitText = text(unit, 32)
            Surface.get(frame).flyout.appendChild(
                <FloatingTextInput position={{x: rect.left + finite(x), y: rect.top + finite(y)}} value={text(value, 1024)}
                                   unit={unitText === "" ? undefined : unitText} numeric={numeric === true} resolvers={resolvers}/>)
        }
        const showTooltip = ({phase, tooltip}: Extract<FrameProtocol.FrameMessage, { type: "tooltip" }>): void => {
            if (!isRecord(tooltip)) {return}
            const layers = Layers.get(frame)
            if (tooltip.kind === "text") {
                tooltips.text = {text: text(tooltip.text, 1024), clientX: finite(tooltip.clientX), clientY: finite(tooltip.clientY)}
                if (phase === "show" && TextTooltip.enabled) {layers.textTooltip.show(textTooltip)}
            } else if (tooltip.kind === "value") {
                tooltips.value = {
                    value: text(tooltip.value, 256), unit: text(tooltip.unit, 32),
                    clientX: finite(tooltip.clientX), clientY: finite(tooltip.clientY)
                }
                if (phase === "show") {layers.valueTooltip.show(valueTooltip)}
            }
        }
        const deviceMenu: { id: int, first: unknown, last: unknown } = {id: -1, first: [], last: []}
        const headerButton: HTMLButtonElement = (<button className={`${headerClassName} hidden`}/>)
        // shown once the editor asks for it
        const presetSteps: HTMLElement = (<div hidden/>)
        if (isDefined(host)) {
            host.ui.deviceMenu(() => entriesOf(state.send, deviceMenu.id, deviceMenu.first, 0))
            host.ui.deviceMenu(() => entriesOf(state.send, deviceMenu.id, deviceMenu.last, 0), {last: true})
            lifecycle.own(Events.subscribe(headerButton, "click", () => state.send({type: "header-click"})))
            host.ui.header(headerButton)
            host.ui.header(presetSteps)
        }
        // the frame of a dialog or window the frame opens, built from an export of the same editor module
        const viewOf = (scope: Terminator, kind: "dialog" | "window", name: string, input: JSONValue,
                        hooks: Omit<View, "kind" | "name" | "input">): HTMLElement =>
            create({...construct, lifecycle: scope, host: undefined, view: {kind, name, input, ...hooks}})
        const openDialog = (send: Link, {id, name, headline, icon, growWidth, input}: DialogRequest): void => {
            if (typeof name !== "string") {return}
            const scope = connection.spawn()
            state.dialogs++
            scope.own(Terminable.create(() => state.dialogs--))
            const shown: { dialog: Option<PluginDialogs.Shown> } = {dialog: Option.None}
            const body = viewOf(scope, "dialog", name.slice(0, 256), input ?? null, {
                buttons: list => shown.dialog.ifSome(dialog => dialog.buttons(list)),
                output: value => send({type: "dialog-output", id, value}),
                close: () => shown.dialog.ifSome(dialog => dialog.close())
            })
            shown.dialog = Option.wrap(PluginDialogs.show({
                headline: text(headline, 256), icon: text(icon, 64), growWidth: growWidth === true
            }, body, [], scope))
            scope.own({terminate: () => shown.dialog.ifSome(dialog => dialog.close())})
        }
        const openWindow = ({name, title, icon, width, height, resizable, minWidth, minHeight}: Extract<FrameProtocol.FrameMessage, { type: "window" }>): void => {
            if (typeof name !== "string") {return}
            const size = (value: unknown): int => Math.max(64, Math.min(4096, Math.round(finite(value))))
            // 0 leaves the smallest size to the window
            const least = (value: unknown, most: int): Optional<int> => finite(value) > 0 ? Math.min(size(value), most) : undefined
            PluginWindows.open(service, adapter, box, {title: text(title, 256), icon: text(icon, 64), width: size(width), height: size(height),
                    resizable: resizable === true, minWidth: least(minWidth, size(width)), minHeight: least(minHeight, size(height))},
                session => viewOf(session, "window", name.slice(0, 256), null, {buttons: EmptyProcedure, output: EmptyProcedure, close: EmptyExec}))
        }
        const sourcesOf = new Map<string, Map<ControlSource, number>>()
        const sourceList = (key: string): ReadonlyArray<ControlSource> => Array.from(sourcesOf.get(key)?.keys() ?? [])
        // a frame that keeps failing stays stopped with a notice in its place
        const reload = (reason: string): void => {
            if (view?.kind === "import") {
                connection.terminate()
                return view.done?.({imported: false, error: reason})
            }
            const now = performance.now()
            state.reloads = [...state.reloads.filter(time => now - time < RELOAD_WINDOW_MS), now]
            connection.terminate()
            state.generation++
            if (state.reloads.length > MAX_RELOADS) {
                console.warn(`${box.name} in a frame: ${reason}, it failed too often and stays stopped`)
                frame.replaceWith(<div className="failed">This editor stopped because it failed too often.</div>)
                return
            }
            console.warn(`${box.name} in a frame: ${reason}, the frame starts again`)
            state.expected = true
            frame.srcdoc = page.srcdoc
        }
        // the studio's values of the fields a frame's gesture touched, a change of the studio in between wins in both
        const echo = (send: Link): void => {
            const tasks = Array.from(state.touched.values()).flatMap((address): FrameTasks => graph.findVertex(address).mapOr(vertex =>
                vertex instanceof PrimitiveField && vertex.type !== PrimitiveType.Bytes
                    ? [{type: "update-primitive", address: address.decompose(), primitiveType: vertex.type, value: vertex.getValue()}]
                    : vertex instanceof PointerField
                        ? [{type: "update-pointer", address: address.decompose(), target: vertex.targetAddress.unwrapOrNull()?.decompose()}]
                        : [], []))
            state.touched.clear()
            if (tasks.length > 0) {send({type: "updates", tasks})}
        }
        const applyTransaction = (send: Link, {tasks: sent, mark, positions, samples, releases}: FrameProtocol.Transaction): void => {
            const tasks = PluginFrameNames.arriving(sent, ownTypes)
            const marked = mark === true
            const used = Array.isArray(samples) ? samples.slice(0, PluginFrameEdits.MAX_TASKS).flatMap(sample => {
                const parsed = Sample.safeParse(sample)
                return parsed.success ? [parsed.data] : []
            }) : []
            const referred = new Set(Array.from(state.members).flatMap(member => member.outgoingEdges()
                .map(([_pointer, target]) => UUID.toString(target.uuid))))
            const released = Array.isArray(releases)
                ? releases.filter(uuid => typeof uuid === "string" && UUID.validateString(uuid) && referred.has(uuid)) : []
            const scope: PluginFrameEdits.Scope = {
                box, ownTypes, members: () => state.members, samples: used,
                offers: ([address, target]) => overlay.project.mapOr(project => project.offers(address, target), false)
            }
            if (!PluginFrameEdits.validate(scope, graph, tasks)) {return reload("an edit was refused")}
            const positionOf = (key: string): Option<number> => Option.wrap(Array.isArray(positions)
                ? positions.find(entry => isRecord(entry) && entry.key === key && PluginFrameEdits.isPosition(entry.position))
                : undefined).map(({position}) => position)
            const created = used.filter(sample => graph.findBox(UUID.parse(sample.uuid)).isEmpty())
            state.applying = true
            const result = tryCatch(() => draft.modify(() => {
                used.forEach(sample => PluginServices.useSample(service.project, sample))
                tasks.forEach(task => {
                    if (task.type === "update-primitive") {
                        const parameter = parameterAt(Address.reconstruct(task.address))
                        if (parameter.nonEmpty()) {
                            const target = parameter.unwrap()
                            const value: unknown = task.value
                            const position = positionOf(keyOf(target))
                            if (isBooleanParameter(target)) {
                                if (typeof value === "boolean") {target.setValueAt(value, position)}
                            } else if (typeof value === "number") {
                                target.setValueAt(value, position)
                            }
                            return
                        }
                    }
                    applyUpdateTasks(graph, [task])
                })
                PluginFrameEdits.audit(scope, graph, tasks)
                created.forEach(sample => graph.findBox(UUID.parse(sample.uuid)).ifSome(file => {
                    if (file.pointerHub.isEmpty()) {file.unstage()}
                }))
                released.forEach(uuid => PluginBoxes.releaseSample(graph, uuid))
            }, marked))
            state.applying = false
            if (result.status === "failure") {return reload(`an edit failed: ${String(result.error)}`)}
            tasks.forEach(task => {
                if (task.type === "update-primitive" || task.type === "update-pointer") {
                    const address = Address.reconstruct(task.address)
                    state.touched.set(address.toString(), address)
                }
            })
            state.pending = !marked
            if (!state.pending) {echo(send)}
        }
        // a request the user did not just ask for, or a second modal, is answered as cancelled
        const refuse = (post: Link, message: FrameProtocol.FrameMessage): void => {
            switch (message.type) {
                case "select":
                    return post({type: "select-result", id: message.id, index: undefined})
                case "text-input":
                    return post({type: "text-input", id: message.id, accepted: false, value: ""})
                case "menu":
                    return post({type: "menu-closed", id: message.id})
                case "open-files":
                case "save-file":
                    return post({type: "files-result", id: message.id, files: [], name: "", error: "Not allowed", aborted: true})
                case "notifier-info":
                case "notifier-approve":
                    return post({type: "notifier-answer", id: message.id, approved: false})
                case "record-sample":
                    return post({type: "service-result", id: message.id, samples: [], error: undefined})
            }
        }
        const modals = (): int => state.dialogs + overlay.project.mapOr(project => project.modals, 0)
            + overlay.notifier.mapOr(notifier => notifier.size, 0)
        if (view?.kind === "import") {
            const idle = {since: performance.now()}
            const timer = setInterval(() => {
                const waiting = modals() + state.inputs + menus.size + overlay.project.mapOr(project => project.waiting, 0)
                if (waiting > 0) {
                    idle.since = performance.now()
                    return
                }
                const limit = overlay.project.mapOr(project => project.computing, 0) > 0 ? IMPORT_WORK_MS : IMPORT_IDLE_MS
                if (performance.now() - idle.since > limit) {reload(`the import did not finish in ${limit} ms`)}
            }, 1_000)
            lifecycle.own(Terminable.create(() => clearInterval(timer)))
        }
        const admits = (message: FrameProtocol.FrameMessage): boolean => {
            if (isDefined(view) && (message.type === "dialog" || message.type === "window")) {return false}
            if (GESTURE_TYPES.has(message.type) && !gesture()) {return false}
            if (((message.type === "sample-target" && message.action === "record") || message.type === "record-sample")
                && (view?.kind === "import" || !gesture())) {return false}
            if (MODAL_TYPES.has(message.type) && modals() > 0) {return false}
            return message.type !== "text-input" || state.inputs === 0
        }
        // a forwarded key only triggers the plugin's own shortcuts, the studio's transport and history, and the software
        // keyboard while it is open
        const isForwarded = (event: KeyboardEvent): boolean =>
            PluginShortcuts.of(box.name).mapOr(definitions => Object.values(definitions)
                .some(({shortcut}) => shortcut.matches(event)), false)
            || FORWARDED_SHORTCUTS.some(id => GlobalShortcuts[id].shortcut.matches(event))
            || (service.isSoftwareKeyboardVisible()
                && Object.values(SoftwareMIDIShortcuts).some(({shortcut}) => shortcut.matches(event)))
        // the keys that went down through this frame: their release always arrives, or a note would hang
        const heldKeys = new Set<string>()
        const receive = (send: Link, post: Link, message: unknown): void => {
            if (!isMessage(message)) {return}
            if (!admits(message)) {return refuse(post, message)}
            if (overlay.project.mapOr(project => project.receive(message), false)
                || overlay.notifier.mapOr(notifier => notifier.receive(message), false)) {return}
            switch (message.type) {
                case "transaction":
                    return applyTransaction(send, message)
                case "mark":
                    if (!state.pending) {return}
                    state.pending = false
                    editing.mark()
                    return echo(send)
                case "revert":
                    if (!state.pending) {return}
                    state.pending = false
                    draft.revertPending()
                    return echo(send)
                case "size":
                    if (view?.kind === "window") {return}
                    if (Number.isFinite(message.width)) {frame.style.width = `${Math.max(0, Math.min(4096, message.width))}px`}
                    if (isDefined(view) && Number.isFinite(message.height)) {
                        frame.style.height = `${Math.max(0, Math.min(4096, message.height))}px`
                    }
                    return
                case "dialog":
                    return openDialog(send, message)
                case "window":
                    return openWindow(message)
                case "view-buttons":
                    if (!Array.isArray(message.buttons)) {return}
                    return view?.buttons(message.buttons.slice(0, 8).filter(isRecord).map(({text: label, primary}, index) => ({
                        text: text(label, 64), primary: primary === true, action: () => send({type: "dialog-button", index})
                    })))
                case "view-output":
                    return view?.output(message.value)
                case "dialog-close":
                    return view?.close()
                case "error":
                    console.warn(`${box.name} in a frame:`, String(message.message).slice(0, 4096))
                    if (view?.kind === "import") {view.done?.({imported: false, error: String(message.message).slice(0, 4096)})}
                    return
                case "import-done":
                    if (view?.kind !== "import") {return}
                    return view.done?.({imported: message.imported === true,
                        error: typeof message.error === "string" ? message.error.slice(0, 4096) : undefined})
                case "restart":
                    return reload(`the frame lost its replica: ${String(message.message).slice(0, 4096)}`)
                case "ready":
                    frame.dataset.ready = "true"
                    return view?.ready?.(send)
                case "tooltip":
                    return showTooltip(message)
                case "tooltip-hide":
                    if (message.kind === "text") {Layers.get(frame).textTooltip.hide()}
                    if (message.kind === "value") {Layers.get(frame).valueTooltip.hide()}
                    return
                case "text-input":
                    return textInput(send, message)
                case "menu":
                    return openMenu(send, message)
                case "menu-close":
                    return menus.get(message.id)?.terminate()
                case "device-menu":
                    if (typeof message.id === "number") {Object.assign(deviceMenu, {id: message.id, first: message.first, last: message.last})}
                    return
                case "header":
                    headerButton.textContent = text(message.label, 64)
                    headerButton.classList.toggle("hidden", headerButton.textContent === "")
                    return
                case "preset-steps":
                    if (isDefined(host) && presetSteps.hidden) {
                        presetSteps.append(PluginPresetSteps({
                            lifecycle, project: service.project, presets: service.presets, adapter, box
                        }))
                        presetSteps.hidden = false
                    }
                    return
                case "notify":
                    RuntimeNotifier.notify({
                        message: text(message.message, 1024),
                        icon: typeof message.icon === "string" ? text(message.icon, 64) : undefined, origin: frame
                    })
                    return
                case "context-menu": {
                    const rect = frame.getBoundingClientRect()
                    overlay.context = Option.wrap({request: message, send})
                    frame.dispatchEvent(new MouseEvent("contextmenu", {
                        bubbles: true, cancelable: true, button: 2,
                        clientX: rect.left + finite(message.clientX), clientY: rect.top + finite(message.clientY)
                    }))
                    return
                }
                case "key": {
                    if (!isRecord(message.init) || (message.kind !== "keydown" && message.kind !== "keyup")) {return}
                    const {key, code, metaKey, ctrlKey, shiftKey, altKey, repeat} = message.init
                    const event = new KeyboardEvent(message.kind, {
                        key: text(key, 32), code: text(code, 32), metaKey: metaKey === true, ctrlKey: ctrlKey === true,
                        shiftKey: shiftKey === true, altKey: altKey === true, repeat: repeat === true
                    })
                    if (message.kind === "keyup" && heldKeys.delete(event.code)) {
                        globalThis.dispatchEvent(event)
                        return
                    }
                    if (frame.ownerDocument.activeElement !== frame || !navigator.userActivation.isActive || !isForwarded(event)) {return}
                    if (message.kind === "keydown") {heldKeys.add(event.code)}
                    globalThis.dispatchEvent(event)
                    return
                }
                case "wheel": {
                    if (!isRecord(message.init)) {return}
                    const {deltaX, deltaY, deltaMode, clientX, clientY, metaKey, ctrlKey, shiftKey, altKey} = message.init
                    const rect = frame.getBoundingClientRect()
                    frame.dispatchEvent(new WheelEvent("wheel", {
                        bubbles: true, cancelable: true, deltaX: finite(deltaX), deltaY: finite(deltaY), deltaMode: finite(deltaMode),
                        clientX: rect.left + finite(clientX), clientY: rect.top + finite(clientY), metaKey: metaKey === true,
                        ctrlKey: ctrlKey === true, shiftKey: shiftKey === true, altKey: altKey === true
                    }))
                    return
                }
            }
        }
        const connect = (): void => {
            connection.terminate()
            const target = frame.contentWindow
            if (!isDefined(target)) {return}
            delete frame.dataset.ready
            const generation = ++state.generation
            const channel = new MessageChannel()
            // this connection's port, an answer arriving after it closed is dropped
            const link = {open: false}
            const post = (message: FrameProtocol.HostMessage): void => {if (link.open) {channel.port1.postMessage(message)}}
            const send = (message: FrameProtocol.HostMessage): void => {
                if (link.open && GRANTING_TYPES.has(message.type)) {state.grantedAt = performance.now()}
                post(message)
            }
            channel.port1.onmessage = event => {
                const received = tryCatch(() => receive(send, post, event.data))
                if (received.status === "failure") {reload(`a message failed: ${String(received.error)}`)}
            }
            connection.own(Terminable.create(() => {
                overlay.project = Option.None
                overlay.notifier = Option.None
                Object.assign(deviceMenu, {id: -1, first: [], last: []})
                headerButton.classList.add("hidden")
                menus.forEach(menu => menu.terminate())
                if (state.pending) {
                    state.pending = false
                    editing.mark()
                }
                state.touched.clear()
                post({type: "terminate"})
                link.open = false
                channel.port1.close()
                state.send = EmptyProcedure
            }))
            const parent = getComputedStyle(wrapper)
            const inherited = INHERITED.map(name => `${name}: ${parent.getPropertyValue(name)};`).join(" ")
            FontBytes.load().catch(error => {
                console.warn("Fonts for plugin frames could not load", error)
                return []
            }).then(fonts => {
                if (generation !== state.generation) {return}
                state.members = members()
                const updates: Array<FrameTasks[number]> = []
                connection.ownAll(
                    graph.subscribeToAllUpdatesImmediate({
                        onUpdate: update => {if (!state.applying) {updates.push(UpdateTasks.of<Record<string, unknown>>(update))}}
                    }),
                    graph.subscribeTransaction({
                        onBeginTransaction: () => Arrays.clear(updates),
                        onEndTransaction: (rolledBack: boolean) => {
                            const before = state.members
                            state.members = members()
                            const forward = rolledBack ? [] : updates.filter(task => {
                                switch (task.type) {
                                    case "new":
                                        return PluginFrameEdits.isMember(state.members, task.uuid)
                                    case "delete":
                                        return PluginFrameEdits.isMember(before, task.uuid)
                                    default:
                                        return PluginFrameEdits.isMember(state.members, task.address[0])
                                            || PluginFrameEdits.isMember(before, task.address[0])
                                }
                            })
                            Arrays.clear(updates)
                            if (forward.length === 0) {return}
                            overlay.project.ifSome(project => project.sendAudioFiles())
                            send({type: "updates", tasks: PluginFrameNames.departing(forward)})
                        }
                    }),
                    ...parameters.map(parameter => {
                        const key = keyOf(parameter)
                        const counts = new Map<ControlSource, number>()
                        sourcesOf.set(key, counts)
                        const update = (source: ControlSource, delta: number): void => {
                            const count = (counts.get(source) ?? 0) + delta
                            if (count > 0) {counts.set(source, count)} else {counts.delete(source)}
                            send({type: "sources", key, sources: sourceList(key)})
                        }
                        return Terminable.many(
                            parameter.subscribe(() => send({type: "controlled", key, value: parameter.getControlledUnitValue()})),
                            parameter.catchupAndSubscribeControlSources({
                                onControlSourceAdd: source => update(source, 1),
                                onControlSourceRemove: source => update(source, -1)
                            }))
                    })
                )
                const ordered = [box, ...Array.from(state.members).filter(member => member !== box)]
                const schemas = [box.schema, ...ownTypes.map(name => SchemaRegistry.find(name).unwrap(`${name} is not registered`))]
                    .map(PluginFrameNames.schema)
                target.postMessage("connect", "*", [channel.port2])
                link.open = true
                state.send = send
                send({
                    type: "init", editor, schemas, ownTypes: ownTypes.map(PluginBoxNames.plainOf), device: box.address.uuid,
                    tasks: ordered.map(member => ({
                        type: "new", name: PluginBoxNames.plainOf(member.name), uuid: member.address.uuid, buffer: member.toArrayBuffer()
                    })),
                    controlled: parameters.map(parameter => ({key: keyOf(parameter), value: parameter.getControlledUnitValue()})),
                    sources: parameters.map(parameter => ({key: keyOf(parameter), sources: sourceList(keyOf(parameter))})),
                    sampleRate: service.audioContext.sampleRate, development: PluginEditorContexts.isDevelopment(),
                    fontFamily: String(Fonts.Rubik["font-family"]), fonts, inherited,
                    shortcuts: PluginShortcuts.of(box.name).mapOr(definitions => Object.entries(definitions)
                        .map(([id, {shortcut}]) => ({id, shortcut: shortcut.toJSON()})), []),
                    view: isDefined(view) ? {kind: view.kind, name: view.name, input: view.input} : undefined
                })
                overlay.project = Option.wrap(connection.own(new PluginFrameProject({
                    service, adapter, box, send, members: () => state.members
                })))
                overlay.notifier = Option.wrap(connection.own(new PluginFrameNotifier(send, frame)))
                connection.own(StudioPreferences.catchupAndSubscribe(enabled => send({type: "wheel-controls", enabled}),
                    "pointer", "modifying-controls-wheel"))
            })
        }
        // only a load of our own srcdoc gets the port, anything the frame navigated to is replaced by it
        const onLoad = (): void => {
            if (!state.expected) {return reload("the frame navigated away")}
            state.expected = false
            connect()
        }
        lifecycle.ownAll(
            Terminable.create(() => state.generation++),
            Events.subscribe(frame, "load", onLoad),
            // a right click in the frame collects the frame's sections first, then the studio's menus around it
            ContextMenu.subscribe(frame, collector => overlay.context.ifSome(({request: {id, sections, exclusive}, send}) => {
                overlay.context = Option.None
                if (exclusive === true) {collector.stopPropagation()}
                if (!Array.isArray(sections)) {return}
                sections.slice(0, 16).forEach(section => collector.addItems(...itemsOf(send, id, section)))
            })),
            Terminable.create(() => {
                Layers.get(frame).textTooltip.forceHide()
                Layers.get(frame).valueTooltip.forceHide()
            }))
        // the frame enters the page with its srcdoc, an empty frame would load about:blank and connect to it
        const generation = state.generation
        Promises.tryCatch(runtimeSource()).then(result => {
            if (generation !== state.generation) {return}
            if (result.status === "rejected") {
                console.warn(`${box.name} in a frame: the frame runtime did not load`, result.error)
                wrapper.appendChild(<div className="failed">This editor could not load. Open it again when you are online.</div>)
                return
            }
            page.srcdoc = buildSrcdoc(result.value)
            frame.srcdoc = page.srcdoc
            wrapper.appendChild(frame)
        })
        return wrapper
    }
}
