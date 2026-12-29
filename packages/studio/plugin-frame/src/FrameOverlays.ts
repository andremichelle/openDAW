import {
    DefaultObservableValue, Errors, Exec, Func, getOrProvide, int, isDefined, Option, Procedure, Provider, Subscription, Terminable,
    Terminator, tryCatch
} from "@opendaw/lib-std"
import {AnimationFrame, Events} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {UiHost} from "@opendaw/plugin-ui"
import {FrameProtocol} from "./FrameProtocol"

type MenuEntry = PluginEditorContext.MenuEntry
type Client = { readonly clientX: number, readonly clientY: number }
type Section = { readonly type: "entries", readonly entries: ReadonlyArray<MenuEntry> } | { readonly type: "parameter", readonly key: string }
type ContextSource = { readonly element: Element, readonly collect: Func<Client, Section>, readonly exclusive: boolean }
type DeviceMenu = { readonly entries: Provider<ReadonlyArray<MenuEntry>>, readonly last: boolean }

// tooltips, the text input and menus travel as data and the studio draws them
export class FrameOverlays {
    static readonly #MAX_DEPTH = 8

    readonly #send: Procedure<FrameProtocol.FrameMessage>
    readonly #terminator: Terminator
    readonly #inputs: Map<int, PromiseWithResolvers<string>>
    readonly #actions: Map<int, ReadonlyArray<Exec>>
    readonly #closed: Map<int, Exec>
    readonly #contexts: Array<ContextSource>
    readonly #deviceMenus: Array<DeviceMenu>
    readonly #header: { element: Option<HTMLElement> }
    readonly #wheelControls: DefaultObservableValue<boolean>
    readonly #ids: { next: int, context: int, closed: int }
    readonly #deviceMenuSent: { readonly id: int, json: string, failed: boolean }

