import {clamp, int, isDefined} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

/** the knobs of a sound that differ from the defaults */
export type Sound = { readonly name: string, readonly knobs: Readonly<Record<string, number | boolean>> }

export type SoundGroup = { readonly name: string, readonly sounds: ReadonlyArray<Sound> }

/** by how much of its range a surprise may change a knob, and the highest it may get */
export type Surprise = readonly [amount: number, highest: number]

/** chooses the ready made sounds of a synthesizer */
export class SoundPlayer {
    readonly #defaults: Readonly<Record<string, number | boolean>>
    readonly #groups: ReadonlyArray<SoundGroup>
    readonly #surprises: Readonly<Record<string, Surprise>>
    readonly #all: ReadonlyArray<Sound>

    constructor(defaults: Readonly<Record<string, number | boolean>>, groups: ReadonlyArray<SoundGroup>, surprises: Readonly<Record<string, Surprise>>) {
        this.#defaults = defaults
        this.#groups = groups
        this.#surprises = surprises
        this.#all = groups.flatMap(({sounds}) => sounds)
    }

    // the fields hold less precise numbers
    matches({parameters}: PluginEditorContext, sound: Sound): boolean {
        return this.#settings(sound).every(([name, value]) => typeof value === "boolean" ? parameters.boolean(name).getValue() === value
            : Math.abs(parameters.number(name).getValue() - value) <= Math.abs(value) * 1e-5)
    }

    apply({edit, parameters}: PluginEditorContext, sound: Sound): void {
        edit(() => this.#settings(sound).forEach(([name, value]) => {
            if (typeof value === "boolean") {
                parameters.boolean(name).setValue(value)
            } else {
                parameters.number(name).setValue(value)
            }
        }))
    }

    nameOf(context: PluginEditorContext): string {return this.#all.find(sound => this.matches(context, sound))?.name ?? "Eigener Klang"}

    /** the sound `direction` further in the list */
    step(context: PluginEditorContext, direction: int): void {
        const index = this.#all.findIndex(sound => this.matches(context, sound))
        const next = this.#all.at(index === -1 ? (direction > 0 ? 0 : -1) : (index + direction) % this.#all.length)
        if (isDefined(next)) {this.apply(context, next)}
    }

    /** a sound nobody has heard: one of all, changed a little everywhere */
    surprise(context: PluginEditorContext): void {
        context.edit(() => {
            this.apply(context, this.#all[Math.floor(Math.random() * this.#all.length)])
            Object.entries(this.#surprises).forEach(([name, [amount, highest]]) => {
                const parameter = context.parameters.number(name)
                parameter.setUnitValue(clamp(parameter.getUnitValue() + (Math.random() * 2 - 1) * amount, 0, highest))
            })
        })
    }

    menu(context: PluginEditorContext): ReadonlyArray<PluginEditorContext.MenuEntry> {
        return this.#groups.map(({name, sounds}) => ({
            label: name, children: () => sounds.map(sound => ({label: sound.name, checked: this.matches(context, sound), action: () => this.apply(context, sound)}))
        }))
    }

    #settings({knobs}: Sound): ReadonlyArray<[string, number | boolean]> {return Object.entries({...this.#defaults, ...knobs})}
}
