import {Exec, int, MutableObservableOption, ObservableOption, Option, Provider, RuntimeNotifier, Terminable} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {AudioContexts} from "@opendaw/studio-core"

// one player for a list, a buffer source repeats without a gap
export class LoopPreview implements Terminable {
    readonly #context: AudioContext
    readonly #playing: MutableObservableOption<object>

    #stopSource: Option<Exec> = Option.None
    #requests: int = 0

    constructor(context: AudioContext) {
        this.#context = context
        this.#playing = new MutableObservableOption<object>()
    }

    get playing(): ObservableOption<object> {return this.#playing}

    async toggle(owner: object, load: Provider<Promise<ArrayBuffer>>): Promise<void> {
        const wasPlaying = this.#playing.contains(owner)
        this.stop()
        if (wasPlaying) {return}
        this.#playing.wrap(owner)
        const request = ++this.#requests
        AudioContexts.resume(this.#context).then()
        const {status, value, error} = await Promises.tryCatch(load().then(bytes => this.#context.decodeAudioData(bytes)))
        if (request !== this.#requests) {return}
        if (status === "rejected") {
            console.warn(error)
            this.stop()
            RuntimeNotifier.notify({message: "Could not play the preview.", icon: "Warning"})
            return
        }
        const source = this.#context.createBufferSource()
        source.buffer = value
        source.loop = true
        source.connect(this.#context.destination)
        source.start()
        this.#stopSource = Option.wrap(() => {
            source.stop()
            source.disconnect()
        })
    }

    stop(): void {
        this.#requests++
        this.#stopSource.ifSome(stop => stop())
        this.#stopSource = Option.None
        this.#playing.clear()
    }

    terminate(): void {this.stop()}
}
