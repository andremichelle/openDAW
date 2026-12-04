import css from "./ChordKeysEditor.sass?inline"
import {int, isInstanceOf} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Harmony, MidiKeys} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {ChordKeys} from "./ChordKeys"
import {ChordKeysKeyboard} from "./ChordKeysKeyboard"

const className = Html.adoptStyleSheet(css, "ChordKeysEditor")

const Octaves: int = 3
const Degrees: ReadonlyArray<int> = [1, 2, 3, 4, 5, 6, 7]

// Chord Keys' controls area: root, scale, follow and voice leading, the sounding chord on a keyboard and the degrees
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, ui, theme, project, edit} = context
    const factory = DefaultFactory.of(context)
    const root = parameters.number("root")
    const scale = parameters.number("scale")
    const follow = parameters.boolean("follow")
    const voiceLeading = parameters.boolean("voiceLeading")
    const currentKey = (): Harmony.Key => follow.getValue()
        ? project.keyAt(project.position.getValue()) : ChordKeys.keyOf(root.getValue(), scale.getValue())
    const state: { sounding: ReadonlyArray<int>, degree: int, helperMask: int, outputLow: int, lastKeyName: string } =
        {sounding: [], degree: 0, helperMask: 0, outputLow: 48, lastKeyName: ""}
    const chordName: HTMLElement = <div className="chord-name"/>
    const degreeNames: ReadonlyArray<HTMLElement> = Degrees.map(() => <span/>)
    const fullNames: Array<string> = Degrees.map(() => "")
    const degreeCells: ReadonlyArray<HTMLElement> = degreeNames.map((name, index) => (
        <div><span className="number">{String(index + 1)}</span>{name}</div>
    ))
    const keyboard = factory.canvas(({context, width, height}) => ChordKeysKeyboard.draw(theme, context, width, height,
        state.outputLow, Octaves, pitch => state.sounding.includes(pitch), () => ""))
    const select = (parameter: PluginEditorContext.Parameter<number>, names: ReadonlyArray<string>, wide: boolean) => (
        <div className={Html.buildClassList("parameter", "select", wide && "wide")}>
            <div className="name">{parameter.name}</div>
            {factory.parameterDropDown(parameter, names)}
        </div>
    )
    const toggle = (parameter: PluginEditorContext.Parameter<boolean>) => {
        const checkbox = factory.checkbox(parameter, {icon: "Checkbox"}, {framed: false, color: "shadow", activeColor: "green"})
        return (
            <div className="parameter switch" onclick={(event: MouseEvent) => {
                if (isInstanceOf(event.target, Node) && checkbox.contains(event.target)) {return}
                edit(() => parameter.setValue(!parameter.getValue()))
            }}>
                <div className="name">{parameter.name}</div>
                {checkbox}
            </div>
        )
    }
    const rootControl = select(root, MidiKeys.Names.English, false)
    const scaleControl = select(scale, MidiKeys.StockScales.map(({name}) => name), true)
    const updateChord = () => {
        const key = currentKey()
        const playing = state.sounding.length > 0 && state.degree > 0
        if (playing) {
            chordName.textContent = ChordKeys.nameOf(key, state.degree, state.helperMask, Math.min(...state.sounding))
        }
        chordName.classList.toggle("sounding", playing)
        degreeCells.forEach((cell, index) => cell.classList.toggle("active", playing && index + 1 === state.degree))
        keyboard.update()
    }
    const updateKey = () => {
        const key = currentKey()
        degreeNames.forEach((name, index) => {
            fullNames[index] = ChordKeys.chordOf(key, index + 1, 0).mapOr(chord => Harmony.chordName(chord), "")
            name.textContent = fullNames[index].replace("aug", "+").replace("dim", "°")
        })
        if (state.sounding.length === 0) {chordName.textContent = fullNames[0]}
        rootControl.classList.toggle("disabled", follow.getValue())
        scaleControl.classList.toggle("disabled", follow.getValue())
        updateChord()
    }
    lifecycle.ownAll(
        project.integers(0, array => {
            const pitches: Array<int> = []
            for (let word = 0; word < 4; word++) {
                for (let bit = 0; bit < 32; bit++) {
                    if ((array[2 + word] & (1 << bit)) !== 0) {pitches.push(word * 32 + bit)}
                }
            }
            if (pitches.length === state.sounding.length && pitches.every((pitch, index) => pitch === state.sounding[index])
                && state.degree === array[0] && state.helperMask === array[1]) {return}
            state.sounding = pitches
            state.degree = array[0]
            state.helperMask = array[1]
            if (pitches.length > 0) {
                const lowest = Math.min(...pitches)
                const highest = Math.max(...pitches)
                if (lowest < state.outputLow || highest >= state.outputLow + Octaves * 12) {
                    state.outputLow = Math.min(Math.max(lowest - lowest % 12, 0), 128 - Octaves * 12)
                }
            }
            updateChord()
        }),
        root.subscribe(updateKey),
        scale.subscribe(updateKey),
        follow.subscribe(updateKey),
        project.subscribeToKeys(updateKey),
        project.position.subscribe(() => {
            if (!follow.getValue()) {return}
            const name = Harmony.keyName(currentKey())
            if (name === state.lastKeyName) {return}
            state.lastKeyName = name
            updateKey()
        }),
        ...degreeCells.map((cell, index) => ui.tooltip(cell, () => fullNames[index]))
    )
    updateKey()
    return (
        <div className={className}>
            {rootControl}
            {scaleControl}
            {toggle(follow)}
            {toggle(voiceLeading)}
            <div className="keys">
                {chordName}
                {keyboard.element}
            </div>
            <div className="degrees">{degreeCells}</div>
            <div className="hint">White keys play the key's chords, held black keys add 7th, 9th, sus or inversion.</div>
        </div>
    )
}
