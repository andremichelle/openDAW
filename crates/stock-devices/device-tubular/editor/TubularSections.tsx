import {int} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {DxEnvelopeEditor} from "./DxEnvelopeEditor"
import {SectionControls} from "./SectionControls"
import {Spectrum} from "../../device-neural-amp/editor/Spectrum"
import {Tubular} from "./Tubular"
import {TubularAlgorithmDisplay} from "./TubularAlgorithmDisplay"
import {TubularFilterDisplay} from "./TubularFilterDisplay"
import {TubularLfoDisplay} from "./TubularLfoDisplay"
import {TubularScalingDisplay} from "./TubularScalingDisplay"

const {band, display, label, radio, iconRadio, stack, switchControl} = SectionControls

// Tubular's tab sections, each in the section grid
export namespace TubularSections {
    // the algorithm as a drawn diagram with Algorithm, Feedback and Osc Sync, and all six operators (level and switch)
    export const algorithm = (context: PluginEditorContext) => {
        const number = (path: string) => context.parameters.number(path)
        return (
            <div className="section-grid rows-3">
                {band("orange", [1, 2], [5, 8], "ALGO")}
                {band("blue", [2, 4], [5, 8], "LEVELS")}
                {display([1, 4], [1, 5], <TubularAlgorithmDisplay context={context} algorithm={number("algorithm")} box={13}
                                                                  padding={6} labels={true}/>)}
                {label(context, number("algorithm"))}
                {label(context, number("feedback"))}
                {radio(context, "Osc Sync", number("oscKeySync"), ["OFF", "ON"])}
                {Array.from({length: 6}, (_, index) => stack(context, `OP ${index + 1}`, number(`operators.${index}.outputLevel`),
                    number(`operators.${index}.enabled`), `Operator ${index + 1} on/off`))}
            </div>
        )
    }

    export const lfo = (context: PluginEditorContext) => {
        const factory = DefaultFactory.of(context)
        const number = (path: string) => context.parameters.number(path)
        const flipped = (name: string): HTMLElement => <span className="flipped">{factory.icon(name)}</span>
        return (
            <div className="section-grid rows-4">
                {band("blue", [1, 2], [6, 8], "WAVE")}
                {band("purple", [2, 5], [6, 8], "LFO")}
                {display([1, 5], [1, 6], <TubularLfoDisplay context={context} wave={number("lfo.wave")} speed={number("lfo.speed")}
                                                            delay={number("lfo.delay")}/>)}
                {iconRadio(context, number("lfo.wave"), [
                    {value: 0, label: "Triangle", tooltip: "Triangle", icon: "Triangle"},
                    {value: 1, label: "Saw Down", tooltip: "Saw Down", element: flipped("Sawtooth")},
                    {value: 2, label: "Saw Up", tooltip: "Saw Up", icon: "Sawtooth"},
                    {value: 3, label: "Square", tooltip: "Square", icon: "Square"},
                    {value: 4, label: "Sine", tooltip: "Sine", icon: "Sine"},
                    {value: 5, label: "Sample & Hold", tooltip: "Sample & Hold", icon: "Random"}
                ], 2)}
                {label(context, number("lfo.speed"), "Speed")}
                {label(context, number("lfo.delay"), "Delay")}
                {label(context, number("lfo.pmDepth"), "PM Depth")}
                {label(context, number("lfo.amDepth"), "AM Depth")}
                {label(context, number("pitchModSens"), "PM Sens")}
                {radio(context, "Key Sync", number("lfo.sync"), ["OFF", "ON"])}
            </div>
        )
    }

