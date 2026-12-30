import {Exec, RuntimeNotifier} from "@opendaw/lib-std"
import {PluginLoader} from "@opendaw/studio-core"

// a plugin that does not load is reported and the action does not run
export namespace PluginActions {
    export const after = (boxNames: ReadonlyArray<string>, action: Exec): void => {
        PluginLoader.ensure(PluginLoader.keysOf(boxNames)).then(action, (reason: unknown) => RuntimeNotifier.notify({
            message: `The plugin could not load: ${reason instanceof Error ? reason.message : String(reason)}`,
            icon: "Warning"
        }))
    }
}