    constructor(send: Procedure<FrameProtocol.FrameMessage>) {
        this.#send = send
        this.#terminator = new Terminator()
        this.#inputs = new Map()
        this.#actions = new Map()
        this.#closed = new Map()
        this.#contexts = []
        this.#deviceMenus = []
        this.#header = {element: Option.None}
        this.#wheelControls = new DefaultObservableValue(false)
        this.#ids = {next: 0, context: -1, closed: -1}
        this.#deviceMenuSent = {id: this.#ids.next++, json: "", failed: false}
        this.#terminator.ownAll(this.#forwardKeys(), this.#forwardWheel(), this.#listenToContextMenu(),
            Events.subscribe(globalThis, "pointerout", (event: PointerEvent) => {if (!isDefined(event.relatedTarget)) {this.syncDeviceMenu()}}))
    }

    get host(): UiHost {
        return {
            tooltip: (element, provider) => this.#tooltip(element, ["pointerdown", "pointerover"], () => {
                const {text, clientX, clientY} = provider()
                return {kind: "text", text: getOrProvide(text), clientX, clientY}
            }),
            valueTooltip: (element, provider) => this.#tooltip(element, ["pointerdown", "pointerenter"], () => {
                const {value, unit, clientX, clientY} = provider()
                return {kind: "value", value, unit, clientX, clientY}
            }),
            textInput: (_element, {position: {x, y}, value, unit, numeric, resolvers}) => {
                const id = this.#ids.next++
                this.#inputs.set(id, resolvers)
                this.#send({type: "text-input", id, x, y, value, unit: unit ?? "", numeric: numeric === true})
            },
            subscribeWheelControls: observer => this.#wheelControls.catchupAndSubscribe(owner => observer(owner.getValue()))
        }
    }

    // a press on `element` opens the menu of `entries` below it and marks it active, another press closes it
    menuToggle(element: HTMLElement, entries: Provider<ReadonlyArray<MenuEntry>>): Subscription {
        const state: { open: Option<int>, touchDown: boolean } = {open: Option.None, touchDown: false}
        const toggle = (): void => {
            if (state.open.nonEmpty()) {
                this.#send({type: "menu-close", id: state.open.unwrap()})
                return
            }
            element.classList.add("active")
            state.open = Option.wrap(this.openMenu(element, entries(), () => {
                element.classList.remove("active")
                state.open = Option.None
            }))
        }
        return Terminable.many(
            Events.subscribe(element, "pointerdown", (event: PointerEvent) => {
                state.touchDown = event.pointerType === "touch"
                if (state.touchDown || event.ctrlKey) {return}
                event.stopPropagation()
                toggle()
            }),
            Events.subscribe(element, "click", (event: MouseEvent) => {
                if (!state.touchDown) {return}
                state.touchDown = false
                event.stopPropagation()
                toggle()
            }),
            Terminable.create(() => state.open.ifSome(id => this.#send({type: "menu-close", id}))))
    }

    // the menu of `entries` below `anchor`, `closed` runs when the studio closed it
    openMenu(anchor: Element, entries: ReadonlyArray<MenuEntry>, closed?: Exec): int {
        const id = this.#ids.next++
        const actions: Array<Exec> = []
        const {left, bottom} = anchor.getBoundingClientRect()
        this.#actions.set(id, actions)
        if (isDefined(closed)) {this.#closed.set(id, closed)}
        this.#send({type: "menu", id, x: left, y: bottom, entries: this.#dataOf(entries, actions, 0)})
        return id
    }

    // `exclusive` keeps the menus around the element out
    contextMenu(element: Element, collect: Func<Client, Section>, exclusive: boolean = false): Subscription {
        const source: ContextSource = {element, collect, exclusive}
        this.#contexts.push(source)
        return Terminable.create(() => {
            const index = this.#contexts.indexOf(source)
            if (index >= 0) {this.#contexts.splice(index, 1)}
        })
    }

    // the entries join the device menu, before the studio's own unless `last`
    deviceMenu(entries: Provider<ReadonlyArray<MenuEntry>>, last: boolean): void {this.#deviceMenus.push({entries, last})}

    // the studio builds the device menu when it opens, so the frame sends the entries after every change, a failure keeps what was sent last
    syncDeviceMenu(): void {
        if (this.#deviceMenus.length === 0) {return}
        const actions: Array<Exec> = []
        const dataOf = (last: boolean) => this.#dataOf(this.#deviceMenus
            .filter(menu => menu.last === last).flatMap(({entries}) => entries()), actions, 0)
        const result = tryCatch(() => [dataOf(false), dataOf(true)] as const)
        const sent = this.#deviceMenuSent
        if (result.status === "failure") {
            const {error} = result
            if (!sent.failed) {this.#send({type: "error", message: String(error instanceof Error ? error.stack ?? error.message : error)})}
            sent.failed = true
            return
        }
        sent.failed = false
        const [first, last] = result.value
        this.#actions.set(sent.id, actions)
        const json = JSON.stringify([first, last])
        if (json === sent.json) {return}
        sent.json = json
        this.#send({type: "device-menu", id: sent.id, first, last})
    }

    // the studio draws a button with the element's text in the device's header, its click clicks the element
    header(element: HTMLElement): void {
        this.#header.element = Option.wrap(element)
        this.#send({type: "header", label: (element.textContent ?? "").trim()})
    }

    floatingInput(anchor: Element, value: string, options?: {
        readonly unit?: string, readonly numeric?: boolean, readonly at?: Client
    }): Promise<string> {
        const resolvers = Promise.withResolvers<string>()
        const rect = anchor.getBoundingClientRect()
        const at = options?.at
        this.host.textInput(anchor, {
            position: isDefined(at) ? {x: at.clientX, y: at.clientY} : {x: rect.left, y: rect.top + (rect.height >> 1)},
            value, unit: options?.unit, numeric: options?.numeric, resolvers
        })
        return resolvers.promise
    }

    // answers the studio's replies, false for any other message
    receive(message: FrameProtocol.HostMessage): boolean {
        switch (message.type) {
            case "text-input": {
                const resolvers = this.#inputs.get(message.id)
                this.#inputs.delete(message.id)
                if (message.accepted) {resolvers?.resolve(message.value)} else {resolvers?.reject(Errors.AbortError)}
                return true
            }
            case "menu-action":
                this.#actions.get(message.id)?.at(message.action)?.()
                return true
            case "menu-closed":
                // the studio closes a menu before it triggers the chosen entry, the last closed menu keeps its actions
                if (this.#ids.closed !== this.#ids.context) {this.#actions.delete(this.#ids.closed)}
                this.#ids.closed = message.id
                this.#closed.get(message.id)?.()
                this.#closed.delete(message.id)
                return true
            case "header-click":
                this.#header.element.ifSome(element => {
                    const target = element.querySelector("input, button")
                    if (target instanceof HTMLElement) {target.click()} else {element.click()}
                })
                return true
            case "wheel-controls":
                this.#wheelControls.setValue(message.enabled)
                return true
            default:
                return false
        }
    }

    terminate(): void {this.#terminator.terminate()}

    #dataOf(entries: ReadonlyArray<MenuEntry>, actions: Array<Exec>, depth: int): ReadonlyArray<FrameProtocol.MenuData> {
        return entries.map(({label, checked, selectable, separatorBefore, shortcut, icon, header, children, action}) => ({
            label, checked, selectable, separatorBefore, shortcut, icon, header,
            children: isDefined(children) && depth < FrameOverlays.#MAX_DEPTH ? this.#dataOf(children(), actions, depth + 1) : undefined,
            action: isDefined(action) ? actions.push(action) - 1 : undefined
        }))
    }

    // shown while the pointer is over `element`, the studio follows the provider's changes
    #tooltip(element: Element, showOn: ReadonlyArray<"pointerdown" | "pointerover" | "pointerenter">,
             provider: Provider<FrameProtocol.Tooltip>): Terminable {
        const running = new Terminator()
        const shown: { kind: Option<FrameProtocol.Tooltip["kind"]> } = {kind: Option.None}
        const show = (): void => {
            running.terminate()
            const first = provider()
            const last = {json: JSON.stringify(first)}
            shown.kind = Option.wrap(first.kind)
            this.#send({type: "tooltip", phase: "show", tooltip: first})
            running.ownAll(
                AnimationFrame.add(() => {
                    const tooltip = provider()
                    const json = JSON.stringify(tooltip)
                    if (json === last.json) {return}
                    last.json = json
                    this.#send({type: "tooltip", phase: "update", tooltip})
                }),
                Events.subscribe(element, "pointerleave", () => {
                    running.terminate()
                    shown.kind = Option.None
                    this.#send({type: "tooltip-hide", kind: first.kind})
                }, {once: true}))
        }
        return Terminable.many(
            ...showOn.map(type => Events.subscribe(element, type, show, {capture: type !== "pointerenter"})),
            running,
            Terminable.create(() => shown.kind.ifSome(kind => this.#send({type: "tooltip-hide", kind}))))
    }

    #forwardKeys(): Terminable {
        // the keys whose press went to the studio, their release goes there too whatever the plugin does with it
        const sent = new Set<string>()
        return Terminable.many(...(["keydown", "keyup"] as const).map(kind => Events.subscribe(globalThis, kind, (event: KeyboardEvent) => {
            const target = event.target
            const editable = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement
                || (target instanceof HTMLElement && target.isContentEditable)
            const isRelease = kind === "keyup" && sent.delete(event.code)
            if (!event.isTrusted || (!isRelease && (event.defaultPrevented || editable))) {return}
            // the plugin took the press, so it keeps the key while it is held
            if (event.repeat && !sent.has(event.code)) {return}
            if (kind === "keydown") {sent.add(event.code)}
            if (event.metaKey || event.ctrlKey) {event.preventDefault()}
            const {key, code, metaKey, ctrlKey, shiftKey, altKey, repeat} = event
            this.#send({type: "key", kind, init: {key, code, metaKey, ctrlKey, shiftKey, altKey, repeat}})
        })))
    }

    #forwardWheel(): Terminable {
        return Events.subscribe(globalThis, "wheel", (event: WheelEvent) => {
            if (!event.isTrusted || event.defaultPrevented) {return}
            const {deltaX, deltaY, deltaMode, clientX, clientY, metaKey, ctrlKey, shiftKey, altKey} = event
            this.#send({type: "wheel", init: {deltaX, deltaY, deltaMode, clientX, clientY, metaKey, ctrlKey, shiftKey, altKey}})
        })
    }

    // the sources around the clicked element, innermost first, up to an exclusive one
    #listenToContextMenu(): Terminable {
        return Events.subscribe(globalThis, "contextmenu", (event: MouseEvent) => {
            event.preventDefault()
            const target = event.target
            if (!(target instanceof Node)) {return}
            const around = this.#contexts.filter(({element}) => element.contains(target))
                .sort((outer, inner) => outer.element.contains(inner.element) ? 1 : inner.element.contains(outer.element) ? -1 : 0)
            const until = around.findIndex(({exclusive}) => exclusive)
            const used = until === -1 ? around : around.slice(0, until + 1)
            this.#actions.delete(this.#ids.context)
            const id = this.#ids.next++
            this.#ids.context = id
            const actions: Array<Exec> = []
            this.#actions.set(id, actions)
            const sections = used.map(({collect}): FrameProtocol.MenuSection => {
                const section = collect(event)
                return section.type === "parameter" ? section
                    : {type: "entries", entries: this.#dataOf(section.entries, actions, 0)}
            })
            const {clientX, clientY} = event
            this.#send({type: "context-menu", id, clientX, clientY, sections, exclusive: until !== -1})
        })
    }
}
