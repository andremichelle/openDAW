import {
    clamp, DefaultObservableValue, EmptyProcedure, Exec, int, Optional, Procedure, RuntimeNotifier, Terminable, unitValue
} from "@opendaw/lib-std"
import {FrameProtocol} from "@opendaw/plugin-frame"

type Update = Extract<FrameProtocol.FrameMessage, { type: "notifier-update" }>
type Open = { readonly close: Exec, readonly update: Procedure<Update> }

// Shows a frame's notifier requests with the studio's dialogs, closed with the frame
export class PluginFrameNotifier implements Terminable {
    readonly #send: Procedure<FrameProtocol.HostMessage>
    readonly #origin: Element
    readonly #open: Map<int, Open>

    constructor(send: Procedure<FrameProtocol.HostMessage>,
                origin: Element) {
        this.#send = send
        this.#origin = origin
        this.#open = new Map()
    }

    // false for any other message
    receive(message: FrameProtocol.FrameMessage): boolean {
        switch (message.type) {
            case "notifier-info": {
                const {id} = message
                if (!this.#fresh(id)) {return true}
                const controller = new AbortController()
                this.#open.set(id, {close: () => controller.abort(), update: EmptyProcedure})
                RuntimeNotifier.info({
                    headline: optional(message.headline, 256), message: text(message.message, 4096), okText: optional(message.okText, 64),
                    origin: this.#origin, abortSignal: controller.signal
                }).finally(() => this.#answer(id, true))
                return true
            }
            case "notifier-approve": {
                const {id} = message
                if (!this.#fresh(id)) {return true}
                const controller = new AbortController()
                this.#open.set(id, {close: () => controller.abort(), update: EmptyProcedure})
                RuntimeNotifier.approve({
                    headline: optional(message.headline, 256), message: text(message.message, 4096),
                    approveText: optional(message.approveText, 64), cancelText: optional(message.cancelText, 64),
                    origin: this.#origin, abortSignal: controller.signal
                }).then(approved => this.#answer(id, approved === true), () => this.#answer(id, false))
                return true
            }
            case "notifier-progress": {
                const {id} = message
                if (!this.#fresh(id)) {return true}
                const progress = new DefaultObservableValue<unitValue>(unit(message.progress))
                const updater = RuntimeNotifier.progress({
                    headline: text(message.headline, 256), message: optional(message.message, 1024), progress,
                    cancel: message.cancelable === true ? () => this.#send({type: "notifier-cancel", id}) : undefined,
                    origin: this.#origin, delayed: message.delayed === true
                })
                this.#open.set(id, {
                    close: () => {
                        updater.terminate()
                        progress.terminate()
                    },
                    update: update => {
                        if (typeof update.message === "string") {updater.message = update.message.slice(0, 1024)}
                        if (typeof update.progress === "number") {progress.setValue(unit(update.progress))}
                    }
                })
                return true
            }
            case "notifier-update":
                this.#open.get(message.id)?.update(message)
                return true
            case "notifier-close":
                this.#open.get(message.id)?.close()
                this.#open.delete(message.id)
                return true
            default:
                return false
        }
    }

    // the dialogs open
    get size(): int {return this.#open.size}

    terminate(): void {
        this.#open.forEach(open => open.close())
        this.#open.clear()
    }

    #fresh(id: unknown): boolean {return Number.isInteger(id) && typeof id === "number" && !this.#open.has(id)}

    #answer(id: int, approved: boolean): void {
        if (!this.#open.delete(id)) {return}
        this.#send({type: "notifier-answer", id, approved})
    }
}

const text = (value: unknown, max: int): string => typeof value === "string" ? value.slice(0, max) : ""
const optional = (value: unknown, max: int): Optional<string> => typeof value === "string" ? value.slice(0, max) : undefined
const unit = (value: unknown): unitValue => typeof value === "number" && Number.isFinite(value) ? clamp(value, 0.0, 1.0) : 0.0
