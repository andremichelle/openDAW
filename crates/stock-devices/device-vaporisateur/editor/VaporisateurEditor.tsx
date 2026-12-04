import css from "./VaporisateurEditor.sass?inline"
import {DefaultObservableValue, Func, int, isDefined} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {Displays} from "./Displays"
import {Logo} from "./Logo"

const className = Html.adoptStyleSheet(css, "VaporisateurEditor")

const Waveforms: ReadonlyArray<PluginEditorContext.Choice> = [
    {value: 0, label: "Sine", icon: "Sine"}, {value: 1, label: "Triangle", icon: "Triangle"},
    {value: 2, label: "Sawtooth", icon: "Sawtooth"}, {value: 3, label: "Square", icon: "Square"}
]

// Vaporisateur's controls area: play mode and unison, the oscillators and noise, filter, LFO and envelope
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, ui, project, theme} = context
    const factory = DefaultFactory.of(context)
    const number = (path: string) => parameters.number(path)
    const label = (parameter: PluginEditorContext.Parameter<number>, threshold?: number) => [
        <h3>{parameter.name}</h3>,
        factory.parameterLabel(parameter, {guide: isDefined(threshold) ? {snap: {threshold}} : undefined})
    ]
    const waveformSelector = (parameter: PluginEditorContext.Parameter<number>) => [
        <h3>{parameter.name}</h3>,
        ui.parameter(factory.radioGroup(parameter, Waveforms, {framed: false, className: "small"}), parameter, {change: false})
    ]
    const display = (paint: Func<Displays.Painting, void>, ...observed: ReadonlyArray<PluginEditorContext.Parameter<number>>) => {
        const canvas = factory.canvas(painting => paint(Displays.paintingOf(painting)))
        observed.forEach(parameter => lifecycle.own(parameter.catchupAndSubscribe(canvas.update)))
        return canvas
    }
    const waveformDisplay = (parameter: PluginEditorContext.Parameter<number>) =>
        display(painting => Displays.waveform(painting, theme, Displays.waveformOf(parameter.getControlledValue())), parameter)
    const oscIndex = lifecycle.own(new DefaultObservableValue<int>(0))
    const oscillatorSelector = (): HTMLElement => {
        const elements: ReadonlyArray<HTMLElement> = ["A", "B"].map((name, index) => (
            <span onclick={() => oscIndex.setValue(index)}>{name}</span>
        ))
        lifecycle.own(oscIndex.catchupAndSubscribe(owner =>
            elements.forEach((element, index) => element.classList.toggle("active", index === owner.getValue()))))
        return <div className="oscillator-selector">{elements}</div>
    }
    const oscillatorView = (index: int): ReadonlyArray<HTMLElement> => {
        const path = (name: string) => `oscillators.${index}.${name}`
        return [
            <header>{waveformDisplay(number(path("waveform"))).element}</header>,
            oscillatorSelector(),
            <div>{waveformSelector(number(path("waveform")))}</div>,
            <div>{label(number(path("octave")))}</div>,
            <div>{label(number(path("tune")), 0.5)}</div>,
            <div>{label(number(path("volume")))}</div>
        ]
    }
    const noiseView = (): ReadonlyArray<HTMLElement> => [
        <header>{display(painting => Displays.waveform(painting, theme, x => Displays.smoothNoise(x, 32))).element}</header>,
        oscillatorSelector(),
        <div>{label(number("noise.attack"))}</div>,
        <div>{label(number("noise.hold"))}</div>,
        <div>{label(number("noise.release"))}</div>,
        <div>{label(number("noise.volume"))}</div>
    ]
    const views = [oscillatorView(0), oscillatorView(1), noiseView()]
    const oscillatorGroup: HTMLElement = <div className="group"/>
    lifecycle.own(oscIndex.catchupAndSubscribe(owner => replaceChildren(oscillatorGroup, ...views[owner.getValue()])))
    const filter = display(Displays.filter(theme, number("cutoff"), number("resonance"), number("filterOrder")),
        number("cutoff"), number("resonance"), number("filterOrder"))
    const envValues = new Float32Array(32).fill(-1)
    const envelope = display(Displays.envelope(theme, number("sustain"), envValues), number("sustain"))
    lifecycle.own(project.floats(0, phases => {
        for (let i = 0; i < phases.length; i++) {
            const phase = phases[i]
            if (phase === -1) {
                envValues[i] = -1
                break
            }
            envValues[i] = phase * 0.25
        }
        envelope.update()
    }))
    return (
        <div className={className}>
            <div className="label unisono-section"/>
            <div className="label oscillator-section"/>
            <div className="label filter-section"/>
            <div className="label lfo-section"/>
            <div className="label env-section"/>
            <div className="group">
                <Logo/>
                <div/>
                <div>
                    <h3>Play-Mode</h3>
                    {factory.radioGroup(number("voicingMode"), [{value: 0, label: "MONO"}, {value: 1, label: "POLY"}],
                        {framed: false, className: "small"})}
                </div>
                <div>{label(number("glideTime"))}</div>
                <div className="unisono-section">{label(number("unisonCount"))}</div>
                <div className="unisono-section">{label(number("unisonDetune"), 0.5)}</div>
                <div className="unisono-section">{label(number("unisonStereo"))}</div>
            </div>
            {oscillatorGroup}
            <div className="group">
                <header>{filter.element}</header>
                <div/>
                <div>{label(number("cutoff"))}</div>
                <div>{label(number("resonance"))}</div>
                <div>{label(number("filterEnvelope"), 0.5)}</div>
                <div>{label(number("filterKeyboard"), 0.5)}</div>
                <div>{label(number("filterOrder"), 0.5)}</div>
            </div>
            <div className="group">
                <header>{waveformDisplay(number("lfo.waveform")).element}</header>
                <div/>
                <div>{waveformSelector(number("lfo.waveform"))}</div>
                <div>{label(number("lfo.rate"))}</div>
                <div>{label(number("lfo.targetTune"), 0.5)}</div>
                <div>{label(number("lfo.targetCutoff"), 0.5)}</div>
                <div>{label(number("lfo.targetVolume"), 0.5)}</div>
            </div>
            <div className="group">
                <header>{envelope.element}</header>
                <div/>
                <div>{label(number("attack"))}</div>
                <div>{label(number("decay"))}</div>
                <div>{label(number("sustain"))}</div>
                <div>{label(number("release"))}</div>
            </div>
        </div>
    )
}
