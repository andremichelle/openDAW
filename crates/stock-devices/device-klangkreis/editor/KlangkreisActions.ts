import {Arrays} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {KlangkreisFrequencies, KlangkreisFrequency} from "./KlangkreisFrequencies"
import {KlangkreisMachine} from "./KlangkreisMachine"
import {KlangkreisMood, KlangkreisMoods} from "./KlangkreisMoods"
import {KlangkreisVoices} from "./KlangkreisVoices"

// the menus of moods and of frequencies
export namespace KlangkreisActions {
    type Entry = PluginEditorContext.MenuEntry

    const tunesOf = ({parameters}: PluginEditorContext): ReadonlyArray<number> => KlangkreisVoices.All.map(({tune}) => parameters.number(tune).getValue())

    const tune = ({parameters}: PluginEditorContext, tunes: ReadonlyArray<number>): void =>
        KlangkreisVoices.All.forEach(({tune}, voice) => parameters.number(tune).setValue(tunes[voice]))

    const applyMood = (context: PluginEditorContext, {sings, tunes, knobs}: KlangkreisMood): void => {
        const {parameters} = context
        const current = tunesOf(context)
        // frequencies somebody chose stay
        const own = !KlangkreisMoods.some(mood => mood.tunes.every((value, voice) => value === current[voice]))
        KlangkreisVoices.All.forEach(({sing}, voice) => parameters.number(sing).setValue(sings[voice]))
        if (!own) {tune(context, tunes)}
        Object.entries(knobs).filter(([name]) => !own || name !== "pitch").forEach(([name, value]) => parameters.number(name).setValue(value))
    }

    // the notes follow `root` too, 0 leaves them in equal steps
    const applyTunes = (context: PluginEditorContext, tunes: ReadonlyArray<number>, root: number): void => context.edit(() => {
        context.parameters.number("pitch").setValue(0)
        context.fields.number("root").setValue(root)
        tune(context, tunes)
    })

    export const moods = (context: PluginEditorContext): ReadonlyArray<Entry> =>
        KlangkreisMoods.map(mood => ({label: mood.name, action: () => context.edit(() => applyMood(context, mood))}))

    export const frequencies = (context: PluginEditorContext, machine: KlangkreisMachine): ReadonlyArray<Entry> => {
        const {print, harmony, Solfeggio, Planets, Concert} = KlangkreisFrequencies
        const list = (frequencies: ReadonlyArray<KlangkreisFrequency>) => (): ReadonlyArray<Entry> => frequencies.map(({hertz, hint}) =>
            ({label: `${print(hertz)} Hz · ${hint}`, action: () => applyTunes(context, harmony(hertz), hertz)}))
        const voice = machine.voice.getValue()
        const hertz = machine.hertz(voice)
        const {name, pitched} = KlangkreisVoices.All[voice]
        const others: ReadonlyArray<Entry> = pitched
            ? [{label: `Alle passend zu ${name} (${print(hertz)} Hz)`, separatorBefore: true, action: () => applyTunes(context, harmony(hertz, voice), hertz)}]
            : Arrays.empty()
        return [
            {label: "Solfeggio", children: list(Solfeggio)},
            {label: "Planeten", children: list(Planets)},
            {label: "432 und 440 Hz", children: list(Concert)},
            ...others,
            {label: "Normale Stimmung", action: () => applyTunes(context, KlangkreisVoices.All.map(() => 0), 0)}
        ]
    }
}
