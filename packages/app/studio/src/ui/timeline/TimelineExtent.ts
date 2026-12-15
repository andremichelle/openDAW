import {EmptyExec, Terminable} from "@opendaw/lib-std"
import {ppqn, PPQN} from "@opendaw/lib-dsp"
import {Project, TimelineRange} from "@opendaw/studio-core"

export namespace TimelineExtent {
    const MinimumUnits: ppqn = PPQN.fromSignature(32, 1)
    const ContentMargin: ppqn = PPQN.fromSignature(16, 1)

    // the end of the regions and the loop, with room to keep writing
    export const baseOf = (project: Project): ppqn => Math.max(MinimumUnits,
        Math.max(project.lastRegionAction(), project.timelineBox.loopArea.to.getValue()) + ContentMargin)

    // the timeline reaches past the content to whatever the view shows, so it scrolls on endlessly
    export const install = (project: Project, range: TimelineRange): Terminable => {
        range.openEndAt(baseOf(project))
        const subscription = project.boxGraph.subscribeTransaction({
            onBeginTransaction: EmptyExec,
            onEndTransaction: () => range.openEndAt(baseOf(project))
        })
        return {
            terminate: () => {
                subscription.terminate()
                range.closeEnd()
            }
        }
    }
}
