import css from "./OdplugUpdateDialog.sass?inline"
import {DefaultObservableValue, Errors, RuntimeNotifier} from "@opendaw/lib-std"
import {Html} from "@opendaw/lib-dom"
import {Promises} from "@opendaw/lib-runtime"
import {createElement} from "@opendaw/lib-jsx"
import {OdplugUpdates} from "@/service/OdplugUpdates"
import {PluginInstalls} from "@/ui/plugins/PluginInstalls"
import {Dialogs} from "@/ui/components/dialogs"

const className = Html.adoptStyleSheet(css, "OdplugUpdateDialog")

// Replaces the installed odPlugs by the files the openDAW Community shares now
export namespace OdplugUpdateDialog {
    export const open = async (): Promise<void> => {
        const outdated = await OdplugUpdates.find()
        if (outdated.length === 0) {return}
        const shown = await Promises.tryCatch(Dialogs.show({
            headline: "Update openDAW Plugins",
            content: (
                <div className={className}>
                    <p>The openDAW Community has updates for:</p>
                    <ul>{outdated.map(update => (
                        <li><span>{update.entry.name}</span><span>{OdplugUpdates.labelOf(update)}</span></li>
                    ))}</ul>
                </div>
            ),
            okText: "Update"
        }))
        if (shown.status === "rejected") {
            if (Errors.isAbort(shown.error)) {return}
            throw shown.error
        }
        const progress = new DefaultObservableValue(0.0)
        const abort = new AbortController()
        const dialog = RuntimeNotifier.progress({
            headline: "Updating openDAW Plugins", progress, cancel: () => abort.abort()
        })
        const updated: Array<string> = []
        const reload: Array<string> = []
        const failed: Array<string> = []
        for (const [index, {entry}] of outdated.entries()) {
            const result = await Promises.tryCatch(PluginInstalls.fetchAndInstall(entry,
                value => progress.setValue((index + value) / outdated.length), abort.signal))
            if (result.status === "resolved") {
                (result.value.type === "installed" ? updated : reload).push(entry.name)
            } else if (Errors.isAbort(result.error)) {
                break
            } else {
                console.warn(`The update of ${entry.name} failed`, result.error)
                failed.push(`${entry.name}: ${result.error instanceof Error ? result.error.message : String(result.error)}`)
            }
        }
        dialog.terminate()
        if (reload.length === 0 && failed.length === 0) {
            if (updated.length > 0) {RuntimeNotifier.notify({message: `Updated ${updated.join(", ")}.`, icon: "Info"})}
            return
        }
        await RuntimeNotifier.info({
            headline: failed.length > 0 ? "Not Everything Was Updated" : "Reload Needed",
            message: [
                ...(updated.length > 0 ? [`Updated: ${updated.join(", ")}`] : []),
                ...(reload.length > 0 ? [`Reload openDAW to use the update of: ${reload.join(", ")}`] : []),
                ...failed
            ].join("\n")
        })
    }
}
