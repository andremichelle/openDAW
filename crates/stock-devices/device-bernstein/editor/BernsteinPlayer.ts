import {int, isDefined} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {BernsteinDefaults} from "./BernsteinDefaults"
import {BernsteinSound, BernsteinSounds} from "./BernsteinSounds"

/** chooses the ready made sounds */
export namespace BernsteinPlayer {
    const All: ReadonlyArray<BernsteinSound> = BernsteinSounds.flatMap(({sounds}) => sounds)

    const settings = ({knobs}: BernsteinSound): ReadonlyArray<[string, number | boolean]> => Object.entries({...BernsteinDefaults, ...knobs})

    // the fields hold less precise numbers
    const matches = ({parameters}: PluginEditorContext, sound: BernsteinSound): boolean => settings(sound).every(([name, value]) =>
        typeof value === "boolean" ? parameters.boolean(name).getValue() === value
            : Math.abs(parameters.number(name).getValue() - value) <= Math.abs(value) * 1e-5)

    const apply = (context: PluginEditorContext, sound: BernsteinSound): void => context.edit(() => settings(sound).forEach(([name, value]) => {
        if (typeof value === "boolean") {
            context.parameters.boolean(name).setValue(value)
        } else {
            context.parameters.number(name).setValue(value)
        }
    }))

    export const nameOf = (context: PluginEditorContext): string => All.find(sound => matches(context, sound))?.name ?? "Eigener Klang"

    /** the sound `direction` further in the list */
    export const step = (context: PluginEditorContext, direction: int): void => {
        const index = All.findIndex(sound => matches(context, sound))
        const next = All.at(index === -1 ? (direction > 0 ? 0 : -1) : (index + direction) % All.length)
        if (isDefined(next)) {apply(context, next)}
    }

    export const menu = (context: PluginEditorContext): ReadonlyArray<PluginEditorContext.MenuEntry> => BernsteinSounds.map(({name, sounds}) => ({
        label: name, children: () => sounds.map(sound => ({label: sound.name, checked: matches(context, sound), action: () => apply(context, sound)}))
    }))
}
