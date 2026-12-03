import {Exec, RuntimeNotifier} from "@opendaw/lib-std"
import {PluginLoader} from "@opendaw/studio-core"

// A user action that creates plugin boxes waits for their plugins (plans/opendaw-plugins.md, decision 14), then runs
// as one edit. A plugin that does not load is reported and the action does not run.
export namespace PluginActions {
    export const after = (boxNames: ReadonlyArray<string>, action: Exec): void => {
        PluginLoader.ensure(PluginLoader.idsOf(boxNames)).then(action, (reason: unknown) => RuntimeNotifier.notify({
            message: `The plugin could not load: ${reason instanceof Error ? reason.message : String(reason)}`,
            icon: "Warning"
        }))
    }
}
