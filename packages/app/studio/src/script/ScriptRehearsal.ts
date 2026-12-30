import {Func, Nullable} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {DialogValue, ScriptExecutionContext, ScriptHost, ScriptHostProtocol} from "@opendaw/studio-scripting"

export type RehearsalOutcome =
    // the script stands at its dialog, which stays open and unanswered
    | { readonly type: "dialog" }
    // it ran to its end and opened or changed a project
    | { readonly type: "project" }
    // it ran to its end without either; `asked`: it asked for the open project and there was none
    | { readonly type: "nothing", readonly asked: boolean }

// A script run with nobody before the studio (the picture page), up to the first thing there is to see
export namespace ScriptRehearsal {
    export const run = async (create: Func<Func<ScriptHostProtocol, ScriptHostProtocol>, ScriptHost>,
                              script: string, context: ScriptExecutionContext): Promise<RehearsalOutcome> => {
        const changes: Array<Promise<unknown>> = []
        const stopped = Promise.withResolvers<RehearsalOutcome>()
        let opened = false
        let asked = false
        // shows the dialog and leaves the script waiting for its answer
        const stopAt = <T>(show: () => unknown): Promise<T> => {
            show()
            stopped.resolve({type: "dialog"})
            return new Promise<T>(() => {})
        }
        const host = create(studio => ({
            ...studio,
            // a script does not wait for the project it opens or changes: the picture does
            openProject: (buffer, name) => {
                opened = true
                changes.push(Promise.resolve(studio.openProject(buffer, name)))
            },
            applyUpdates: (updates, checksum) => {changes.push(Promise.resolve(studio.applyUpdates(updates, checksum)))},
            hasProject: async () => {
                const has = await studio.hasProject()
                if (!has) {asked = true}
                return has
            },
            fetchProject: () => studio.fetchProject().catch(error => {
                asked = true
                return Promise.reject(error)
            }),
            showDialog: request => stopAt<Nullable<ReadonlyArray<DialogValue>>>(() => studio.showDialog(request)),
            saveFile: (buffer, fileName, mimeType) => stopAt<void>(() => studio.saveFile(buffer, fileName, mimeType)),
            // the script's own project tells more than what it says about it; "no project is open" is no picture
            showInfo: async (headline, message) => {
                if (opened || asked) {return}
                return stopAt<void>(() => studio.showInfo(headline, message))
            }
        }))
        const finished = host.evaluateScript(script, context).then((): RehearsalOutcome =>
            changes.length > 0 ? {type: "project"} : {type: "nothing", asked})
        const {status, value, error} = await Promises.tryCatch(Promise.race([stopped.promise, finished]))
        // a script that needs a project may give up with an error of its own
        if (status === "rejected") {return asked ? {type: "nothing", asked} : Promise.reject(error)}
        await Promise.all(changes)
        return value
    }
}
