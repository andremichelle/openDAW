import {DefaultObservableValue, Exec, int, Terminable, Terminator, unitValue} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {KlangkreisFrequencies} from "./KlangkreisFrequencies"
import {KlangkreisVoices} from "./KlangkreisVoices"

const Voices = KlangkreisVoices.All.length
// the lowest key of the eight
const RootKey = 36
const RubFields = 90
const DampField = 98

export type KlangkreisFinger = {
    /** how fast it goes along the rim */
    readonly move: (speed: unitValue) => void
    readonly end: Exec
    /** lets go and leaves the stick going, 0 takes it away */
    readonly leave: (speed: unitValue) => void
}

/** what hands do on one lake (the device's or its window's) */
export class KlangkreisMachine {
    /** the voice touched last, its knobs are shown */
    readonly voice: DefaultObservableValue<int>
    readonly #context: PluginEditorContext
    readonly #fingers: Map<int, { readonly voice: int, readonly speed: unitValue }> = new Map()
    readonly #sent: Array<unitValue> = new Array<unitValue>(Voices).fill(0)
    readonly #struck: Array<int> = new Array<int>(Voices).fill(0)
    #fingerId: int = 0

    constructor(context: PluginEditorContext) {
        const lifecycle = context.lifecycle.own(new Terminator())
        this.#context = context
        this.voice = lifecycle.own(new DefaultObservableValue<int>(0))
        lifecycle.own(Terminable.create(() => {
            this.#fingers.clear()
            this.#send()
        }))
    }

    /** how often a voice was struck by hand, for whoever draws it */
    struck(voice: int): int {return this.#struck[voice]}

    /** whether its stick goes on by itself */
    sings(voice: int): boolean {return this.#singing(voice).getValue() > 0}

    /** the frequency of a voice as it is tuned */
    hertz(voice: int): number {
        const {parameters} = this.#context
        return KlangkreisFrequencies.hertzOf(voice, parameters.number(KlangkreisVoices.All[voice].tune).getValue() + parameters.number("pitch").getValue())
    }

    strike(voice: int, velocity: unitValue): Terminable {
        this.voice.setValue(voice)
        this.#struck[voice]++
        return this.#context.project.audition(RootKey + voice, velocity)
    }

    rub(voice: int): KlangkreisFinger {
        const id = this.#fingerId++
        this.voice.setValue(voice)
        // a soft touch, it wakes the bowl
        const touch = this.#context.project.audition(RootKey + voice, 0.08)
        const end = () => {
            touch.terminate()
            this.#fingers.delete(id)
            this.#send()
        }
        return {
            move: speed => {
                this.#fingers.set(id, {voice, speed})
                this.#send()
            },
            end,
            leave: speed => {
                const singing = this.#singing(voice)
                if (singing.getValue() !== speed) {this.#context.edit(() => singing.setValue(speed))}
                end()
            }
        }
    }

    /** takes all sticks away and lays a hand on everything */
    hush(): void {
        const {edit, project} = this.#context
        const singing = KlangkreisVoices.All.map((_, voice) => this.#singing(voice)).filter(parameter => parameter.getValue() > 0)
        if (singing.length > 0) {edit(() => singing.forEach(parameter => parameter.setValue(0)))}
        project.override(DampField, 1)
        project.override(DampField, 0)
    }

    #singing(voice: int): PluginEditorContext.Parameter<number> {
        return this.#context.parameters.number(KlangkreisVoices.All[voice].sing)
    }

    #send(): void {
        const speeds = new Array<unitValue>(Voices).fill(0)
        this.#fingers.forEach(({voice, speed}) => {speeds[voice] = Math.max(speeds[voice], speed)})
        speeds.forEach((speed, voice) => {
            const sent = this.#sent[voice]
            if (speed === sent || (speed > 0 && Math.abs(speed - sent) < 0.02)) {return}
            this.#sent[voice] = speed
            this.#context.project.override(RubFields + voice, speed)
        })
    }
}
