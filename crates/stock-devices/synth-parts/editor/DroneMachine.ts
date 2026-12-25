import {clamp, Exec, int, Notifier, Observer, Procedure, Provider, Subscription, unitValue} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import type {StageGrip, StagePoint} from "./DroneStage"

// a finger that makes it sound, and nothing else
const HandField = 90

/** plays a drone that goes on by itself, from the device or its window */
export class DroneMachine {
    /** what the device says about itself: level, whether it plays, then its own */
    readonly shown = new Float32Array(16)
    readonly #context: PluginEditorContext
    readonly #base: number
    readonly #changed: Notifier<void>
    #hands: int = 0

    /** `base` is the frequency without a change of pitch */
    constructor(context: PluginEditorContext, base: number) {
        const {lifecycle, project} = context
        this.#context = context
        this.#base = base
        this.#changed = lifecycle.own(new Notifier<void>())
        lifecycle.ownAll(
            project.floats(1, values => {
                const played = this.plays
                this.shown.set(values)
                if (played !== this.plays) {this.#changed.notify()}
            }),
            {terminate: () => {if (this.#hands > 0) {project.override(HandField, 0)}}}
        )
    }

    get level(): unitValue {return this.shown[0]}

    /** whether it sounds by itself or under a finger */
    get plays(): boolean {return this.shown[1] > 0}

    subscribe(observer: Observer<void>): Subscription {return this.#changed.subscribe(observer)}

    /** starts it or lets it fade */
    toggle(): void {
        const {edit, parameters, project} = this.#context
        const drone = parameters.boolean("drone")
        if (this.plays) {
            edit(() => drone.setValue(false))
        } else {
            edit(() => drone.setValue(true))
            // after a stop of the song it waits for a hand
            project.override(HandField, 1)
            if (this.#hands === 0) {project.override(HandField, 0)}
        }
    }

    /** sounds while a finger is down, all it changes is one undo step */
    hold(change: Procedure<StagePoint>, at: StagePoint): StageGrip {
        const {edit, mark} = this.#context
        const move = (point: StagePoint) => edit(() => change(point), false)
        mark()
        move(at)
        const release = this.#press()
        return {move, end: () => {
            mark()
            release()
        }}
    }

    get hertz(): number {return this.#base * 2 ** (this.#context.parameters.number("pitch").getValue() / 12)}

    /** tunes it to a frequency or the nearest octave of it */
    tune(hertz: number): void {
        const semitones = Math.log2(hertz / this.#base) * 12
        const near = Math.abs(semitones) <= 12 ? semitones : semitones - Math.round(semitones / 12) * 12
        this.#context.parameters.number("pitch").setValue(clamp(near, -12, 12))
    }

    #press(): Exec {
        const {project} = this.#context
        const send: Provider<void> = () => project.override(HandField, this.#hands > 0 ? 1 : 0)
        this.#hands++
        send()
        return () => {
            this.#hands--
            send()
        }
    }
}
