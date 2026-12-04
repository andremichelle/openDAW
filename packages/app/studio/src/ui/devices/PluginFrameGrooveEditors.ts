import {clamp, clampUnit, Func, isDefined, isInstanceOf, Nullable, Option, Procedure, Terminable, UUID} from "@opendaw/lib-std"
import {PointerField} from "@opendaw/lib-box"
import {PPQN} from "@opendaw/lib-dsp"
import {Pointers} from "@opendaw/studio-enums"
import {
    AutomatableParameterFieldAdapter, CellGrooveBoxAdapter, GrooveAdapter, GrooveOffsetBoxAdapter, GrooveRandomBoxAdapter,
    GrooveMappings, Grooves, GrooveStackBoxAdapter, PluginEditorContext
} from "@opendaw/studio-adapters"
import {FrameProtocol} from "@opendaw/plugin-frame"
import {StudioService} from "@/service/StudioService"
import {EditWrapper} from "@/ui/wrapper/EditWrapper"
import {PluginEditorMenus} from "@/ui/devices/PluginEditorMenus"
import {GrooveEditorMenus} from "@/ui/grooves/GrooveEditorMenus"
import {GrooveMenus} from "@/ui/grooves/GrooveMenus"
import {GrooveReveal} from "@/ui/grooves/GrooveReveal"

type Panel = { readonly pointer: PointerField<Pointers.Groove>, sent: string }

// The groove editors a frame shows: the studio sends each groove's settings and curve and runs the frame's edits on
// the groove boxes, which are no boxes of the plugin
export class PluginFrameGrooveEditors implements Terminable {
    static readonly #MAX_PANELS = 8
    static readonly #CURVE_POINTS = 256
    static readonly #OFFSET_LIMIT = PPQN.fromSignature(1, 8)

    readonly #service: StudioService
    readonly #send: Procedure<FrameProtocol.HostMessage>
    readonly #pointerAt: Func<string, Option<PointerField<Pointers.Groove>>>
    readonly #panels: Map<string, Panel>

    constructor(service: StudioService,
                send: Procedure<FrameProtocol.HostMessage>,
                pointerAt: Func<string, Option<PointerField<Pointers.Groove>>>) {
        this.#service = service
        this.#send = send
        this.#pointerAt = pointerAt
        this.#panels = new Map()
    }

