import {Func, panic, UUID} from "@opendaw/lib-std"
import {BoxGraph} from "@opendaw/lib-box"
import {WclapRehearsal} from "@opendaw/studio-adapters"
import {Project} from "../project"
import {WclapBoxes} from "./WclapBoxes"
import {WclapParameters} from "./WclapParameters"
import {WclapStates} from "./WclapStates"

// WebCLAP devices move to another build of their plugin (plans/plugin-versions.md, section 3): the build is tried with every
// device's state first, then all of them change in one edit, or none
export namespace WclapBuilds {
    export type Rehearse = Func<{ readonly url: string, readonly clapId: string, readonly state: Uint8Array }, Promise<WclapRehearsal>>

    const stateOf = (box: WclapBoxes.Any): Uint8Array => new Uint8Array(new Int8Array(box.pluginState.getValue()).buffer)

    const nameOf = (box: WclapBoxes.Any): string => box.label.getValue()

    // rejects with what the build cannot take over
    const check = async (box: WclapBoxes.Any, url: string, rehearse: Rehearse): Promise<void> => {
        const {params, stateRefused} = await rehearse({url, clapId: box.clapId.getValue(), state: stateOf(box)})
            .catch((reason: unknown) => panic(`${nameOf(box)} does not load: ${reason instanceof Error ? reason.message : String(reason)}`))
        if (stateRefused) {return panic(`${nameOf(box)} cannot read the settings of this project`)}
        const lost = WclapParameters.lostWith(box, params)
        if (lost.length > 0) {return panic(`${nameOf(box)} has no parameter ${lost.map(name => `'${name}'`).join(", ")} any more, which this project controls`)}
    }

    export const run = async (project: Project, boxes: ReadonlyArray<WclapBoxes.Any>, url: string, rehearse: Rehearse): Promise<void> => {
        const checked = new Map(boxes.map(box => [UUID.toString(box.address.uuid), box.url.getValue()]))
        for (const box of boxes) {await check(box, url, rehearse)}
        const current = boxes.filter(box => box.isAttached() && box.url.getValue() === checked.get(UUID.toString(box.address.uuid)))
        if (current.length === 0) {return}
        project.editing.modify(() => current.forEach(box => WclapStates.select(box, url, box.clapId.getValue())))
    }

    // a graph nobody has open yet: outside every history
    export const runOffline = async (graph: BoxGraph, boxes: ReadonlyArray<WclapBoxes.Any>, url: string, rehearse: Rehearse): Promise<void> => {
        for (const box of boxes) {await check(box, url, rehearse)}
        graph.beginTransaction()
        boxes.forEach(box => WclapStates.select(box, url, box.clapId.getValue()))
        graph.endTransaction()
    }

    // every device of the graph on the build `url`
    export const devicesOf = (project: Project, url: string): ReadonlyArray<WclapBoxes.Any> =>
        project.boxGraph.boxes().filter(WclapBoxes.is).filter(box => box.url.getValue() === url)
}
