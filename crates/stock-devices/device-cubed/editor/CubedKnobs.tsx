import {ValueGuide} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

export namespace CubedKnobs {
    export const create = (context: PluginEditorContext): ReadonlyArray<HTMLElement> => {
        const {parameters, ui} = context
        const factory = DefaultFactory.of(context)
        const knob = (path: string, guide?: ValueGuide.Options) => factory.knob(parameters.number(path), {guide})
        const waveform = parameters.number("waveform")
        return [
            ui.parameter(factory.radioGroup(waveform, [
                {value: 0, label: "Sawtooth", icon: "Sawtooth"},
                {value: 1, label: "Square", icon: "Square"}
            ], {framed: true, landscape: true, activeColor: "orange"}), waveform, {change: false}),
            knob("tuning", {snap: {threshold: 0.5}}), knob("cutoff"), knob("resonance"), knob("envMod"), knob("decay"), knob("accent"), knob("volume")
        ]
    }
}
