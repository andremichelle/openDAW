import {Terminator, UUID} from "@opendaw/lib-std"
import {Address, Propagation} from "@opendaw/lib-box"
import {AudioNoteBox} from "@opendaw/studio-boxes"
import {BoxAdapter} from "../BoxAdapter"
import {BoxAdaptersContext} from "../BoxAdaptersContext"
import {AudioSignalsmithBoxAdapter} from "./AudioSignalsmithBoxAdapter"

export class AudioNoteBoxAdapter implements BoxAdapter {
    readonly #terminator = new Terminator()

    readonly #context: BoxAdaptersContext
    readonly #box: AudioNoteBox

    constructor(context: BoxAdaptersContext, box: AudioNoteBox) {
        this.#context = context
        this.#box = box
        this.#terminator.own(box.subscribe(Propagation.Children, () => this.#box.owner.targetVertex
            .ifSome(vertex => this.#context.boxAdapters.adapterFor(vertex.box, AudioSignalsmithBoxAdapter).onChanged())))
    }

    get box(): AudioNoteBox {return this.#box}
    get uuid(): UUID.Bytes {return this.#box.address.uuid}
    get address(): Address {return this.#box.address}
    get position(): number {return this.#box.position.getValue()}
    get duration(): number {return this.#box.duration.getValue()}
    get complete(): number {return this.position + this.duration}
    get pitch(): number {return this.#box.pitch.getValue()}
    get detected(): number {return this.#box.detected.getValue()}

    terminate(): void {this.#terminator.terminate()}
}
