import css from "./PluginUpdateDialog.sass?inline"
import {DefaultObservableValue, Errors, Procedure, Progress, RuntimeNotifier, Terminator} from "@opendaw/lib-std"
import {Html} from "@opendaw/lib-dom"
import {Promises} from "@opendaw/lib-runtime"
import {createElement} from "@opendaw/lib-jsx"
import {OdplugUpdates} from "@/service/OdplugUpdates"
import {WclapUpdates} from "@/service/WclapUpdates"
import {PluginInstalls} from "@/ui/plugins/PluginInstalls"
import {Dialogs} from "@/ui/components/dialogs"
import {ScrollFade} from "@/ui/components/ScrollFade"

const className = Html.adoptStyleSheet(css, "PluginUpdateDialog")

// Gets the newest versions of the plugins on this device, for new devices. Projects keep the versions they use
export namespace PluginUpdateDialog {
    type Update = {
        readonly name: string, readonly label: string
        readonly install: (progress: Progress.Handler, signal: AbortSignal) => Promise<unknown>
    }

    const updates = async (): Promise<ReadonlyArray<Update>> => {
        const [odplugs, wclaps] = await Promise.all([OdplugUpdates.find().catch(() => []), WclapUpdates.find().catch(() => [])])
        return [
            ...odplugs.map((update): Update => ({
                name: update.entry.name, label: OdplugUpdates.labelOf(update),
                install: (progress, signal) => PluginInstalls.fetchAndInstall(update.entry, progress, signal)
            })),
            ...wclaps.map(({successor}): Update => ({
                name: successor.name, label: "new file",
                install: (progress, signal) => WclapUpdates.fetch(successor, progress, signal)
            }))
        ].toSorted((a, b) => a.name.localeCompare(b.name))
    }

    export const find = async (): Promise<ReadonlyArray<string>> => (await updates()).map(({name, label}) => `${name} ${label}`)

    export const open = async (): Promise<void> => {
        const outdated = await updates()
        if (outdated.length === 0) {return}
        const lifecycle = new Terminator()
        const list: HTMLElement = <ul>{outdated.map(({name, label}) => <li><span>{name}</span><span>{label}</span></li>)}</ul>
        ScrollFade.install(lifecycle, list)
        const shown = await Promises.tryCatch(Dialogs.show({
            headline: "Update Plugins",
            content: (
                <div className={className}>
                    <p>There are newer versions of:</p>
                    {list}
                    <p>New devices use them. Your projects keep the versions they have, you update a device from its menu.</p>
                </div>
            ),
            okText: "Update"
        }))
        lifecycle.terminate()
        if (shown.status === "rejected") {
            if (Errors.isAbort(shown.error)) {return}
            throw shown.error
        }
        const progress = new DefaultObservableValue(0.0)
        const abort = new AbortController()
        const dialog = RuntimeNotifier.progress({
            headline: "Updating Plugins", progress, cancel: () => abort.abort(Errors.AbortError)
        })
        const updated: Array<string> = []
        const failed: Array<string> = []
        const advance = (index: number): Procedure<number> => value => progress.setValue((index + value) / outdated.length)
        for (const [index, {name, install}] of outdated.entries()) {
            const result = await Promises.tryCatch(install(advance(index), abort.signal))
            if (result.status === "resolved") {
                updated.push(name)
            } else if (Errors.isAbort(result.error)) {
                break
            } else {
                console.warn(`The update of ${name} failed`, result.error)
                failed.push(`${name}: ${result.error instanceof Error ? result.error.message : String(result.error)}`)
            }
        }
        dialog.terminate()
        PluginInstalls.notifyChanged()
        if (failed.length === 0) {
            if (updated.length > 0) {RuntimeNotifier.notify({message: `Updated ${updated.join(", ")}.`, icon: "Info"})}
            return
        }
        await RuntimeNotifier.info({
            headline: "Not Everything Was Updated",
            message: [...(updated.length > 0 ? [`Updated: ${updated.join(", ")}`] : []), ...failed].join("\n")
        })
    }
}
