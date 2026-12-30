import {asInstanceOf, isDefined, Optional, UUID} from "@opendaw/lib-std"
import {Field} from "@opendaw/lib-box"
import {Pointers} from "@opendaw/studio-enums"
import {WclapParameterBox} from "@opendaw/studio-boxes"
import {WclapParamGesture, WclapParamInfo} from "@opendaw/studio-adapters"
import {Project} from "../project"
import {WclapBoxes} from "./WclapBoxes"

// existing boxes keep their value and links, the host is the source of truth
export namespace WclapParameters {
    // A change in the plugin's GUI is an undo step: a drag (gesture begin to end) one step, a change without a gesture
    // one step of its own. The plugin's save that follows joins it (WclapStates.store, cause "params").
    const dragging = new Set<string>()

    export const isDragging = (uuid: string): boolean => {
        for (const key of dragging) {if (key.startsWith(`${uuid}:`)) {return true}}
        return false
    }

    // the parameters the plugin's own UI touched per device, newest first, for this session only
    const recent = new Map<string, Array<number>>()
    const RECENT_LIMIT = 5

    const touch = (uuid: string, paramId: number): void => {
        const previous = recent.get(uuid) ?? []
        recent.set(uuid, [paramId, ...previous.filter(id => id !== paramId)].slice(0, RECENT_LIMIT))
    }

    export const recentOf = (uuid: string): ReadonlyArray<number> => (recent.get(uuid) ?? []).slice()

    export const reconcile = (project: Project, uuid: string, params: ReadonlyArray<WclapParamInfo>): void => {
        const hub = parametersOf(project, uuid)
        if (!isDefined(hub)) {return}
        const wanted = new Map(params.filter(isAutomatable).map(param => [param.id, param]))
        dragging.forEach(key => {if (key.startsWith(`${uuid}:`)) {dragging.delete(key)}}) // a drag the reload ended
        const recents = recent.get(uuid)
        if (isDefined(recents)) {
            const kept = recents.filter(id => wanted.has(id))
            if (kept.length === 0) {
                recent.delete(uuid)
            } else {
                recent.set(uuid, kept)
            }
        }
        outsideHistory(project, () => {
            const existing = new Map<number, WclapParameterBox>()
            for (const {box} of hub.pointerHub.incoming()) {
                const paramBox = asInstanceOf(box, WclapParameterBox)
                const id = paramBox.clapId.getValue() >>> 0
                const info = wanted.get(id)
                if (!isDefined(info)) {
                    // a box from the history (a preset) must stay, else undoing its creation fails, and one with automation,
                    // modulation or MIDI keeps them for a build that has the parameter
                    if (!isLinked(paramBox) && UUID.equals(paramBox.address.uuid, parameterUuid(hub.box.address.uuid, id))) {
                        paramBox.delete()
                    } else {
                        paramBox.flags.setValue(paramBox.flags.getValue() | IS_HIDDEN)
                    }
                    continue
                }
                existing.set(id, paramBox)
                paramBox.label.setValue(info.name)
                paramBox.module.setValue(info.module)
                paramBox.flags.setValue(info.flags)
                // each bound write rebuilds the adapter's mapping, so the range must never invert in between
                if (info.min >= paramBox.max.getValue()) {
                    paramBox.max.setValue(info.max)
                    paramBox.min.setValue(info.min)
                } else {
                    paramBox.min.setValue(info.min)
                    paramBox.max.setValue(info.max)
                }
                paramBox.defaultValue.setValue(info.defaultValue)
            }
            for (const info of wanted.values()) {
                if (existing.has(info.id)) {continue}
                WclapParameterBox.create(project.boxGraph, parameterUuid(hub.box.address.uuid, info.id), paramBox => {
                    paramBox.owner.refer(hub)
                    paramBox.label.setValue(info.name)
                    paramBox.module.setValue(info.module)
                    paramBox.clapId.setValue(info.id | 0)
                    paramBox.min.setValue(info.min)
                    paramBox.max.setValue(info.max)
                    paramBox.flags.setValue(info.flags)
                    paramBox.defaultValue.setValue(info.defaultValue)
                    paramBox.value.setValue(info.value)
                })
            }
        })
    }

