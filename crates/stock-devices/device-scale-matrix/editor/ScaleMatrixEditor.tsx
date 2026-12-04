import css from "./ScaleMatrixEditor.sass?inline"
import {int, isDefined, Nullable} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import {Harmony, MidiKeys} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {ScaleMatrix} from "./ScaleMatrix"

const className = Html.adoptStyleSheet(css, "ScaleMatrixEditor")

// Scale Matrix's controls area: the key, follow, the input to output grid (a click edits the custom grid), root and scale
export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, parameters, fields, theme, project, edit} = context
    const factory = DefaultFactory.of(context)
    const root = parameters.number("root")
    const scale = parameters.number("scale")
    const follow = parameters.boolean("follow")
    const custom = Array.from({length: 12}, (_, index) => fields.number(`custom.${index}`))
    const isCustom = () => scale.getValue() === ScaleMatrix.CustomScale
    const currentKey = (): Harmony.Key => follow.getValue()
        ? project.keyAt(project.position.getValue()) : ScaleMatrix.keyOf(root.getValue(), scale.getValue())
    const outputClass = (input: int, key: Harmony.Key): Nullable<int> =>
        ScaleMatrix.outputClass(input, key, isCustom(), step => custom[step].getValue())
    const parameterInput = (parameter: PluginEditorContext.Parameter<number>) => (
        <div className="parameter">
            <div className="name">{parameter.name}</div>
            {factory.parameterLabel(parameter, {align: "end"})}
        </div>
    )
    const keyName: HTMLElement = <span/>
    const state = {activity: 0}
    const display = factory.canvas(({context, width, height}) => {
        const cell = Math.floor(Math.min(width, height) / 12)
        const gap = Math.max(1, Math.round(cell * 0.12))
        const key = currentKey()
        keyName.textContent = isCustom() ? `${MidiKeys.Names.English[key.root]} Custom` : Harmony.keyName(key)
        context.clearRect(0, 0, width, height)
        context.fillStyle = theme.color("panelBackgroundDark")
        context.fillRect(0, 0, cell * 12, cell * 12)
        const active = theme.color("orange", 0.75)
        const playing = theme.color("orange")
        const white = theme.color("shadow", 0.25)
        const black = theme.color("shadow", 0.08)
        const heldWhite = theme.color("shadow", 0.4)
        const heldBlack = theme.color("shadow", 0.2)
        for (let column = 0; column < 12; column++) {
            const input = (key.root + column) % 12
            const output = outputClass(input, key)
            const held = (state.activity & (1 << input)) !== 0
            for (let row = 0; row < 12; row++) {
                const pitchClass = (key.root + row) % 12
                const isBlack = MidiKeys.isBlackKey(input) && MidiKeys.isBlackKey(pitchClass)
                context.fillStyle = pitchClass === output
                    ? (held && (state.activity & (1 << (12 + pitchClass))) !== 0 ? playing : active)
                    : held ? (isBlack ? heldBlack : heldWhite) : isBlack ? black : white
                context.fillRect(column * cell + gap, (11 - row) * cell + gap, cell - gap * 2, cell - gap * 2)
            }
        }
    })
    const canvas = display.element
    const cells: HTMLElement = <div className="cells">{canvas}</div>
    const toggleCell = (event: PointerEvent) => {
        const rect = canvas.getBoundingClientRect()
        const cell = rect.width / 12
        const column = Math.floor((event.clientX - rect.left) / cell)
        const row = 11 - Math.floor((event.clientY - rect.top) / cell)
        if (column < 0 || column > 11 || row < 0 || row > 11) {return}
        const key = currentKey()
        const input = (key.root + column) % 12
        const target = (key.root + row) % 12
        const offsetOf = (from: int, to: Nullable<int>): int => isDefined(to)
            ? ((to - from + 6) % 12 + 12) % 12 - 6 : ScaleMatrix.Mute
        const fieldOf = (pitchClass: int) => custom[((pitchClass - key.root) % 12 + 12) % 12]
        edit(() => {
            if (!isCustom()) {
                for (let pitchClass = 0; pitchClass < 12; pitchClass++) {
                    fieldOf(pitchClass).setValue(offsetOf(pitchClass, outputClass(pitchClass, key)))
                }
                scale.setValue(ScaleMatrix.CustomScale)
            }
            fieldOf(input).setValue(offsetOf(input, outputClass(input, key) === target ? null : target))
        })
    }
    lifecycle.ownAll(
        project.integers(0, array => {
            if (state.activity === array[0]) {return}
            state.activity = array[0]
            display.update()
        }),
        Events.subscribe(canvas, "pointerdown", toggleCell),
        ...custom.map(field => field.subscribe(display.update)),
        Html.watchResize(cells, () => {
            const size = `${cells.clientHeight}px`
            canvas.style.width = size
            canvas.style.height = size
        }),
        root.subscribe(display.update),
        scale.subscribe(display.update),
        follow.subscribe(display.update),
        project.subscribeToKeys(display.update),
        project.position.subscribe(() => {if (follow.getValue()) {display.update()}})
    )
    return (
        <div className={className}>
            <div className="matrix">
                <header>
                    {keyName}
                    <div className="follow">
                        <span>{follow.name}</span>
                        {factory.checkbox(follow, {icon: "Checkbox"}, {framed: false, color: "shadow", activeColor: "green", pointer: false})}
                    </div>
                </header>
                {cells}
            </div>
            <div className="parameters">
                {parameterInput(root)}
                {parameterInput(scale)}
            </div>
        </div>
    )
}
