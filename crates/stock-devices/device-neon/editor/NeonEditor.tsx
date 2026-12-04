import css from "./NeonEditor.sass?inline"
import {DefaultObservableValue, Errors, int, tryCatch} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {CzSysex} from "./CzSysex"
import {NeonPreset} from "./NeonPreset"
import {EnvelopeEditor} from "./EnvelopeEditor"
import {WaveDisplay} from "./WaveDisplay"

const className = Html.adoptStyleSheet(css, "NeonEditor")

const LineSelect = ["1", "2", "1+1'", "1+2'"]
const EnvelopeFields = ["rate1", "rate2", "rate3", "rate4", "rate5", "rate6", "rate7", "rate8",
    "level1", "level2", "level3", "level4", "level5", "level6", "level7", "level8", "sustain", "end"]

// Neon's controls area: line select, mode and play mode, the global knobs and the vibrato on the left, the selected
// line's waves, key follows and envelopes on the right
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, fields, ui, edit} = context
    const factory = DefaultFactory.of(context)
    const number = (path: string) => parameters.number(path)
    const knob = (path: string, label?: string) => factory.knob(number(path), {label, anchor: 0.0})
    const radioCell = (title: string, path: string, choices: ReadonlyArray<PluginEditorContext.Choice>, size: int,
                       span?: int) => (
        <div className={Html.buildClassList("cell", span === 2 && "span-2")}>
            <h5>{title}</h5>
            {factory.radioGroup(number(path), choices, {framed: false, className: `radios size-${size}`})}
        </div>
    )
    const flipped = (name: string): HTMLElement => <span className="flipped">{factory.icon(name)}</span>
    const waveCell = (title: string, parameter: PluginEditorContext.Parameter<number>, offValue: boolean) => {
        const name: HTMLElement = <span className="wave-name"/>
        lifecycle.own(parameter.catchupAndSubscribe(() => name.textContent = parameter.getPrintValue().value))
        return (
            <div className="cell">
                <h5>{title}</h5>
                {ui.parameter(<div className="wave-frame">{WaveDisplay(context, parameter, offValue)}</div>, parameter)}
                {name}
            </div>
        )
    }
    const loadPreset = () => context.services.openFiles({types: [{description: "Casio CZ SysEx", accept: {"application/octet-stream": [".syx"]}}]})
        .then(async ([file]) => {
            const bytes = new Uint8Array(await file.arrayBuffer())
            const decoded = tryCatch(() => CzSysex.decode(bytes))
            if (decoded.status === "failure") {
                console.warn("Not a Casio CZ tone dump:", file.name, decoded.error)
                return
            }
            const name = file.name.replace(/\.syx$/i, "")
            edit(() => {
                NeonPreset.apply(path => fields.number(path), decoded.value)
                fields.string("label").setValue(name)
            })
        }, error => {if (!Errors.isAbort(error)) {console.warn(error)}})
    ui.deviceMenu(() => [{label: "Load Casio CZ .syx…", separatorBefore: true, action: () => {loadPreset()}}], {last: true})
    const copyLine = (from: 0 | 1, to: 0 | 1) => edit(() => {
        ["wave1", "wave2", "dcwKeyFollow", "dcaKeyFollow"].forEach(name =>
            fields.number(`lines.${to}.${name}`).setValue(fields.number(`lines.${from}.${name}`).getValue()))
        for (let kind = 0; kind < 3; kind++) {
            EnvelopeFields.forEach(name => fields.number(`envelopes.${to * 3 + kind}.${name}`)
                .setValue(fields.number(`envelopes.${from * 3 + kind}.${name}`).getValue()))
        }
    })
    const lineIndex = lifecycle.own(new DefaultObservableValue<int>(0))
    const lineView = (index: 0 | 1): ReadonlyArray<HTMLElement> => {
        const other: 0 | 1 = index === 0 ? 1 : 0
        const copyButton: HTMLElement = <span className="copy-button" onclick={() => copyLine(index, other)}>{`→ L${other + 1}`}</span>
        lifecycle.own(ui.tooltip(copyButton, () =>
            `Copy waves, key follows and all three envelopes of line ${index + 1} to line ${other + 1} (undoable)`))
        return [
            waveCell("Wave 1", number(`lines.${index}.wave1`), false),
            waveCell("Wave 2", number(`lines.${index}.wave2`), true),
            knob(`lines.${index}.dcwKeyFollow`, "KF DCW"),
            knob(`lines.${index}.dcaKeyFollow`, "KF DCA"),
            <div className="cell copy-cell">{copyButton}</div>
        ]
    }
    const lineViews = [lineView(0), lineView(1)]
    const lineCells: HTMLElement = <div className="group"/>
    lifecycle.own(lineIndex.catchupAndSubscribe(owner => replaceChildren(lineCells, ...lineViews[owner.getValue()])))
    return (
        <div className={className}>
            <div className="block left">
                <div className="label play-section"/>
                <div className="label vibrato-section"/>
                <div className="label mode-section"/>
                {radioCell("Line", "lineSelect", LineSelect.map((label, index) => ({value: index, label})), 8, 2)}
                {radioCell("Mode", "modulation", [
                    {value: 0, label: "Off", tooltip: "Off", icon: "Sine"},
                    {value: 1, label: "Ring", tooltip: "Ring", icon: "Ring"},
                    {value: 2, label: "Noise", tooltip: "Noise", icon: "Noise"}
                ], 12)}
                {knob("detune")}
                {radioCell("Play-Mode", "voicingMode", [{value: 0, label: "MONO"}, {value: 1, label: "POLY"}], 8)}
                {knob("octave")}
                {knob("tune")}
                {knob("glideTime", "Glide time")}
                {radioCell("Vibrato", "vibrato.wave", [
                    {value: 0, label: "Triangle", tooltip: "Triangle", icon: "Triangle"},
                    {value: 1, label: "Saw Up", tooltip: "Saw Up", icon: "Sawtooth"},
                    {value: 2, label: "Saw Down", tooltip: "Saw Down", element: flipped("Sawtooth")},
                    {value: 3, label: "Square", tooltip: "Square", icon: "Square"}
                ], 9)}
                {knob("vibrato.delay", "Delay")}
                {knob("vibrato.rate", "Rate")}
                {knob("vibrato.depth", "Depth")}
            </div>
            <div className="block right">
                <div className="line-tabs">
                    {factory.radioGroup(lineIndex, [{value: 0, label: "LINE 1"}, {value: 1, label: "LINE 2"}],
                        {framed: false, className: "tabs"})}
                </div>
                <div className="line-body">
                    <div className="cells">{lineCells}</div>
                    <div className="envelopes">{EnvelopeEditor({context, lineIndex})}</div>
                </div>
            </div>
        </div>
    )
}
