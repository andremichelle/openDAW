import css from "./PluginFrames.sass?inline"
import headerCss from "./PluginFrameHeader.sass?inline"
import rootCss from "./PluginFrameRoot.sass?inline"
import runtimeSource from "@opendaw/plugin-frame/runtime?raw"
import {
    Arrays, ControlSource, EmptyExec, EmptyProcedure, Exec, int, isDefined, JSONValue, Lifecycle, Nullable, Option, Optional,
    Procedure, RuntimeNotifier, Terminable, Terminator, tryCatch, UUID
} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {AnimationFrame, Events, Html} from "@opendaw/lib-dom"
import {
    Address, AddressLayout, applyUpdateTasks, Box, DeviceSchemaBox, PointerField, PrimitiveField, PrimitiveType, SchemaRegistry,
    UpdateTasks
} from "@opendaw/lib-box"
import {
    AutomatableParameterFieldAdapter, PluginBoxes, PluginDeviceAdapter, PluginDevices, PluginEditorContext, Sample
} from "@opendaw/studio-adapters"
import {AudioFileBox} from "@opendaw/studio-boxes"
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
import {PluginShortcuts} from "@/ui/devices/PluginShortcuts"
import {PluginEditorMenus} from "@/ui/devices/PluginEditorMenus"
import {PluginFrameProject} from "@/ui/devices/PluginFrameProject"
import {PluginServices} from "@/ui/devices/PluginServices"
import {PluginDialogs} from "@/ui/devices/PluginDialogs"
import {PluginFrameNotifier} from "@/ui/devices/PluginFrameNotifier"
import {PluginEditorContexts} from "@/ui/devices/PluginEditorContexts"
import {IconLibrary} from "@/ui/IconLibrary"
import {PluginWindows} from "@/ui/devices/PluginWindows"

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
}

type Parameter = AutomatableParameterFieldAdapter<number> | AutomatableParameterFieldAdapter<boolean>
type ContextRequest = Extract<FrameProtocol.FrameMessage, { type: "context-menu" }>

const isBooleanParameter = (parameter: Parameter): parameter is AutomatableParameterFieldAdapter<boolean> =>
    typeof parameter.getValue() === "boolean"

// A plugin's editor in a sandboxed frame (plans/opendaw-plugin-ui.md, section 9.1): the studio keeps the frame's
// replica of the plugin's boxes up to date, checks and applies its edits and pushes the controlled values
export namespace PluginFrames {
    const CSP = "default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline'; img-src data: blob:"
    const MAX_TASKS = 4096
    const MAX_STRING = 65536
    const INHERITED = ["font-family", "font-size", "font-weight", "color", "line-height", "letter-spacing"]

    const MAX_MENU_ENTRIES = 256
    const MAX_MENU_DEPTH = 8

    const text = (value: unknown, max: int): string => typeof value === "string" ? value.slice(0, max) : ""
    const finite = (value: unknown): number => typeof value === "number" && Number.isFinite(value) ? value : 0
    const isColorName = (name: unknown): name is keyof typeof Colors => typeof name === "string" && Object.hasOwn(Colors, name)
    const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && isDefined(value)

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

    const buildSrcdoc = (): string => `<!doctype html>
<html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}">
<style>${inlineStyle(studioStyles())}</style></head>
<body>${iconSprite()}<script>${inlineScript(runtimeSource)}</script></body></html>`

    const isTasks = (value: unknown): value is FrameTasks => Array.isArray(value)

    const isMessage = (value: unknown): value is FrameProtocol.FrameMessage =>
        typeof value === "object" && isDefined(value) && typeof Reflect.get(value, "type") === "string"

    const validValue = (type: PrimitiveType, value: unknown): boolean => {
        switch (type) {
            case PrimitiveType.Boolean:
                return typeof value === "boolean"
            case PrimitiveType.Int32:
                return typeof value === "number" && Number.isInteger(value)
            case PrimitiveType.Float32:
                return typeof value === "number" && Number.isFinite(value)
            case PrimitiveType.String:
                return typeof value === "string" && value.length <= MAX_STRING
            default:
                return false
        }
    }

