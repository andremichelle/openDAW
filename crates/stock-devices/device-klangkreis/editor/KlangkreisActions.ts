import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {KlangkreisMood, KlangkreisMoods} from "./KlangkreisMoods"
import {KlangkreisVoices} from "./KlangkreisVoices"

// the menu of moods
export namespace KlangkreisActions {
    const apply = ({parameters}: PluginEditorContext, {sings, tunes, knobs}: KlangkreisMood): void => {
        KlangkreisVoices.All.forEach(({sing, tune}, voice) => {
            parameters.number(sing).setValue(sings[voice])
            parameters.number(tune).setValue(tunes[voice])
        })
        Object.entries(knobs).forEach(([name, value]) => parameters.number(name).setValue(value))
    }

    export const entries = (context: PluginEditorContext): ReadonlyArray<PluginEditorContext.MenuEntry> =>
        KlangkreisMoods.map(mood => ({label: mood.name, action: () => context.edit(() => apply(context, mood))}))
}
