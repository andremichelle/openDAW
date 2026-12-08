import {Func, Option, Procedure, Terminable, Terminator} from "@opendaw/lib-std"
import {FrameProtocol} from "@opendaw/plugin-frame"

type Entry<P> = { readonly panel: P, readonly lifecycle: Terminator, sent: string }

// The studio panels one frame watches by key, at most eight, each on a lifecycle of its own, its state sent when it changed
export class PluginFramePanels<P> implements Terminable {
    static readonly #MAX_PANELS = 8

    readonly #send: Procedure<FrameProtocol.HostMessage>
    readonly #entries: Map<string, Entry<P>>

    constructor(send: Procedure<FrameProtocol.HostMessage>) {
        this.#send = send
        this.#entries = new Map()
    }

    // `create` builds the panel of `key` on its lifecycle, none when the key names nothing it shows
    watch(key: string, watch: boolean, create: Func<Terminator, Option<P>>): void {
        if (!watch) {
            this.#entries.get(key)?.lifecycle.terminate()
            this.#entries.delete(key)
            return
        }
        if (this.#entries.has(key) || this.#entries.size >= PluginFramePanels.#MAX_PANELS) {return}
        const lifecycle = new Terminator()
        create(lifecycle).match({
            none: () => lifecycle.terminate(),
            some: panel => {this.#entries.set(key, {panel, lifecycle, sent: ""})}
        })
    }

    get(key: string): Option<P> {return Option.wrap(this.#entries.get(key)?.panel)}

    send(stateOf: Func<P, FrameProtocol.HostMessage>): void {
        this.#entries.forEach(entry => {
            const state = stateOf(entry.panel)
            const json = JSON.stringify(state)
            if (json === entry.sent) {return}
            entry.sent = json
            this.#send(state)
        })
    }

    terminate(): void {
        this.#entries.forEach(entry => entry.lifecycle.terminate())
        this.#entries.clear()
    }
}