    export const create = (construct: Construct): HTMLElement => {
        const {lifecycle, service, adapter, box, ownTypes, editor, host, view} = construct
        const {project: {editing, midiLearning}} = service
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
        const isMember = (set: ReadonlySet<Box>, uuid: UUID.Bytes): boolean =>
            Array.from(set).some(member => UUID.equals(member.address.uuid, uuid))
        const frame: HTMLIFrameElement = (<iframe sandbox="allow-scripts"/>)
        const wrapper: HTMLElement = (<div className={Html.buildClassList(className, view?.kind === "window" && "window")}>{frame}</div>)
        const srcdoc = buildSrcdoc()
        const connection = lifecycle.own(new Terminator())
        const state: {
            port: Nullable<MessagePort>, members: ReadonlySet<Box>, applying: boolean, expected: boolean, generation: number,
            samples: ReadonlyArray<Sample>
        } = {port: null, members: members(), applying: false, expected: true, generation: 0, samples: []}
        const send = (message: FrameProtocol.HostMessage): void => state.port?.postMessage(message)
        const shortcutOf = (id: string): Optional<ReadonlyArray<string>> =>
            PluginShortcuts.of(box.name).mapOr(definitions => definitions[id]?.shortcut.format(), undefined)
        const menus = new Map<int, Menu>()
        const overlay: { context: Option<ContextRequest>, project: Option<PluginFrameProject>, notifier: Option<PluginFrameNotifier> } =
            {context: Option.None, project: Option.None, notifier: Option.None}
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
        const entriesOf = (id: int, list: unknown, depth: int): ReadonlyArray<PluginEditorContext.MenuEntry> =>
            !Array.isArray(list) || depth > MAX_MENU_DEPTH ? []
                : list.slice(0, MAX_MENU_ENTRIES).filter(isRecord).map(({label, checked, selectable, separatorBefore, shortcut, icon, header, children, action}) => ({
                    label: text(label, 256), checked: checked === true, selectable: selectable !== false,
                    separatorBefore: separatorBefore === true, shortcut: typeof shortcut === "string" ? shortcut : undefined,
                    icon: typeof icon === "string" ? icon.slice(0, 64) : undefined,
                    header: isRecord(header) && isColorName(header.color) ? {icon: text(header.icon, 64), color: header.color} : undefined,
                    children: Array.isArray(children) ? () => entriesOf(id, children, depth + 1) : undefined,
                    action: typeof action === "number" ? () => send({type: "menu-action", id, action}) : undefined
                }))
        const itemsOf = (id: int, section: unknown): ReadonlyArray<MenuItem> => {
            if (!isRecord(section)) {return []}
            if (section.type === "entries") {
                return entriesOf(id, section.entries, 0).map(entry => PluginEditorMenus.itemOf(entry, shortcutOf))
            }
            if (section.type !== "parameter") {return []}
            const tracks = adapter.audioUnitBoxAdapter().tracks
            return Option.wrap(parameters.find(parameter => keyOf(parameter) === section.key)).mapOr(parameter =>
                isBooleanParameter(parameter)
                    ? parameterContextItems(editing, midiLearning, tracks, parameter)
                    : parameterContextItems(editing, midiLearning, tracks, parameter), [])
        }
        const openMenu = (id: int, x: unknown, y: unknown, entries: unknown): void => {
            if (menus.has(id)) {return}
            const rect = frame.getBoundingClientRect()
            const menu = Menu.create(PluginEditorMenus.rootOf(() => entriesOf(id, entries, 0), shortcutOf))
            menu.moveTo(rect.left + finite(x), rect.top + finite(y) + Menu.Padding)
            menu.attach(Layers.get(frame).flyout)
            menus.set(id, menu)
            menu.own(Terminable.create(() => {
                menus.delete(id)
                send({type: "menu-closed", id})
            }))
            menu.own(AnimationFrame.add(() => {if (!frame.isConnected) {menu.terminate()}}))
        }
        const textInput = ({id, x, y, value, unit, numeric}: Extract<FrameProtocol.FrameMessage, { type: "text-input" }>): void => {
            const rect = frame.getBoundingClientRect()
            const resolvers = Promise.withResolvers<string>()
            resolvers.promise.then(
                typed => send({type: "text-input", id, accepted: true, value: typed}),
                () => send({type: "text-input", id, accepted: false, value: ""}))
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
        if (isDefined(host)) {
            host.ui.deviceMenu(() => entriesOf(deviceMenu.id, deviceMenu.first, 0))
            host.ui.deviceMenu(() => entriesOf(deviceMenu.id, deviceMenu.last, 0), {last: true})
            lifecycle.own(Events.subscribe(headerButton, "click", () => send({type: "header-click"})))
            host.ui.header(headerButton)
        }
        // the frame of a dialog or window the frame opens, built from an export of the same editor module
        const viewOf = (scope: Terminator, kind: "dialog" | "window", name: string, input: JSONValue,
                        hooks: Omit<View, "kind" | "name" | "input">): HTMLElement =>
            create({...construct, lifecycle: scope, host: undefined, view: {kind, name, input, ...hooks}})
        const openDialog = ({id, name, headline, icon, growWidth, input}: Extract<FrameProtocol.FrameMessage, { type: "dialog" }>): void => {
            if (typeof name !== "string") {return}
            const scope = connection.own(new Terminator())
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
        const openWindow = ({name, title, icon, width, height}: Extract<FrameProtocol.FrameMessage, { type: "window" }>): void => {
            if (typeof name !== "string") {return}
            const size = (value: unknown): int => Math.max(64, Math.min(4096, Math.round(finite(value))))
            PluginWindows.open(service, box, {title: text(title, 256), icon: text(icon, 64), width: size(width), height: size(height)},
                session => viewOf(session, "window", name.slice(0, 256), null, {buttons: EmptyProcedure, output: EmptyProcedure, close: EmptyExec}))
        }
        const sourcesOf = new Map<string, Map<ControlSource, number>>()
        const sourceList = (key: string): ReadonlyArray<ControlSource> => Array.from(sourcesOf.get(key)?.keys() ?? [])
        const reload = (reason: string): void => {
            console.warn(`${box.name} in a frame: ${reason}, the frame starts again`)
            connection.terminate()
            state.generation++
            state.expected = true
            frame.srcdoc = srcdoc
        }
        // a frame's edit touches only the plugin's boxes, existing fields with values of their type
        // an audio file pointer may refer to a project's audio file or one the edit uses
        const audioFile = (address: AddressLayout, target: AddressLayout): boolean => target[1].length === 0
            && graph.findVertex(Address.reconstruct(address)).mapOr(vertex => vertex instanceof PointerField
                && PluginDevices.isAudioFile(vertex), false)
            && (graph.findBox(target[0]).mapOr(found => found instanceof AudioFileBox, false)
                || state.samples.some(sample => sample.uuid === UUID.toString(target[0])))
        const validate = (tasks: FrameTasks): boolean => {
            const added: Array<UUID.Bytes> = []
            const known = (uuid: UUID.Bytes): boolean => isMember(state.members, uuid) || added.some(each => UUID.equals(each, uuid))
            return tasks.length <= MAX_TASKS && tasks.every(task => {
                switch (task.type) {
                    case "new":
                        if (!ownTypes.includes(String(task.name)) || graph.findBox(task.uuid).nonEmpty()) {return false}
                        added.push(task.uuid)
                        return true
                    case "update-primitive": {
                        if (!known(task.address[0]) || !validValue(task.primitiveType, task.value)) {return false}
                        return graph.findVertex(Address.reconstruct(task.address)).mapOr(vertex =>
                            vertex instanceof PrimitiveField && vertex.type === task.primitiveType, true)
                    }
                    case "update-pointer": {
                        const {address, target} = task
                        return known(address[0]) && (!isDefined(target) || known(target[0]) || audioFile(address, target)
                            || overlay.project.mapOr(project => project.offers(Address.reconstruct(address), Address.reconstruct(target)), false))
                    }
                    case "delete":
                        return isMember(state.members, task.uuid) && !UUID.equals(task.uuid, box.address.uuid)
                    default:
                        return false
                }
            })
        }
        const applyTransaction = ({tasks, mark, positions, samples, releases}: FrameProtocol.Transaction): void => {
            const used = Array.isArray(samples) ? samples.slice(0, MAX_TASKS).flatMap(sample => {
                const parsed = Sample.safeParse(sample)
                return parsed.success ? [parsed.data] : []
            }) : []
            const released = Array.isArray(releases) ? releases.filter(uuid => typeof uuid === "string" && UUID.validateString(uuid)) : []
            state.samples = used
            const valid = isTasks(tasks) && validate(tasks)
            state.samples = []
            if (!valid) {return reload("an edit was refused")}
            const positionOf = (key: string): Option<number> =>
                Option.wrap(positions.find(entry => entry.key === key)).map(({position}) => position)
            state.applying = true
            const result = tryCatch(() => editing.modify(() => {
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
                released.forEach(uuid => PluginBoxes.releaseSample(graph, uuid))
            }, mark))
            state.applying = false
            if (result.status === "failure") {reload(`an edit failed: ${String(result.error)}`)}
        }
        const receive = (message: unknown): void => {
            if (!isMessage(message) || overlay.project.mapOr(project => project.receive(message), false)
                || overlay.notifier.mapOr(notifier => notifier.receive(message), false)) {return}
            switch (message.type) {
                case "transaction":
                    return applyTransaction(message)
                case "mark":
                    return editing.mark()
                case "revert":
                    return editing.revertPending()
                case "size":
                    if (view?.kind === "window") {return}
                    if (Number.isFinite(message.width)) {frame.style.width = `${Math.max(0, Math.min(4096, message.width))}px`}
                    if (isDefined(view) && Number.isFinite(message.height)) {
                        frame.style.height = `${Math.max(0, Math.min(4096, message.height))}px`
                    }
                    return
                case "dialog":
                    return openDialog(message)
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
                    return
                case "ready":
                    frame.dataset.ready = "true"
                    return
                case "tooltip":
                    return showTooltip(message)
                case "tooltip-hide":
                    if (message.kind === "text") {Layers.get(frame).textTooltip.hide()}
                    if (message.kind === "value") {Layers.get(frame).valueTooltip.hide()}
                    return
                case "text-input":
                    return textInput(message)
                case "menu":
                    return openMenu(message.id, message.x, message.y, message.entries)
                case "menu-close":
                    return menus.get(message.id)?.terminate()
                case "device-menu":
                    if (typeof message.id === "number") {Object.assign(deviceMenu, {id: message.id, first: message.first, last: message.last})}
                    return
                case "header":
                    headerButton.textContent = text(message.label, 64)
                    headerButton.classList.toggle("hidden", headerButton.textContent === "")
                    return
                case "notify":
                    RuntimeNotifier.notify({
                        message: text(message.message, 1024),
                        icon: typeof message.icon === "string" ? text(message.icon, 64) : undefined, origin: frame
                    })
                    return
                case "context-menu": {
                    const rect = frame.getBoundingClientRect()
                    overlay.context = Option.wrap(message)
                    frame.dispatchEvent(new MouseEvent("contextmenu", {
                        bubbles: true, cancelable: true, button: 2,
                        clientX: rect.left + finite(message.clientX), clientY: rect.top + finite(message.clientY)
                    }))
                    return
                }
                case "key": {
                    if (frame.ownerDocument.activeElement !== frame || !isRecord(message.init)) {return}
                    if (message.kind !== "keydown" && message.kind !== "keyup") {return}
                    const {key, code, metaKey, ctrlKey, shiftKey, altKey, repeat} = message.init
                    globalThis.dispatchEvent(new KeyboardEvent(message.kind, {
                        key: text(key, 32), code: text(code, 32), metaKey: metaKey === true, ctrlKey: ctrlKey === true,
                        shiftKey: shiftKey === true, altKey: altKey === true, repeat: repeat === true
                    }))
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
            channel.port1.onmessage = event => receive(event.data)
            connection.own(Terminable.create(() => {
                overlay.project = Option.None
                overlay.notifier = Option.None
                Object.assign(deviceMenu, {id: -1, first: [], last: []})
                headerButton.classList.add("hidden")
                menus.forEach(menu => menu.terminate())
                send({type: "terminate"})
                channel.port1.close()
                state.port = null
            }))
            const parent = getComputedStyle(wrapper)
            const inherited = INHERITED.map(name => `${name}: ${parent.getPropertyValue(name)};`).join(" ")
            FontBytes.load().catch(() => []).then(fonts => {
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
                                        return isMember(state.members, task.uuid)
                                    case "delete":
                                        return isMember(before, task.uuid)
                                    default:
                                        return isMember(state.members, task.address[0]) || isMember(before, task.address[0])
                                }
                            })
                            Arrays.clear(updates)
                            if (forward.length === 0) {return}
                            overlay.project.ifSome(project => project.sendAudioFiles())
                            send({type: "updates", tasks: forward})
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
                target.postMessage("connect", "*", [channel.port2])
                state.port = channel.port1
                send({
                    type: "init", editor, schemas, ownTypes, device: box.address.uuid,
                    tasks: ordered.map(member => ({type: "new", name: member.name, uuid: member.address.uuid, buffer: member.toArrayBuffer()})),
                    controlled: parameters.map(parameter => ({key: keyOf(parameter), value: parameter.getControlledUnitValue()})),
                    sources: parameters.map(parameter => ({key: keyOf(parameter), sources: sourceList(keyOf(parameter))})),
                    sampleRate: service.audioContext.sampleRate, development: PluginEditorContexts.isDevelopment(),
                    fontFamily: String(Fonts.Rubik["font-family"]), fonts, inherited,
                    shortcuts: PluginShortcuts.of(box.name).mapOr(definitions => Object.entries(definitions)
                        .map(([id, {shortcut}]) => ({id, shortcut: shortcut.toJSON()})), []),
                    view: isDefined(view) ? {kind: view.kind, name: view.name, input: view.input} : undefined
                })
                overlay.project = Option.wrap(connection.own(new PluginFrameProject({service, adapter, box, send, members: () => state.members})))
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
            Events.subscribe(frame, "load", onLoad),
            // a right click in the frame collects the frame's sections first, then the studio's menus around it
            ContextMenu.subscribe(frame, collector => overlay.context.ifSome(({id, sections, exclusive}) => {
                overlay.context = Option.None
                if (exclusive === true) {collector.stopPropagation()}
                if (Array.isArray(sections)) {sections.slice(0, 16).forEach(section => collector.addItems(...itemsOf(id, section)))}
            })),
            Terminable.create(() => {
                Layers.get(frame).textTooltip.forceHide()
                Layers.get(frame).valueTooltip.forceHide()
            }))
        frame.srcdoc = srcdoc
        return wrapper
    }
}
