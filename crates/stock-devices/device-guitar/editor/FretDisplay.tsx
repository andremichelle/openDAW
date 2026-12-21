import css from "./FretDisplay.sass?inline"
import {clamp, int, isDefined, Nullable, Terminator} from "@opendaw/lib-std"
import {createElement} from "@opendaw/lib-jsx"
import {Events, Html} from "@opendaw/lib-dom"
import {Guitar, Harmony, MidiKeys} from "@opendaw/lib-dsp"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"
import {GuitarFields} from "./GuitarFields"

const className = Html.adoptStyleSheet(css, "GuitarFretDisplay")

const Frets = 5
const MaxBase = Guitar.MaxFret - Frets + 1
const WheelStep = 40
const Inlays: ReadonlyArray<int> = [3, 5, 7, 9, 12, 15, 17, 19, 21, 24]
const Margin = {top: 14, left: 12, right: 14, bottom: 13}
const DragStep = 6
const ShapeCount = 16
// WASM CONTRACT: `AUDITION_FIELD` in device-guitar, `pitch << 3 | string` plucks one string, -1 lets go
const AuditionKey = 46

type Construct = {
    context: PluginEditorContext
    selector: HTMLElement
}

// the fretboard: the chord or shape played, the live strings, the tuning strip and a shape's editor
export const FretDisplay = ({context, selector}: Construct) => {
    const {lifecycle, parameters, fields, ui, theme, project} = context
    const factory = DefaultFactory.of(context)
    const [chord, tuningParameter, positionParameter, mode] =
        [parameters.number("chord"), parameters.number("tuning"), parameters.number("position"), parameters.number("mode")]
    const openStrings = () => GuitarFields.openStrings(context)
    const name: HTMLElement = <div className="name"/>
    const lower: HTMLElement = <span className="arrow">‹</span>
    const higher: HTMLElement = <span className="arrow">›</span>
    const footerText: HTMLElement = <span/>
    const footer: HTMLElement = <div className="footer">{lower}{footerText}{higher}</div>
    const muted = (): ReadonlyArray<int> => new Array<int>(Guitar.Strings).fill(Guitar.Muted)
    const shown: { tab: ReadonlyArray<int>, lit: int, base: int, open: Guitar.Tuning, custom: boolean } =
        {tab: muted(), lit: 0, base: 1, open: Guitar.Tunings[0], custom: false}
    const edit = {index: 0, base: 1, wheel: 0}
    const editingShape = () => edit.index > 0 && mode.getControlledValue() === 0
    const voicing: { key: string, tab: ReadonlyArray<int> } = {key: "", tab: muted()}
    const painted = {key: ""}
    const shapeField = () => fields.number(`shapes.${edit.index - 1}`)
    const fitBase = (tab: ReadonlyArray<int>): int => {
        const fretted = tab.filter(fret => fret > 0)
        return fretted.length === 0 || Math.max(...fretted) <= Frets - 1 ? 1 : clamp(Math.min(...fretted), 1, MaxBase)
    }
    const live: { frets: ReadonlyArray<int>, lit: int } = {frets: muted(), lit: 0}
    const display = factory.canvas(({devicePixelRatio, context: graphics, width: actualWidth, height: actualHeight}) => {
        const {tab, lit, base, open, custom} = shown
        const top = Margin.top * devicePixelRatio
        const left = Margin.left * devicePixelRatio
        const right = actualWidth - Margin.right * devicePixelRatio
        const bottom = actualHeight - Margin.bottom * devicePixelRatio
        const stringX = (string: int) => left + (right - left) * string / (Guitar.Strings - 1)
        const fretY = (line: int) => top + (bottom - top) * line / Frets
        graphics.lineWidth = devicePixelRatio
        graphics.strokeStyle = theme.grid(0.3)
        graphics.beginPath()
        for (let line = 0; line <= Frets; line++) {
            graphics.moveTo(left, fretY(line))
            graphics.lineTo(right, fretY(line))
        }
        graphics.stroke()
        if (base === 1) {
            graphics.fillStyle = theme.color("cream")
            graphics.fillRect(left - devicePixelRatio, top - 2 * devicePixelRatio, right - left + 2 * devicePixelRatio, 2.5 * devicePixelRatio)
        }
        graphics.font = `${8 * devicePixelRatio}px Rubik, sans-serif`
        graphics.textAlign = "left"
        graphics.textBaseline = "middle"
        for (let row = 0; row < Frets; row++) {
            const fret = base + row
            const inlay = Inlays.includes(fret)
            const centerY = (fretY(row) + fretY(row + 1)) / 2
            if (inlay) {
                graphics.fillStyle = theme.grid(0.25)
                const pairs = fret % 12 === 0 ? [1.5, 3.5] : [2.5]
                pairs.forEach(between => {
                    graphics.beginPath()
                    graphics.arc(left + (right - left) * between / (Guitar.Strings - 1), centerY, 2.5 * devicePixelRatio, 0, Math.PI * 2)
                    graphics.fill()
                })
            }
            if (inlay || (row === 0 && base > 1)) {
                graphics.fillStyle = row === 0 && base > 1 ? theme.color("cream") : theme.color("shadow")
                graphics.fillText(String(fret), right + 4 * devicePixelRatio, centerY)
            }
        }
        const radius = 4.5 * devicePixelRatio
        graphics.textAlign = "center"
        graphics.textBaseline = "middle"
        graphics.font = `${7 * devicePixelRatio}px Rubik, sans-serif`
        open.forEach((note, string) => {
            graphics.fillStyle = custom ? theme.color("orange") : theme.color("shadow")
            graphics.fillText(note === Guitar.Off ? "–" : MidiKeys.toFullString(note), stringX(string), actualHeight - 5 * devicePixelRatio)
        })
        graphics.font = `${9 * devicePixelRatio}px Rubik, sans-serif`
        tab.forEach((fret, string) => {
            const on = (lit & (1 << string)) !== 0
            const x = stringX(string)
            const off = open[string] === Guitar.Off
            graphics.lineWidth = (0.8 + (Guitar.Strings - 1 - string) * 0.2) * devicePixelRatio
            graphics.strokeStyle = on ? theme.display(1.0) : theme.grid(off ? 0.12 : 0.5)
            graphics.beginPath()
            graphics.moveTo(x, top)
            graphics.lineTo(x, bottom)
            graphics.stroke()
            const markY = top - 7 * devicePixelRatio
            if (off) {
                return
            } else if (fret < 0) {
                graphics.fillStyle = theme.color("shadow")
                graphics.fillText("×", x, markY)
            } else if (fret === 0) {
                graphics.lineWidth = devicePixelRatio
                graphics.strokeStyle = on ? theme.display(1.0) : theme.color("cream")
                graphics.beginPath()
                graphics.arc(x, markY, 2.75 * devicePixelRatio, 0, Math.PI * 2)
                graphics.stroke()
            } else if (fret >= base && fret < base + Frets) {
                graphics.fillStyle = on ? theme.color("white") : theme.display(0.9)
                graphics.beginPath()
                graphics.arc(x, (fretY(fret - base) + fretY(fret - base + 1)) / 2, radius, 0, Math.PI * 2)
                graphics.fill()
            } else {
                graphics.fillStyle = on ? theme.color("white") : theme.display(0.9)
                graphics.beginPath()
                graphics.arc(x, fret < base ? top : bottom, radius * 0.5, 0, Math.PI * 2)
                graphics.fill()
            }
        })
    })
    const canvas = display.element
    const moveWindow = (delta: int) => {
        if (!editingShape()) {return}
        edit.base = clamp(edit.base + delta, 1, MaxBase)
        update()
    }
    const locate = (clientX: number, clientY: number) => {
        const rect = canvas.getBoundingClientRect()
        const [left, right] = [Margin.left, rect.width - Margin.right]
        const string = clamp(Math.round((clientX - rect.left - left) / (right - left) * (Guitar.Strings - 1)), 0, Guitar.Strings - 1)
        return {string, y: clientY - rect.top, bottom: rect.height - Margin.bottom, strip: clientY - rect.top > rect.height - Margin.bottom}
    }
    const tuneString = (string: int, note: int, mark: boolean): boolean => {
        const open = openStrings()
        const automated = tuningParameter.getControlledValue() !== tuningParameter.getValue()
        if (open[string] === note || automated && tuningParameter.getControlledValue() !== Guitar.Custom) {return false}
        context.edit(() => {
            open.forEach((value, index) => fields.number(`notes.${index}`).setValue(index === string ? note : value))
            if (!automated && tuningParameter.getValue() !== Guitar.Custom) {tuningParameter.setValue(Guitar.Custom)}
        }, mark)
        return true
    }
    const drag = lifecycle.own(new Terminator())
    const startTuning = (event: PointerEvent) => {
        const {string, strip} = locate(event.clientX, event.clientY)
        if (!strip || !Events.isPrimaryButton(event) || event.ctrlKey) {return false}
        const start = openStrings()[string]
        if (start === Guitar.Off) {return true}
        const finger = Math.max(0, shown.tab[string])
        const pluck = (pitch: int) => project.override(AuditionKey, pitch << 3 | string)
        const state = {mark: true, sounding: start + finger}
        drag.terminate()
        pluck(state.sounding)
        drag.ownAll(
            Events.subscribe(window, "pointermove", (moveEvent: PointerEvent) => {
                const note = clamp(start + Math.round((event.clientY - moveEvent.clientY) / DragStep), Guitar.LowestNote, Guitar.HighestNote)
                if (tuneString(string, note, state.mark)) {state.mark = false}
                if (note + finger !== state.sounding) {
                    state.sounding = note + finger
                    pluck(state.sounding)
                }
            }),
            Events.subscribe(window, "pointerup", () => drag.terminate()),
            {terminate: () => project.override(AuditionKey, -1)})
        return true
    }
    const toggleFret = (event: PointerEvent) => {
        if (startTuning(event)) {return}
        if (!editingShape() || !Events.isPrimaryButton(event) || event.ctrlKey) {return}
        const {string, y, bottom} = locate(event.clientX, event.clientY)
        if (shown.open[string] === Guitar.Off) {return}
        const top = Margin.top
        const own = Guitar.unpackShape(shapeField().getValue())
        const tab = (Guitar.isEmptyShape(own) ? shown.tab : own).slice()
        if (y < top + 2) {
            tab[string] = tab[string] < 0 ? 0 : Guitar.Muted
        } else {
            const fret = edit.base + clamp(Math.floor((y - top) / ((bottom - top) / Frets)), 0, Frets - 1)
            tab[string] = tab[string] === fret ? 0 : fret
        }
        context.edit(() => shapeField().setValue(Guitar.packShape(tab)))
    }
    const write = (element: HTMLElement, text: string) => {
        if (element.textContent !== text) {element.textContent = text}
    }
    const update = () => {
        const tuning = tuningParameter.getControlledValue()
        const open = openStrings()
        shown.open = open
        shown.custom = tuning === Guitar.Custom
        const position = positionParameter.getControlledValue()
        const keys = mode.getControlledValue() === 1
        const index = chord.getControlledValue()
        if (index !== edit.index) {
            edit.index = index
            edit.base = index > 0 ? fitBase(Guitar.unpackShape(shapeField().getValue())) : 1
        }
        if (keys) {
            name.classList.remove("custom")
            shown.tab = live.frets
            write(name, "Keys")
        } else {
            const own: Nullable<Guitar.Tab> = editingShape() ? Guitar.unpackShape(shapeField().getValue()) : null
            if (isDefined(own) && !Guitar.isEmptyShape(own)) {
                shown.tab = own
                write(name, Guitar.shapeName(own, open))
                name.classList.add("custom")
            } else {
                name.classList.remove("custom")
                const current = project.chordAt(project.position.getValue())
                shown.tab = current.mapOr(({root, bits}) => {
                    const key = `${root} ${bits} ${open.join(" ")} ${position}`
                    if (key !== voicing.key) {
                        voicing.key = key
                        voicing.tab = Guitar.tab(root, bits, open, position)
                    }
                    return voicing.tab
                }, new Array<int>(Guitar.Strings).fill(Guitar.Muted))
                write(name, isDefined(own) ? "Empty Shape" : current.mapOr(value => Harmony.chordName(value), "No Chord"))
            }
        }
        shown.lit = live.lit
        if (!keys && !editingShape() && shown.lit !== 0) {
            shown.tab = shown.tab.map((fret, string) => (shown.lit & (1 << string)) !== 0 ? live.frets[string] : fret)
        }
        shown.base = editingShape() ? edit.base : fitBase(shown.tab)
        footer.classList.toggle("editing", editingShape())
        write(footerText, editingShape()
            ? `Frets ${edit.base} to ${edit.base + Frets - 1}`
            : `${Guitar.TuningNames[tuning]} · ${Guitar.PositionNames[position]}`)
        const key = `${shown.tab.join(" ")} ${shown.lit} ${shown.base} ${open.join(" ")} ${shown.custom}`
        if (key !== painted.key) {
            painted.key = key
            display.update()
        }
    }
    lifecycle.ownAll(
        Events.subscribe(canvas, "pointerdown", toggleFret),
        Events.subscribe(canvas, "wheel", (event: WheelEvent) => {
            const {string, strip} = locate(event.clientX, event.clientY)
            const note = openStrings()[string]
            const tuning = strip && note !== Guitar.Off
            if (!tuning && !editingShape()) {return}
            event.preventDefault()
            edit.wheel += event.deltaY
            if (Math.abs(edit.wheel) >= WheelStep) {
                if (tuning) {
                    tuneString(string, clamp(note - Math.sign(edit.wheel), Guitar.LowestNote, Guitar.HighestNote), true)
                } else {
                    moveWindow(Math.sign(edit.wheel))
                }
                edit.wheel = 0
            }
        }, {passive: false}),
        ui.contextMenu(canvas, client => {
            const {string, strip} = locate(client.clientX, client.clientY)
            if (!strip) {return []}
            const open = openStrings()
            const off = open[string] === Guitar.Off
            const last = open.filter(note => note !== Guitar.Off).length === 1
            const held = tuningParameter.getControlledValue() !== tuningParameter.getValue()
                && tuningParameter.getControlledValue() !== Guitar.Custom
            return [
                {
                    label: off ? "String On" : "String Off", selectable: !held && (off || !last),
                    action: () => {tuneString(string, off ? Guitar.Tunings[0][string] : Guitar.Off, true)}
                },
                ...Guitar.TuningNames.slice(0, Guitar.Custom).map((label, index) => ({
                    label: `Copy ${label}`, separatorBefore: index === 0, selectable: !held,
                    action: () => context.edit(() => {
                        Guitar.Tunings[index].forEach((value, which) => fields.number(`notes.${which}`).setValue(value))
                        tuningParameter.setValue(Guitar.Custom)
                    })
                }))
            ]
        }),
        Events.subscribe(lower, "click", () => moveWindow(-1)),
        Events.subscribe(higher, "click", () => moveWindow(1)),
        chord.subscribe(update),
        ...Array.from({length: ShapeCount}, (_, index) => fields.number(`shapes.${index}`).subscribe(update)),
        ...Array.from({length: Guitar.Strings}, (_, index) => fields.number(`notes.${index}`).subscribe(update)),
        project.position.subscribe(update),
        project.isPlaying.subscribe(update),
        project.subscribeToChords(update),
        tuningParameter.subscribe(update),
        positionParameter.subscribe(update),
        mode.subscribe(update),
        project.integers(0, array => {
            live.frets = Array.from(array.slice(2, 8))
            live.lit = array[8]
            update()
        })
    )
    update()
    return (
        <div className={className}>
            <header>
                {name}
                <div className="selector">{selector}</div>
                {canvas}
                {footer}
            </header>
        </div>
    )
}
