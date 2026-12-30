import {Func, isDefined, panic} from "@opendaw/lib-std"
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

    // what a check depends on
    const inputOf = (box: WclapBoxes.Any) => ({state: box.pluginState.getValue(), linked: WclapParameters.linkedOf(box).join()})

    // a device whose settings or automation changed meanwhile is tried again
    const checkCurrent = async (box: WclapBoxes.Any, url: string, rehearse: Rehearse): Promise<ReturnType<typeof inputOf>> => {
        const input = inputOf(box)
        await check(box, url, rehearse)
        return input
    }

    export const run = async (project: Project, boxes: ReadonlyArray<WclapBoxes.Any>, url: string, rehearse: Rehearse): Promise<void> => {
        const before = new Map(boxes.map(box => [box, box.url.getValue()]))
        const remaining = () => boxes.filter(box => box.isAttached() && box.url.getValue() === before.get(box))
        const checked: Map<WclapBoxes.Any, ReturnType<typeof inputOf>> = new Map()
        const changed = () => remaining().filter(box => {
            const [known, {state, linked}] = [checked.get(box), inputOf(box)]
            return !isDefined(known) || known.state !== state || known.linked !== linked
        })
        // a plugin that saves new settings all the time (while it plays) never comes to rest
        const rounds = {left: 5}
        while (changed().length > 0) {
            if (rounds.left-- === 0) {return panic(`${nameOf(changed()[0])} keeps changing its settings. Stop the playback and try again.`)}
            for (const box of changed()) {
                if (remaining().includes(box)) {checked.set(box, await checkCurrent(box, url, rehearse))}
            }
        }
        const current = remaining()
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
