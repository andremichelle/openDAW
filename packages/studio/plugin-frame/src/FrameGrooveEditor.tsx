import {
    Color, DefaultObservableValue, EmptyExec, EmptyProcedure, isDefined, Lifecycle, MutableObservableValue, Notifier, Option, Optional,
    Procedure, Terminator
} from "@opendaw/lib-std"
import {PPQN} from "@opendaw/lib-dsp"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import {Colors} from "@opendaw/studio-enums"
import {GrooveMappings, type PluginEditorContext} from "@opendaw/studio-adapters"
import {DropDown, Edits, GrooveEditor} from "@opendaw/plugin-ui"
import {FrameProtocol} from "./FrameProtocol"
import {FrameProject} from "./FrameProject"
import {FrameOverlays} from "./FrameOverlays"
import {FrameGrooveParameter} from "./FrameGrooveParameter"

type Editor = FrameProtocol.GrooveEditor
type Settings = NonNullable<Editor["groove"]>

// The groove editor in a frame: the studio sends the groove's settings and curve, the shared view shows them and its
// edits go back to the studio, it is built again when the groove or its type changes
export namespace FrameGrooveEditor {
    export const create = (lifecycle: Lifecycle, project: FrameProject, overlays: FrameOverlays,
                           pointer: PluginEditorContext.Pointer): HTMLElement => {
        const element = GrooveEditor.container()
        const contents = lifecycle.own(new Terminator())
        const shown: { id: Optional<string>, update: Procedure<Editor> } = {id: undefined, update: EmptyProcedure}
        const menuOf = (owner: Lifecycle, menu: FrameProtocol.GrooveEditorMenu) => (button: HTMLButtonElement) =>
            owner.own(overlays.menuToggle(button, () => project.grooveEditorMenu(pointer, menu)))
        const dropDown = (owner: Lifecycle, label: MutableObservableValue<string>, menu: FrameProtocol.GrooveEditorMenu,
                          color: Color): HTMLElement => (
            <DropDown lifecycle={owner} owner={label} mapping={text => text} menu={menuOf(owner, menu)} width="100%"
                      appearance={{framed: true, color, activeColor: Colors.bright}}/>
        )
        const build = (editor: Editor): Procedure<Editor> => {
            const chooser = new DefaultObservableValue(editor.chooser.label)
            const chooserElement = dropDown(contents, chooser, "chooser", Colors.blue)
            const settings = Option.wrap(editor.groove).map(groove => settingsOf(contents, groove, dropDown))
            const view = GrooveEditor.create(contents, edits, chooserElement, settings.mapOr(({settings}) => settings, undefined))
            element.append(view.element)
            return next => {
                chooser.setValue(next.chooser.label)
                if (isDefined(next.groove)) {view.shared(next.shared)}
                settings.ifSome(({update}) => Option.wrap(next.groove).ifSome(update))
            }
        }
        const mark = {value: true}
        const edits: Edits = {
            modify: (modifier, markStep) => {
                mark.value = markStep !== false
                modifier()
                mark.value = true
                return Option.None
            },
            mark: () => project.grooveMark(pointer),
            revertPending: EmptyExec
        }
        const settingsOf = (owner: Lifecycle, groove: Settings,
                            dropDownOf: typeof dropDown): { settings: GrooveEditor.Settings, update: Procedure<Settings> } => {
            const type = new DefaultObservableValue(groove.type.label)
            const duration = new DefaultObservableValue(groove.duration?.label ?? "")
            const parameters = groove.parameters.map(({slot}) => ({
                slot, parameter: new FrameGrooveParameter(GrooveMappings.of(slot),
                    ({unit, mark: markStep}) => project.grooveParameter(pointer, slot, unit, markStep), () => mark.value)
            }))
            const numberOf = (target: "seed" | "offset", value: number): { value: DefaultObservableValue<number>, model: MutableObservableValue<number> } => {
                const local = new DefaultObservableValue(value)
                return {
                    value: local,
                    model: {
                        getValue: () => local.getValue(),
                        setValue: next => {
                            local.setValue(next)
                            project.grooveNumber(pointer, target, next)
                        },
                        subscribe: observer => local.subscribe(observer),
                        catchupAndSubscribe: observer => local.catchupAndSubscribe(observer)
                    }
                }
            }
            const seed = Option.wrap(groove.seed).map(({value, max}) => ({max, ...numberOf("seed", value)}))
            const offset = Option.wrap(groove.offset).map(value => numberOf("offset", value))
            const state = {curve: groove.curve, cellDuration: groove.cellDuration, names: groove.stack?.names ?? []}
            const curveChanged = owner.own(new Notifier<void>())
            const namesChanged = owner.own(new Notifier<void>())
            const update = (next: Settings): void => {
                type.setValue(next.type.label)
                duration.setValue(next.duration?.label ?? "")
                next.parameters.forEach(({slot, unit, controlled}) =>
                    parameters.find(entry => entry.slot === slot)?.parameter.update(unit, controlled))
                Option.wrap(next.seed).ifSome(({value}) => seed.ifSome(entry => entry.value.setValue(value)))
                Option.wrap(next.offset).ifSome(value => offset.ifSome(entry => entry.value.setValue(value)))
                if (JSON.stringify(next.curve) !== JSON.stringify(state.curve) || next.cellDuration !== state.cellDuration) {
                    state.curve = next.curve
                    state.cellDuration = next.cellDuration
                    curveChanged.notify()
                }
                const names = next.stack?.names ?? []
                if (JSON.stringify(names) !== JSON.stringify(state.names)) {
                    state.names = names
                    namesChanged.notify()
                }
            }
            update(groove)
            return {
                update,
                settings: {
                    type: dropDownOf(owner, type, "type", Colors.green),
                    duration: isDefined(groove.duration) ? dropDownOf(owner, duration, "duration", Colors.green) : undefined,
                    parameters,
                    seed: seed.mapOr(({model, max}) => ({model, max}), undefined),
                    offset: offset.mapOr(({model}) => model, undefined),
                    curve: {
                        cellDuration: () => state.cellDuration,
                        warp: position => {
                            const span = state.cellDuration > 0 ? state.cellDuration : PPQN.Bar
                            const points = state.curve.length - 1
                            if (points < 1) {return position}
                            const scaled = Math.min(Math.max(position / span, 0.0), 1.0) * points
                            const index = Math.min(Math.floor(scaled), points - 1)
                            const alpha = scaled - index
                            return (state.curve[index] * (1.0 - alpha) + state.curve[index + 1] * alpha) * span
                        },
                        subscribe: exec => curveChanged.subscribe(exec)
                    },
                    stack: isDefined(groove.stack) ? {
                        names: () => state.names,
                        subscribe: exec => namesChanged.subscribe(exec),
                        remove: index => project.grooveStack(pointer, "remove", index, index),
                        reveal: index => project.grooveStack(pointer, "reveal", index, index),
                        move: ({index, target}) => project.grooveStack(pointer, "move", index, target),
                        add: menuOf(owner, "members")
                    } : undefined
                }
            }
        }
        lifecycle.own(project.subscribeGrooveEditor(pointer, editor => {
            const id = editor.groove?.id ?? ""
            if (id !== shown.id) {
                contents.terminate()
                Html.empty(element)
                shown.id = id
                shown.update = build(editor)
            }
            shown.update(editor)
        }))
        return element
    }
}
