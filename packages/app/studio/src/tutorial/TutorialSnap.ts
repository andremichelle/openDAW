import {ppqn, PPQN} from "@opendaw/lib-dsp"
import {isDefined} from "@opendaw/lib-std"
import {Snapping, SnapUnit} from "@/ui/timeline/Snapping"

export namespace TutorialSnap {
    // a very fine snap needs a steady hand
    export const isUseful = (snapping: Snapping, position: ppqn, duration: ppqn): boolean => {
        const step = snapping.value(position)
        return snapping.floor(position) === position && duration % step === 0
            && step >= Math.min(coarsest(snapping, position, duration).ppqn(position), PPQN.SemiQuaver)
    }

    export const choiceOf = (snapping: Snapping, position: ppqn, duration: ppqn): string =>
        coarsest(snapping, position, duration).name

    // "Smart" and "Bar" depend on the view and the signature
    const coarsest = ({units}: Snapping, position: ppqn, duration: ppqn): SnapUnit => {
        const fitting = units.find(({name, ppqn}) =>
            name.startsWith("1/") && position % ppqn(position) === 0 && duration % ppqn(position) === 0)
        return isDefined(fitting) ? fitting : units[units.length - 1]
    }
}
