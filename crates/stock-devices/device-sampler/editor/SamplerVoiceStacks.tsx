import {int, isDefined, isNull, Optional, panic} from "@opendaw/lib-std"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {SamplerDevice} from "./SamplerDevice"
import {SamplerModulation} from "./SamplerModulation"
import {SamplerStacks} from "./SamplerStacks"

// The parameters of the Sampler's voices as groups, shown in the device panel and in the sample zone window
export namespace SamplerVoiceStacks {
    export type Result = {
        readonly stacks: ReadonlyArray<HTMLElement>
        // lights up what a modulation slot connects: the tab of its source, the name of its target
        highlight(source: int, target: int, enabled: boolean): void
    }

    // the rate of an LFO: hertz, or the note length it snaps to at the project tempo while synced
    const rateControl = (context: PluginEditorContext, rate: PluginEditorContext.Parameter<number>,
                         sync: PluginEditorContext.Parameter<boolean>): HTMLElement => {
        const {lifecycle, project} = context
        const factory = DefaultFactory.of(context)
        const control = factory.parameterLabel(rate, {align: "end", flyout: true})
        const found = control.querySelector("label")
        const label: HTMLLabelElement = isNull(found) ? panic("rate control without label") : found
        const update = (): void => {
            const hertz = rate.valueMapping.y(rate.getControlledUnitValue())
            const {value, unit} = sync.getControlledValue()
                ? {value: SamplerDevice.SyncNames[SamplerDevice.syncIndex(hertz, project.bpm.getValue())], unit: ""}
                : rate.stringMapping.x(hertz)
            label.textContent = value
            if (unit.length > 0) {label.setAttribute("unit", unit)} else {label.removeAttribute("unit")}
        }
        lifecycle.ownAll(rate.subscribe(update), sync.subscribe(update), project.bpm.subscribe(update))
        update()
        return control
    }

    export const create = (context: PluginEditorContext): Result => {
        const {value, toggle, stack, tabbed} = SamplerStacks
        const number = (name: string): PluginEditorContext.Parameter<number> => context.parameters.number(name)
        const boolean = (name: string): PluginEditorContext.Parameter<boolean> => context.parameters.boolean(name)
        const [voices, glide, octave, transpose, tune, filterType, cutoff, resonance, volume, panning, mono] =
            ["voices", "glide", "octave", "transpose", "tune", "filterType", "cutoff", "resonance", "volume", "panning", "mono"]
                .map(number)
        const legato = boolean("legato")
        const highlights: SamplerStacks.Highlights = new Map()
        const envelope = (prefix: string): ReadonlyArray<SamplerStacks.Cell> =>
            ["delay", "attack", "hold", "decay", "sustain", "release"].map(name => value(context, number(`${prefix}.${name}`)))
        const lfoRate = (prefix: string): PluginEditorContext.Parameter<number> => number(`${prefix}.rate`)
        const lfo = (prefix: string): ReadonlyArray<SamplerStacks.Cell> => {
            const rate = lfoRate(prefix)
            return [value(context, number(`${prefix}.shape`)),
                {name: rate.name, control: rateControl(context, rate, boolean(`${prefix}.sync`)), key: rate},
                value(context, number(`${prefix}.delay`)), value(context, number(`${prefix}.fade`)),
                toggle(context, boolean(`${prefix}.sync`)), toggle(context, boolean(`${prefix}.restart`))]
        }
        const envelopes = tabbed("blue", 2,
            [{name: "Amp Envelope", cells: envelope("ampEnvelope")}, {name: "Mod Envelope", cells: envelope("modEnvelope")}], highlights)
        const oscillators = tabbed("purple", 2, [{name: "LFO 1", cells: lfo("lfoA")}, {name: "LFO 2", cells: lfo("lfoB")}], highlights)
        const sourceTabs: ReadonlyArray<Optional<HTMLElement>> = [...envelopes.tabs, ...oscillators.tabs]
        const {Target} = SamplerModulation
        const targetParameters = new Map<int, PluginEditorContext.Parameter<number>>([
            [Target.Pitch, tune], [Target.Cutoff, cutoff], [Target.Resonance, resonance], [Target.Gain, volume],
            [Target.Panning, panning], [Target.LfoARate, lfoRate("lfoA")], [Target.LfoBRate, lfoRate("lfoB")]
        ])
        return {
            stacks: [
                stack("orange", "Play", 2, [
                    value(context, voices), value(context, octave), value(context, glide), value(context, transpose),
                    toggle(context, legato), value(context, tune)
                ], highlights),
                stack("yellow", "Filter", 1, [value(context, filterType), value(context, cutoff), value(context, resonance)], highlights),
                stack("green", "Mix", 1, [value(context, volume), value(context, panning), value(context, mono)], highlights),
                envelopes.element,
                oscillators.element
            ],
            highlight: (source: int, target: int, enabled: boolean): void => {
                sourceTabs[source]?.classList.toggle("highlight", enabled)
                const parameter = targetParameters.get(target)
                if (isDefined(parameter)) {SamplerStacks.highlight(highlights, parameter, enabled)}
            }
        }
    }
}
