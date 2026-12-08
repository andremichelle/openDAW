import {int, isDefined, Optional, Predicate, Procedure, Subscription, Terminable} from "@opendaw/lib-std"
import {Events} from "@opendaw/lib-dom"
import type {Sample} from "@opendaw/studio-adapters"
import {FrameProtocol} from "./FrameProtocol"

export type DropKind = Exclude<FrameProtocol.DragKind, "none"> | "file"
export type Dropped = { readonly event: DragEvent, readonly kind: DropKind, readonly files: ReadonlyArray<File> }

// Drops on a frame's elements: the studio tells what it drags, files from the desktop arrive in the frame itself
export class FrameDrops {
    readonly #send: Procedure<FrameProtocol.FrameMessage>
    readonly #pending: Map<int, Procedure<ReadonlyArray<Sample>>>
    readonly #state: { kind: FrameProtocol.DragKind, soundfonts: boolean, ids: int }

    constructor(send: Procedure<FrameProtocol.FrameMessage>) {
        this.#send = send
        this.#pending = new Map()
        this.#state = {kind: "none", soundfonts: false, ids: 0}
    }

    get soundfonts(): boolean {return this.#state.soundfonts}

    // `drop` gets the event, its kind and the files dropped from the desktop
    target(element: Element, highlight: Element, accepts: Predicate<DropKind>, drop: Procedure<Dropped>): Subscription {
        const state = {count: 0}
        const kindOf = (event: DragEvent): Optional<DropKind> => {
            const types = event.dataTransfer?.types ?? []
            if (types.includes("Files")) {return "file"}
            return this.#state.kind === "none" ? undefined : this.#state.kind
        }
        const accepted = (event: DragEvent): boolean => {
            const kind = kindOf(event)
            return isDefined(kind) && accepts(kind)
        }
        const leave = (): void => {
            state.count = 0
            highlight.classList.remove("accept")
        }
        return Terminable.many(
            Events.subscribe(element, "dragenter", (event: DragEvent) => {
                if (state.count++ === 0) {highlight.classList.toggle("accept", accepted(event))}
            }),
            Events.subscribe(element, "dragover", (event: DragEvent) => {
                if (!accepted(event) || !isDefined(event.dataTransfer)) {return}
                event.preventDefault()
                event.dataTransfer.dropEffect = "copy"
            }),
            Events.subscribe(element, "dragleave", () => {if (--state.count === 0) {leave()}}),
            Events.subscribe(element, "drop", (event: DragEvent) => {
                const kind = kindOf(event)
                leave()
                if (!isDefined(kind) || !accepts(kind)) {return}
                event.preventDefault()
                drop({event, kind, files: kind === "file" ? Array.from(event.dataTransfer?.files ?? []) : []})
            }))
    }

    // the studio resolves the samples of a drop (imports dropped files) and `place` takes them
    samples(files: ReadonlyArray<File>, place: Procedure<ReadonlyArray<Sample>>): void {
        const id = this.#state.ids++
        this.#pending.set(id, place)
        this.#send({type: "sample-drop", id, files})
    }

    // the studio's answers, false for any other message
    receive(message: FrameProtocol.HostMessage): boolean {
        switch (message.type) {
            case "drag":
                this.#state.kind = message.kind
                this.#state.soundfonts = message.soundfonts
                return true
            case "drop-samples": {
                const place = this.#pending.get(message.id)
                this.#pending.delete(message.id)
                place?.(message.samples)
                return true
            }
            default:
                return false
        }
    }
}
