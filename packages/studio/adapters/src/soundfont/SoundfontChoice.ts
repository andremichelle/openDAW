import {MutableObservableOption, ObservableOption, Option, Subscription, Terminable, Terminator} from "@opendaw/lib-std"
import {Int32Field, PointerField} from "@opendaw/lib-box"
import {SoundfontLoader} from "./SoundfontLoader"
import {SoundfontLoaderManager} from "./SoundfontLoaderManager"
import type {SoundfontBank} from "./SoundfontBank"

// The soundfont a file pointer refers to, loaded, and its preset at an index, as a device and its editor follow them
export class SoundfontChoice implements Terminable {
    readonly #terminator = new Terminator()
    readonly #presetIndex: Int32Field
    readonly #loader: MutableObservableOption<SoundfontLoader>
    readonly #soundfont: MutableObservableOption<SoundfontBank.Bank>
    readonly #preset: MutableObservableOption<SoundfontBank.Preset>

    #loaderSubscription: Subscription = Terminable.Empty

    constructor(manager: SoundfontLoaderManager, file: PointerField, presetIndex: Int32Field) {
        this.#presetIndex = presetIndex
        this.#loader = this.#terminator.own(new MutableObservableOption<SoundfontLoader>())
        this.#soundfont = this.#terminator.own(new MutableObservableOption<SoundfontBank.Bank>())
        this.#preset = this.#terminator.own(new MutableObservableOption<SoundfontBank.Preset>())
        this.#terminator.ownAll(
            this.#loader.subscribe(this.#loaderObserver),
            file.catchupAndSubscribe(({targetVertex}) =>
                this.#loader.wrapOption(targetVertex.map(({box}) => manager.getOrCreate(box.address.uuid)))),
            presetIndex.catchupAndSubscribe(owner => this.#soundfont.match({
                none: () => this.#preset.clear(),
                some: soundfont => this.#preset.wrap(soundfont.presets[owner.getValue()] ?? soundfont.presets[0])
            }))
        )
    }

    get loader(): ObservableOption<SoundfontLoader> {return this.#loader}
    get soundfont(): ObservableOption<SoundfontBank.Bank> {return this.#soundfont}
    get preset(): ObservableOption<SoundfontBank.Preset> {return this.#preset}

    terminate(): void {
        this.#loaderSubscription.terminate()
        this.#loaderSubscription = Terminable.Empty
        this.#terminator.terminate()
    }

    readonly #loaderObserver = (loader: Option<SoundfontLoader>) => loader.match({
        none: () => {
            this.#preset.clear()
            this.#soundfont.clear()
        },
        some: loader => loader.soundfont.match({
            none: () => {
                this.#preset.clear()
                this.#soundfont.clear()
                this.#loaderSubscription.terminate()
                this.#loaderSubscription = loader.subscribe(state => {
                    if (state.type === "loaded") {
                        const soundfont = loader.soundfont.unwrap("soundfont")
                        this.#preset.wrap(soundfont.presets[this.#presetIndex.getValue()] ?? soundfont.presets[0])
                        this.#soundfont.wrap(soundfont)
                    } else if (state.type === "error" || state.type === "idle") {
                        this.#preset.clear()
                        this.#soundfont.clear()
                    }
                })
            },
            some: soundfont => {
                this.#soundfont.wrap(soundfont)
                this.#preset.wrap(soundfont.presets[this.#presetIndex.getValue()] ?? soundfont.presets[0])
            }
        })
    })
}