    const isLinked = (paramBox: WclapParameterBox): boolean => paramBox.value.pointerHub.nonEmpty()

    // the parameters with automation, modulation or MIDI that a build reporting `params` cannot serve, by their names,
    // without the ones the loaded build does not serve either
    export const lostWith = (box: WclapBoxes.Any, params: ReadonlyArray<WclapParamInfo>): ReadonlyArray<string> => {
        const served = new Set(params.filter(isAutomatable).map(({id}) => id))
        return box.parameters.pointerHub.incoming().map(({box}) => asInstanceOf(box, WclapParameterBox))
            .filter(paramBox => isLinked(paramBox) && (paramBox.flags.getValue() & IS_HIDDEN) === 0 && !served.has(paramBox.clapId.getValue() >>> 0))
            .map(({label}) => label.getValue())
    }

    // The parameter boxes mirror what the loaded plugin reports, so they stay out of the undo history: an undo
    // would delete them while the plugin stays loaded, and it reports them again only when it loads again.
    // They reach the engine and a live room like any other change of the graph.
    const outsideHistory = (project: Project, exec: () => void): void => {
        const graph = project.boxGraph
        if (graph.inTransaction()) {
            exec()
            return
        }
        graph.beginTransaction()
        exec()
        graph.endTransaction()
    }

    // the parameters with automation, modulation or MIDI by their ids
    export const linkedOf = (box: WclapBoxes.Any): ReadonlyArray<number> => box.parameters.pointerHub.incoming()
        .map(({box}) => asInstanceOf(box, WclapParameterBox)).filter(isLinked).map(({clapId}) => clapId.getValue()).toSorted((a, b) => a - b)

    export const apply = (project: Project, uuid: string, paramId: number, value: number, gesture: WclapParamGesture): void => {
        const key = `${uuid}:${paramId}`
        if (gesture === 1) {
            dragging.add(key)
        } else if (gesture === 2) {
            if (dragging.delete(key)) {project.editing.mark()}
            return
        }
        const hub = parametersOf(project, uuid)
        if (!isDefined(hub)) {return}
        const paramBox = hub.pointerHub.incoming()
            .map(({box}) => asInstanceOf(box, WclapParameterBox))
            .find(paramBox => (paramBox.clapId.getValue() >>> 0) === paramId)
        if (!isDefined(paramBox)) {return}
        if (gesture === 1) {
            touch(uuid, paramId) // a grab counts even when no value follows
            return
        }
        if (paramBox.value.getValue() === Math.fround(value)) {return}
        touch(uuid, paramId)
        // through the adapter like a knob or MIDI learn, so automation recording and suspension see the write
        const adapter = project.parameterFieldAdapters.opt(paramBox.value.address)
        project.editing.modify(() => adapter.match({
            none: () => paramBox.value.setValue(value),
            some: adapter => adapter.setValue(value)
        }), !dragging.has(key))
    }

    const IS_HIDDEN = 1 << 2
    const IS_READONLY = 1 << 3
    const isAutomatable = ({flags}: WclapParamInfo): boolean => (flags & (IS_HIDDEN | IS_READONLY)) === 0

    // every client derives the same uuid, so engines reporting at once in a live room create one box. The last
    // byte is always flipped, else clap id 0 would hand out the device's own uuid.
    export const parameterUuid = (deviceUuid: UUID.Bytes, clapId: number): UUID.Bytes => {
        const bytes = new Uint8Array(deviceUuid)
        new DataView(bytes.buffer).setUint32(0, new DataView(bytes.buffer).getUint32(0) ^ clapId)
        bytes[15] ^= 0xA5
        return bytes
    }

    const parametersOf =(project: Project, uuid: string): Optional<Field<Pointers.Parameter>> => {
        const box = project.boxGraph.findBox(UUID.parse(uuid)).unwrapOrNull()
        if (WclapBoxes.is(box)) {return box.parameters}
        return undefined
    }
}