    // false for any other message
    receive(message: FrameProtocol.FrameMessage): boolean {
        switch (message.type) {
            case "groove-editor-watch": {
                const {key, watch} = message
                if (!watch) {
                    this.#panels.delete(key)
                    return true
                }
                if (this.#panels.has(key) || this.#panels.size >= PluginFrameGrooveEditors.#MAX_PANELS) {return true}
                this.#pointerAt(key).ifSome(pointer => this.#panels.set(key, {pointer, sent: ""}))
                return true
            }
            case "groove-editor-choose": {
                const {key, menu, choice} = message
                this.#with(key, (pointer, groove) => PluginEditorMenus.pick(this.#entries(pointer, groove, menu), choice))
                return true
            }
            case "groove-editor-parameter": {
                const {key, slot, unit, mark} = message
                if (typeof unit !== "number" || !Number.isFinite(unit)) {return true}
                this.#with(key, (_pointer, groove) => this.#parameterOf(groove, slot).ifSome(parameter =>
                    this.#service.project.editing.modify(() => parameter.setUnitValue(clampUnit(unit)), mark === true)))
                return true
            }
            case "groove-editor-mark":
                if (this.#panels.has(message.key)) {this.#service.project.editing.mark()}
                return true
            case "groove-editor-number": {
                const {key, target, value} = message
                if (typeof value !== "number" || !Number.isFinite(value)) {return true}
                const {editing} = this.#service.project
                this.#with(key, (_pointer, groove) => {
                    if (target === "seed" && isInstanceOf(groove, GrooveRandomBoxAdapter)) {
                        EditWrapper.forValue(editing, groove.box.seed).setValue(clamp(Math.round(value), 0, GrooveRandomBoxAdapter.MaxSeed))
                    } else if (target === "offset" && isInstanceOf(groove, GrooveOffsetBoxAdapter)) {
                        const limit = PluginFrameGrooveEditors.#OFFSET_LIMIT
                        EditWrapper.forValue(editing, groove.offsetField).setValue(clamp(Math.round(value), -limit, limit))
                    }
                })
                return true
            }
            case "groove-editor-stack": {
                const {key, action, index, target} = message
                const {editing} = this.#service.project
                this.#with(key, (_pointer, groove) => {
                    if (!isInstanceOf(groove, GrooveStackBoxAdapter)) {return}
                    const entry = groove.entries.adapters().at(Number(index))
                    if (!isDefined(entry)) {return}
                    switch (action) {
                        case "remove":
                            editing.modify(() => Grooves.removeFromStack(entry.box))
                            return
                        case "reveal":
                            entry.groove().ifSome(member => GrooveReveal.request(member.uuid))
                            return
                        case "move":
                            if (Number.isInteger(target)) {editing.modify(() => Grooves.moveInStack(groove.box, entry.box, target))}
                            return
                    }
                })
                return true
            }
            default:
                return false
        }
    }

    // each editor's state, sent when it changed
    send(): void {
        this.#panels.forEach((panel, key) => {
            const message: FrameProtocol.HostMessage = {type: "groove-editor", key, editor: this.#editorOf(panel.pointer)}
            const json = JSON.stringify(message)
            if (json === panel.sent) {return}
            panel.sent = json
            this.#send(message)
        })
    }

    terminate(): void {this.#panels.clear()}

    #grooveOf(pointer: PointerField<Pointers.Groove>): Nullable<GrooveAdapter> {
        return pointer.targetVertex.mapOr(vertex => Grooves.adapterOf(this.#service.project, Grooves.asGrooveBox(vertex.box)), null)
    }

    // runs `procedure` with the pointer of a shown editor and its groove, null without one
    #with(key: string, procedure: (pointer: PointerField<Pointers.Groove>, groove: Nullable<GrooveAdapter>) => void): void {
        const panel = this.#panels.get(key)
        if (isDefined(panel)) {procedure(panel.pointer, this.#grooveOf(panel.pointer))}
    }

    #entries(pointer: PointerField<Pointers.Groove>, groove: Nullable<GrooveAdapter>,
             menu: FrameProtocol.GrooveEditorMenu): ReadonlyArray<PluginEditorContext.MenuEntry> {
        const {project} = this.#service
        if (menu === "chooser") {return GrooveEditorMenus.chooser(project, pointer, groove)}
        if (!isDefined(groove)) {return []}
        switch (menu) {
            case "type":
                return GrooveEditorMenus.type(project, groove)
            case "duration":
                return groove.duration.mapOr(duration =>
                    GrooveEditorMenus.duration(EditWrapper.forAutomatableParameter(project.editing, duration)), [])
            case "members":
                return isInstanceOf(groove, GrooveStackBoxAdapter) ? GrooveEditorMenus.members(project, groove) : []
            default:
                return []
        }
    }

    #parameterOf(groove: Nullable<GrooveAdapter>, slot: unknown): Option<AutomatableParameterFieldAdapter<number>> {
        if (slot === "amount" && isInstanceOf(groove, CellGrooveBoxAdapter)) {return Option.wrap(groove.amountParameter)}
        if (slot === "roughness" && isInstanceOf(groove, GrooveRandomBoxAdapter)) {return Option.wrap(groove.roughness)}
        if (slot === "steps" && isInstanceOf(groove, GrooveRandomBoxAdapter)) {return Option.wrap(groove.steps)}
        return Option.None
    }

    #editorOf(pointer: PointerField<Pointers.Groove>): FrameProtocol.GrooveEditor {
        const groove = this.#grooveOf(pointer)
        const menuOf = (label: string, entries: ReadonlyArray<PluginEditorContext.MenuEntry>): FrameProtocol.GrooveMenu =>
            ({label, menu: PluginEditorMenus.dataOf(entries)})
        const current = GrooveEditorMenus.current(pointer)
        const chooser = menuOf(isDefined(current) ? current.label.getValue() : GrooveMenus.NoneLabel,
            this.#entries(pointer, groove, "chooser"))
        if (!isDefined(groove)) {return {chooser, shared: 0, groove: undefined}}
        const slots: ReadonlyArray<GrooveMappings.Name> = ["amount", "roughness", "steps"]
        const cell = groove.cellDuration()
        const span = cell > 0 ? cell : PPQN.Bar
        const points = PluginFrameGrooveEditors.#CURVE_POINTS
        return {
            chooser, shared: Grooves.targets(groove.box).length,
            groove: {
                id: `${UUID.toString(groove.box.address.uuid)}:${groove.kind}`,
                type: menuOf(Grooves.labelOf(groove.kind), this.#entries(pointer, groove, "type")),
                duration: groove.duration.mapOr(duration =>
                    menuOf(GrooveEditorMenus.labelOf(duration.getValue()), this.#entries(pointer, groove, "duration")), undefined),
                parameters: slots.flatMap(slot => this.#parameterOf(groove, slot).mapOr(parameter =>
                    [{slot, unit: parameter.getUnitValue(), controlled: parameter.getControlledUnitValue()}], [])),
                seed: isInstanceOf(groove, GrooveRandomBoxAdapter)
                    ? {value: groove.box.seed.getValue(), max: GrooveRandomBoxAdapter.MaxSeed} : undefined,
                offset: isInstanceOf(groove, GrooveOffsetBoxAdapter) ? groove.offsetField.getValue() : undefined,
                cellDuration: cell,
                curve: Array.from({length: points + 1}, (_point, index) =>
                    Math.round(groove.warp(index / points * span) / span * 1e5) / 1e5),
                stack: isInstanceOf(groove, GrooveStackBoxAdapter) ? {
                    names: groove.entries.adapters().map(entry => entry.groove().mapOr(member => member.label, "")),
                    members: PluginEditorMenus.dataOf(this.#entries(pointer, groove, "members"))
                } : undefined
            }
        }
    }
}
