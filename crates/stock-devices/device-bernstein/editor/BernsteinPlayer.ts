import {clamp, int, isDefined} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {BernsteinDefaults} from "./BernsteinDefaults"
import {BernsteinSound, BernsteinSounds} from "./BernsteinSounds"

/** chooses the ready made sounds */
export namespace BernsteinPlayer {
    const All: ReadonlyArray<BernsteinSound> = BernsteinSounds.flatMap(({sounds}) => sounds)

    const settings = ({knobs}: BernsteinSound): ReadonlyArray<[string, number | boolean]> => Object.entries({...BernsteinDefaults, ...knobs})

    // the fields hold less precise numbers
    export const matches = ({parameters}: PluginEditorContext, sound: BernsteinSound): boolean => settings(sound).every(([name, value]) =>
        typeof value === "boolean" ? parameters.boolean(name).getValue() === value
            : Math.abs(parameters.number(name).getValue() - value) <= Math.abs(value) * 1e-5)

    export const apply = (context: PluginEditorContext, sound: BernsteinSound): void => context.edit(() => settings(sound).forEach(([name, value]) => {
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

    // these change without breaking a sound, by so much of their range
    const Surprises: Readonly<Record<string, number>> = {
        cutoff: 0.12, resonance: 0.15, drive: 0.15, character: 0.2, filterEnvelope: 0.08, shapeA: 0.25, shapeB: 0.25, shapeC: 0.25,
        attack: 0.08, decay: 0.12, release: 0.08, filterAttack: 0.1, filterDecay: 0.15, chorus: 0.25, echo: 0.25, hall: 0.2, lfoBFilter: 0.12, lfoAShapes: 0.3
    }

    /** a sound nobody has heard: one of all, changed a little everywhere */
    export const surprise = (context: PluginEditorContext): void => context.edit(() => {
        apply(context, All[Math.floor(Math.random() * All.length)])
        Object.entries(Surprises).forEach(([name, amount]) => {
            const parameter = context.parameters.number(name)
            const value = parameter.getUnitValue() + (Math.random() * 2 - 1) * amount
            parameter.setUnitValue(clamp(value, 0, name === "resonance" ? 0.75 : 1))
        })
    })

    export const menu = (context: PluginEditorContext): ReadonlyArray<PluginEditorContext.MenuEntry> => BernsteinSounds.map(({name, sounds}) => ({
        label: name, children: () => sounds.map(sound => ({label: sound.name, checked: matches(context, sound), action: () => apply(context, sound)}))
    }))
}
