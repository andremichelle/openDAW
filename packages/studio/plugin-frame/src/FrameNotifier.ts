import {EmptyExec, Exec, int, isDefined, Optional, Procedure, RuntimeNotification, Terminable} from "@opendaw/lib-std"
import {FrameProtocol} from "./FrameProtocol"

// The frame's RuntimeNotifier: info, approve and progress are shown by the studio, their answers come back by id
export class FrameNotifier implements RuntimeNotification.Notifier {
    readonly #send: Procedure<FrameProtocol.FrameMessage>
    readonly #answers: Map<int, Procedure<boolean>>
    readonly #cancels: Map<int, Exec>
    readonly #state: { ids: int }

    constructor(send: Procedure<FrameProtocol.FrameMessage>) {
        this.#send = send
        this.#answers = new Map()
        this.#cancels = new Map()
        this.#state = {ids: 0}
    }

    info({headline, message, okText, abortSignal}: RuntimeNotification.InfoRequest): Promise<void> {
        return this.#ask(abortSignal, id => this.#send({type: "notifier-info", id, headline, message, okText})).then(EmptyExec)
    }

    // like the studio's own, an approve waits for its answer whatever the abort signal says
    approve({headline, message, approveText, cancelText}: RuntimeNotification.ApproveRequest): Promise<boolean> {
        return this.#ask(undefined, id => this.#send({type: "notifier-approve", id, headline, message, approveText, cancelText}))
    }

    progress({headline, message, progress, cancel, delayed}: RuntimeNotification.ProgressRequest): RuntimeNotification.ProgressUpdater {
        const id = this.#state.ids++
        if (isDefined(cancel)) {this.#cancels.set(id, cancel)}
        this.#send({
            type: "notifier-progress", id, headline, message, progress: progress?.getValue(),
            cancelable: isDefined(cancel), delayed: delayed === true
        })
        const subscription = isDefined(progress)
            ? progress.subscribe(owner => this.#send({type: "notifier-update", id, message: undefined, progress: owner.getValue()}))
            : Terminable.Empty
        const send = this.#send
        const cancels = this.#cancels
        return {
            set message(value: string) {send({type: "notifier-update", id, message: value, progress: undefined})},
            terminate: () => {
                subscription.terminate()
                cancels.delete(id)
                send({type: "notifier-close", id})
            }
        }
    }

    notify({message, icon}: RuntimeNotification.NotifyRequest): void {this.#send({type: "notify", message, icon})}

    // the studio's answers, false for any other message
    receive(message: FrameProtocol.HostMessage): boolean {
        switch (message.type) {
            case "notifier-answer": {
                const answer = this.#answers.get(message.id)
                this.#answers.delete(message.id)
                answer?.(message.approved)
                return true
            }
            case "notifier-cancel":
                this.#cancels.get(message.id)?.()
                return true
            default:
                return false
        }
    }

    // an aborted request closes the studio's dialog and resolves
    #ask(abortSignal: Optional<AbortSignal>, ask: Procedure<int>): Promise<boolean> {
        const id = this.#state.ids++
        const {promise, resolve} = Promise.withResolvers<boolean>()
        const abort = (): void => {
            this.#answers.delete(id)
            this.#send({type: "notifier-close", id})
            resolve(false)
        }
        this.#answers.set(id, approved => {
            abortSignal?.removeEventListener("abort", abort)
            resolve(approved)
        })
        abortSignal?.addEventListener("abort", abort, {once: true})
        ask(id)
        return promise
    }
}