    // one operator (panel index 0-5): oscillator, envelope rates and levels with sensitivity, keyboard level scaling
    export const operator = (context: PluginEditorContext, index: int) => {
        const {lifecycle} = context
        const at = `operators.${index}`
        const number = (path: string) => context.parameters.number(path)
        const op = (name: string) => number(`${at}.${name}`)
        const algorithm = number("algorithm")
        const rates = [op("rate1"), op("rate2"), op("rate3"), op("rate4")]
        const levels = [op("level1"), op("level2"), op("level3"), op("level4")]
        const caption: HTMLElement = <h3 className="caption"/>
        lifecycle.own(algorithm.catchupAndSubscribe(() => {
            const {carrier, targets, feedback} = Tubular.roles(algorithm.getValue())[index]
            const role = carrier ? "Carrier" : `Mod → OP ${targets.join(",")}`
            caption.textContent = `${role}${feedback ? " · FB" : ""}`
        }))
        return (
            <div className="section-grid rows-4">
                {band("blue", [1, 2], [2, 8], "OSC")}
                {band("purple", [2, 4], [2, 6])}
                {band("yellow", [2, 4], [6, 8], "SENS")}
                {band("green", [4, 5], [2, 8], "SCALE")}
                <div className="title grid-rows-1-2 grid-columns-1-2">
                    <h3 className="head color-blue">{`OPERATOR ${index + 1}`}</h3>
                    {caption}
                </div>
                {display([2, 4], [1, 2], <DxEnvelopeEditor context={context} rates={rates} levels={levels}/>)}
                {display([4, 5], [1, 2], <TubularScalingDisplay context={context} operator={at}/>)}
                {label(context, op("coarse"), "Coarse")}
                {label(context, op("fine"), "Fine")}
                {label(context, op("detune"), "Detune")}
                {label(context, op("outputLevel"), "Level")}
                {radio(context, "Mode", op("mode"), ["RATIO", "FIXED"])}
                {switchControl(context, "Switch", op("enabled"), "Operator on/off")}
                {rates.map((rate, stage) => label(context, rate, `Rate ${stage + 1}`))}
                {label(context, op("ampModSens"), "AMS")}
                {label(context, op("velocitySens"), "Velocity")}
                {levels.map((level, stage) => label(context, level, `Level ${stage + 1}`))}
                {label(context, op("rateScaling"), "Rate Scl")}
                <div/>
                {label(context, op("leftCurve"), "L Curve")}
                {label(context, op("leftDepth"), "L Depth")}
                {label(context, op("breakPoint"), "Break Pt")}
                {label(context, op("rightDepth"), "R Depth")}
                {label(context, op("rightCurve"), "R Curve")}
            </div>
        )
    }

    export const out = (context: PluginEditorContext) => {
        const number = (path: string) => context.parameters.number(path)
        return (
            <div className="section-grid rows-3">
                {band("orange", [1, 2], [5, 8], "VOICE")}
                {band("blue", [2, 3], [5, 8], "MASTER")}
                {band("green", [3, 4], [5, 8], "FILTER")}
                {display([1, 3], [1, 5], Spectrum.create(context))}
                {display([3, 4], [1, 5], <TubularFilterDisplay context={context} cutoff={number("cutoff")} resonance={number("resonance")}/>)}
                <div className="centered grid-columns-5-8">
                    {radio(context, "Play-Mode", number("voicingMode"), ["MONO", "POLY"])}
                </div>
                {label(context, number("volume"))}
                {label(context, number("transpose"))}
                {label(context, number("tune"))}
                {label(context, number("cutoff"))}
                {label(context, number("resonance"))}
            </div>
        )
    }

    // the pitch envelope (level 50 = no shift) beside its rates and levels
    export const pitch = (context: PluginEditorContext) => {
        const number = (path: string) => context.parameters.number(path)
        const rates = [1, 2, 3, 4].map(stage => number(`pitchEnvelope.rate${stage}`))
        const levels = [1, 2, 3, 4].map(stage => number(`pitchEnvelope.level${stage}`))
        return (
            <div className="section-grid rows-4">
                {band("blue", [1, 5], [6, 8], "STAGES")}
                {display([1, 5], [1, 6], <DxEnvelopeEditor context={context} rates={rates} levels={levels} centred={true}/>)}
                {rates.flatMap((rate, index) => [
                    label(context, rate, `Rate ${index + 1}`),
                    label(context, levels[index], `Level ${index + 1}`)
                ])}
            </div>
        )
    }
}
