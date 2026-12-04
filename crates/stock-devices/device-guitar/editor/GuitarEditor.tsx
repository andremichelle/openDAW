import css from "./GuitarEditor.sass?inline"
import {Arrays, clamp, DefaultObservableValue, int, Option, Terminator} from "@opendaw/lib-std"
import {createElement, replaceChildren} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import {Guitar} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {FretDisplay} from "./FretDisplay"
import {GuitarPatterns} from "./GuitarPatterns"
import {GuitarStepGrid} from "./GuitarStepGrid"
import {GuitarFields} from "./GuitarFields"

const className = Html.adoptStyleSheet(css, "GuitarEditor")
const PatternType = "guitar-pattern"
const ShapeCount = 16

type Cell = { u: int, v: int }

// Guitar's controls area: the fretboard, the pattern sequencer and the strum, play, neck, pick, string and out controls
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, fields, ui, project, clipboard} = context
    const factory = DefaultFactory.of(context)
    const number = (path: string) => parameters.number(path)
    const [slot, chord, position] = [number("slot"), number("chord"), number("position")]
    const page = lifecycle.own(new DefaultObservableValue<int>(0))
    const lane = lifecycle.own(new DefaultObservableValue<int>(0))
    const brush = lifecycle.own(new DefaultObservableValue<int>(GuitarPatterns.Down))
    const place = ({u: column, v: row}: Cell) => `row-${row + 1} column-${column + 1}`
    const namesOf = (parameter: PluginEditorContext.Parameter<number>, count: int): ReadonlyArray<string> =>
        Arrays.create(index => parameter.stringMapping.x(index).value, count)
    const dragControl = (path: string, cell: Cell) => (
        <div className={`control ${place(cell)}`}>
            <h3>{number(path).name}</h3>
            {factory.parameterLabel(number(path))}
        </div>
    )
    const menuControl = (path: string, count: int, cell: Cell) => (
        <div className={`control ${place(cell)}`}>
            <h3>{number(path).name}</h3>
            {factory.parameterLabel(number(path), {menu: namesOf(number(path), count)})}
        </div>
    )
    const groove = () => fields.pointer("groove")
    const grooveName: HTMLElement = <label className="groove"/>
    lifecycle.own(groove().catchupAndSubscribe(pointer => grooveName.textContent = project.grooveName(pointer)))
    const grooveControl = (cell: Cell) => (
        <div className={`control groove ${place(cell)}`}>
            <h3>Groove</h3>
            {factory.grooveButton(groove, grooveName, {tinyTriangle: true, pointer: true})}
        </div>
    )
    const section = (name: string, color: string, rows: [int, int], edge: string) => [
        <section className={`${edge} rows-${rows[0]}-${rows[1]} color-${color}`}/>,
        <h3 className={`rotated ${edge} rows-${rows[0]}-${rows[1]} color-${color}`}>{name}</h3>
    ]
    const current = lifecycle.own(new DefaultObservableValue<int>(slot.getControlledValue()))
    lifecycle.own(slot.subscribe(() => current.setValue(slot.getControlledValue())))
    const numberField = (path: string) => fields.number(path)
    const currentPattern = () => GuitarPatterns.slot(numberField, current.getValue())
    const patternName: HTMLElement = <span/>
    const slotBound = lifecycle.own(new Terminator())
    const bindSlot = () => {
        slotBound.terminate()
        slotBound.own(currentPattern().library.catchupAndSubscribe(owner =>
            patternName.textContent = GuitarPatterns.nameOf(owner.getValue())))
    }
    lifecycle.own(current.subscribe(bindSlot))
    bindSlot()
    const lengthModel = GuitarFields.lengthModel(context, current, currentPattern)
    const libraryEntries = (): ReadonlyArray<PluginEditorContext.MenuEntry> => GuitarPatterns.Styles.map(style => ({
        label: style,
        children: () => GuitarPatterns.Library
            .map((pattern, index) => ({pattern, index}))
            .filter(({pattern}) => pattern.style === style)
            .map(({pattern, index}) => ({
                label: pattern.name, checked: index === currentPattern().library.getValue(),
                action: () => context.edit(() => GuitarPatterns.load(currentPattern(), index))
            }))
    }))
    const snapshotTemplate = GuitarPatterns.snapshot(currentPattern())
    const isSnapshot = (value: unknown): value is GuitarPatterns.Snapshot => clipboard.matches(snapshotTemplate, value)
    const pasteInto = (index: int) => (copied: GuitarPatterns.Snapshot) =>
        context.edit(() => GuitarPatterns.apply(GuitarPatterns.slot(numberField, index), copied))
    const copySlot = () => clipboard.write(PatternType, GuitarPatterns.snapshot(currentPattern()))
    const pasteFromMenu = () => clipboard.paste(PatternType, isSnapshot, pasteInto(current.getValue()))
    const patternEntries = (): ReadonlyArray<PluginEditorContext.MenuEntry> => [
        ...libraryEntries(),
        {label: "Copy Pattern", separatorBefore: true, action: copySlot},
        {label: "Paste Pattern", selectable: clipboard.pastable(PatternType, isSnapshot), action: pasteFromMenu},
        {label: "Clear Pattern", action: () => context.edit(() => GuitarPatterns.clear(currentPattern()))}
    ]
    const menuOrder: ReadonlyArray<int> = GuitarPatterns.Styles.flatMap(style => GuitarPatterns.Library
        .map((pattern, index) => ({pattern, index}))
        .filter(({pattern}) => pattern.style === style)
        .map(({index}) => index))
    const walkPattern = (delta: int) => {
        const at = menuOrder.indexOf(currentPattern().library.getValue())
        const next = at === -1 ? (delta > 0 ? 0 : menuOrder.length - 1) : (at + delta + menuOrder.length) % menuOrder.length
        context.edit(() => GuitarPatterns.load(currentPattern(), menuOrder[next]))
    }
    const brushes: HTMLElement = (
        <div className="brushes">
            {GuitarPatterns.Kinds.map(({kind, glyph, label}) => {
                const cell: HTMLElement = (
                    <div className={Html.buildClassList(
                        (kind === GuitarPatterns.Mute || kind === GuitarPatterns.Chuck || kind === GuitarPatterns.Stop
                            || kind === GuitarPatterns.Rest) && "quiet")} title={label}>{glyph}</div>
                )
                lifecycle.ownAll(
                    Events.subscribe(cell, "click", () => brush.setValue(kind)),
                    brush.catchupAndSubscribe(owner => cell.classList.toggle("active", owner.getValue() === kind)))
                return cell
            })}
        </div>
    )
    const chordName: HTMLElement = <span/>
    const shapeAt = (index: int) => Guitar.unpackShape(fields.number(`shapes.${index}`).getValue())
    const writeShape = (frets: ReadonlyArray<int>) => {
        const index = chord.getControlledValue()
        if (index > 0) {context.edit(() => fields.number(`shapes.${index - 1}`).setValue(Guitar.packShape(frets)))}
    }
    const openStrings = () => GuitarFields.openStrings(context)
    const chordTrackTab = (): Option<ReadonlyArray<int>> => project.chordAt(project.position.getValue())
        .map(({root, bits}) => Guitar.tab(root, bits, openStrings(), position.getControlledValue()))
    const chordEntries = (): ReadonlyArray<PluginEditorContext.MenuEntry> => [
        {label: "Chord Track", checked: chord.getControlledValue() === 0, action: () => context.edit(() => chord.setValue(0))},
        ...Arrays.create(index => {
            const frets = shapeAt(index)
            const label = Guitar.isEmptyShape(frets) ? `Shape ${index + 1}`
                : `Shape ${index + 1} · ${Guitar.shapeName(frets, openStrings())}`
            return {
                label, checked: chord.getControlledValue() === index + 1, separatorBefore: index === 0,
                action: () => context.edit(() => chord.setValue(index + 1))
            }
        }, ShapeCount),
        {
            label: "Copy Chord Track Voicing", separatorBefore: true,
            selectable: chord.getControlledValue() > 0 && chordTrackTab().nonEmpty(), action: () => chordTrackTab().ifSome(writeShape)
        },
        {
            label: "Clear Shape", selectable: chord.getControlledValue() > 0,
            action: () => writeShape(new Array<int>(Guitar.Strings).fill(Guitar.Muted))
        }
    ]
    lifecycle.own(chord.catchupAndSubscribe(owner => chordName.textContent =
        owner.getControlledValue() === 0 ? "Chord Track" : `Shape ${owner.getControlledValue()}`))
    const chordSelector: HTMLElement = ui.parameter(factory.menuButton(chordName, chordEntries,
        {tinyTriangle: true, color: "shadow", tooltip: "Chord source", pointer: true}), chord, {change: false})
    const lengthField: HTMLElement = <div className="field"/>
    replaceChildren(lengthField, <label>Length</label>,
        factory.numberInput(lengthModel, {maxChars: 2, guard: value => clamp(value, 1, GuitarPatterns.StepCount)}))
    const toolbar: HTMLElement = (
        <div className="toolbars">
            <div className="toolbar">
                <div className="field">
                    <label>{slot.name}</label>
                    {ui.parameter(factory.numberInput(slot, {
                        strings: slot.stringMapping, guard: value => clamp(value, 0, GuitarPatterns.SlotCount - 1)
                    }), slot, {change: false})}
                </div>
                <div className="field wide menu">
                    {factory.menuButton(patternName, patternEntries, {tinyTriangle: true, color: "dark", pointer: true, stretch: true})}
                </div>
                <div className="field">
                    <div className="group">
                        {factory.button("<", () => walkPattern(-1), {color: "blue", tooltip: "Previous library pattern"})}
                        {factory.button(">", () => walkPattern(1), {color: "blue", tooltip: "Next library pattern"})}
                    </div>
                    {factory.button("Clear", () => context.edit(() => GuitarPatterns.clear(currentPattern())),
                        {color: "green", tooltip: "Clear the pattern"})}
                </div>
                {lengthField}
            </div>
            <div className="toolbar">
                <div className="field wide">{brushes}</div>
                <div className="field">
                    <div className="group">
                        {factory.button("<", () => context.edit(() => GuitarPatterns.rotate(currentPattern(), 1)),
                            {color: "orange", tooltip: "Shift steps left"})}
                        {factory.button(">", () => context.edit(() => GuitarPatterns.rotate(currentPattern(), -1)),
                            {color: "orange", tooltip: "Shift steps right"})}
                    </div>
                </div>
                <div className="field pages">
                    <label>Page</label>
                    {factory.radioGroup(page, [0, 1, 2, 3].map(value => ({value, label: String(value + 1)})), {framed: false})}
                </div>
            </div>
        </div>
    )
    const sequencer: HTMLElement = (
        <div className="sequencer" tabIndex={-1}>
            {toolbar}
            <GuitarStepGrid context={context} page={page} lane={lane} brush={brush} slot={current}/>
        </div>
    )
    lifecycle.ownAll(
        clipboard.install(sequencer, PatternType, isSnapshot, {
            canCopy: () => document.activeElement === sequencer,
            canPaste: () => document.activeElement === sequencer,
            copy: () => Option.wrap(GuitarPatterns.snapshot(currentPattern())),
            paste: copied => pasteInto(current.getValue())(copied)
        }),
        ui.contextMenu(sequencer, () => {
            const label = `Slot ${current.getValue() + 1}`
            return [
                {label: `Copy ${label}`, action: copySlot},
                {label: `Paste into ${label}`, selectable: clipboard.pastable(PatternType, isSnapshot), action: pasteFromMenu}
            ]
        }))
    return (
        <div className={className}>
            <FretDisplay context={context} selector={chordSelector}/>
            {sequencer}
            <div className="labels">
                {section("STRUM", "blue", [1, 7], "first")}
                {section("PLAY", "purple", [7, 9], "middle")}
                {section("NECK", "orange", [9, 11], "last")}
                {dragControl("speed", {u: 0, v: 0})}
                {dragControl("speedVariation", {u: 1, v: 0})}
                {dragControl("velocity", {u: 0, v: 2})}
                {dragControl("velocityVariation", {u: 1, v: 2})}
                {grooveControl({u: 0, v: 4})}
                {dragControl("tilt", {u: 1, v: 4})}
                {menuControl("mode", 2, {u: 0, v: 6})}
                {menuControl("rate", 3, {u: 1, v: 6})}
                {menuControl("position", Guitar.PositionNames.length, {u: 0, v: 8})}
                {menuControl("tuning", Guitar.TuningNames.length, {u: 1, v: 8})}
            </div>
            <div className="labels">
                {section("PICK", "yellow", [1, 5], "first")}
                {section("STRING", "green", [5, 9], "middle")}
                {section("OUT", "cream", [9, 11], "last")}
                {menuControl("pick", 4, {u: 0, v: 0})}
                {dragControl("spot", {u: 1, v: 0})}
                {dragControl("pluck", {u: 0, v: 2})}
                {dragControl("pluckVariation", {u: 1, v: 2})}
                {dragControl("damping", {u: 0, v: 4})}
                {dragControl("dampingVariation", {u: 1, v: 4})}
                {dragControl("tension", {u: 0, v: 6})}
                {menuControl("body", 10, {u: 1, v: 6})}
                {dragControl("spread", {u: 0, v: 8})}
                {dragControl("volume", {u: 1, v: 8})}
            </div>
        </div>
    )
}
