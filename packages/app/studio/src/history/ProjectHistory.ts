import {asInstanceOf, isInstanceOf, tryCatch} from "@opendaw/lib-std"
import {BoxEditing, BoxGraph, optimizeUpdates, Update} from "@opendaw/lib-box"
import {WclapParameterBox} from "@opendaw/studio-boxes"
import {Project} from "@opendaw/studio-core"
import {HistoryFacts, HistoryStep} from "./HistoryFacts"
import {HistoryDescriber} from "./HistoryDescriber"
import {HistorySteps} from "./HistorySteps"

export namespace ProjectHistory {
    // incomplete when older steps cannot be read back, for instance after another participant changed the project
    export type Reading = { readonly steps: ReadonlyArray<HistoryStep>, readonly complete: boolean }

    // walks a copy back from now to the start, so each step is described as the project was right after it
    export const read = (project: Project): Reading => {
        const {history} = asInstanceOf(project.editing, BoxEditing)
        const copy = project.copy()
        const facts: Array<HistoryFacts> = []
        const {status, error} = tryCatch(() => history.toReversed().forEach(step => {
            HistoryDescriber.describe(copy, optimizeUpdates(step.flatMap(({updates}) => updates))).ifSome(entry => facts.push(entry))
            step.toReversed().forEach(({updates}) => rewind(copy.boxGraph, updates))
        }))
        if (status === "failure") {console.warn("Could not read the whole history", error)}
        if (copy.boxGraph.inTransaction()) {copy.boxGraph.abortTransaction()}
        copy.terminate()
        return {steps: HistorySteps.build(facts.toReversed()), complete: status === "success"}
    }

    const rewind = (graph: BoxGraph, updates: ReadonlyArray<Update>): void => {
        graph.beginTransaction()
        // a plugin adds these on its own, outside the history
        updates.forEach(update => {
            if (update.type !== "new") {return}
            graph.findBox(update.uuid).ifSome(box => box.incomingEdges().map(pointer => pointer.box)
                .filter(source => source.isAttached() && isInstanceOf(source, WclapParameterBox))
                .forEach(source => source.delete()))
        })
        updates.toReversed().forEach(update => update.inverse(graph))
        graph.endTransaction(true)
    }
}
