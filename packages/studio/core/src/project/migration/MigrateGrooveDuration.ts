import {BoxGraph} from "@opendaw/lib-box"
import {BoxIO, GrooveFunctionBox, GrooveRandomBox, GrooveShuffleBox} from "@opendaw/studio-boxes"
import {GrooveDurations} from "@opendaw/studio-adapters"

// a duration between the listed ones (written by a script) failed to open the editor, it becomes the nearest
export const migrateGrooveDuration = (boxGraph: BoxGraph<BoxIO.TypeMap>,
                                      box: GrooveShuffleBox | GrooveFunctionBox | GrooveRandomBox): void => {
    const duration = box.duration.getValue()
    if (GrooveDurations.PPQNs.includes(duration)) {return}
    const nearest = GrooveDurations.PPQNs.reduce((best, candidate) =>
        Math.abs(candidate - duration) < Math.abs(best - duration) ? candidate : best)
    boxGraph.beginTransaction()
    box.duration.setValue(nearest)
    boxGraph.endTransaction()
}
