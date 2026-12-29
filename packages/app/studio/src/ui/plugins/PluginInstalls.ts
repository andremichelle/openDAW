import {DefaultObservableValue, Errors, isDefined, Notifier, Observer, Option, Progress, RuntimeNotifier, Subscription} from "@opendaw/lib-std"
import {Files} from "@opendaw/lib-dom"
import {Promises} from "@opendaw/lib-runtime"
import {PluginCatalogue, PluginDeviceKey, PluginManifest} from "@opendaw/studio-adapters"
import {FilePickerAcceptTypes, PluginPackages, PluginStorage} from "@opendaw/studio-core"
import {Dialogs} from "@/ui/components/dialogs"
import {CommunityAPI} from "@/opendaw-api/CommunityAPI"
import {OdplugIndexEntry} from "@/opendaw-api/OdplugIndex"

// plugins from outside: installed from an .odplug after a warning, kept for the next start, removed by the user
export namespace PluginInstalls {
    const stored: Array<string> = []
    const changes: Notifier<void> = new Notifier()

    // a kept plugin: its file and its manifest while it is installed in this session
    export type Kept = { readonly file: string, readonly id: string, readonly manifest: Option<PluginManifest> }

    export const kept = (): ReadonlyArray<Kept> => stored.map(file => {
        const id = idOf(file)
        return {file, id, manifest: Option.wrap(PluginCatalogue.added.find(manifest => manifest.id === id))}
    })

    export const subscribe = (observer: Observer<void>): Subscription => changes.subscribe(observer)

    export const deviceKeyOf = PluginDeviceKey.of

    const refresh = (): Promise<void> => PluginStorage.list().then(files => {
        stored.splice(0, stored.length, ...files)
        changes.notify()
    })

    export const install = async (): Promise<void> => {
        const files = await Promises.tryCatch(Files.open(FilePickerAcceptTypes.PluginFiles))
        if (files.status === "rejected") {
            if (!Errors.isAbort(files.error)) {throw files.error}
            return
        }
        const [file] = files.value
        if (!isDefined(file)) {return}
        const approved = await Dialogs.approve({
            headline: "Install Plugin",
            message: `${file.name} adds its own devices to openDAW. Its code runs sandboxed, with no access to the internet `
                + "or your other projects. It can change its own devices and open openDAW's file dialogs. "
                + "Only install plugins from people you trust.",
            approveText: "Install", cancelText: "Cancel"
        })
        if (!approved) {return}
        const installed = await Promises.tryCatch(file.arrayBuffer().then(archive => PluginStorage.install(archive)))
        await refresh()
        if (installed.status === "rejected") {
            return Dialogs.info({headline: "Plugin Not Installed", message: `${file.name}: ${reasonOf(installed.error)}`})
        }
        if (installed.value.type === "next-start") {return informNextStart(installed.value.manifest)}
        const {name, version} = installed.value.plugin.manifest
        return Dialogs.info({
            headline: "Plugin Installed",
            message: `${name}${isDefined(version) ? ` ${version}` : ""} is installed. You find it in the device browser.`
        })
    }

    // an odPlug shared on the openDAW Community, installed at a click (founder, 2026-12-21: no warning for these); a newer
    // version takes the place of the installed one
    export const installFromCommunity = async (entry: OdplugIndexEntry): Promise<void> => {
        const update = PluginCatalogue.added.some(({id}) => id === entry.id)
        const installed = await Promises.tryCatch(downloadAndInstall(entry))
        if (installed.status === "rejected") {
            if (Errors.isAbort(installed.error)) {return}
            return Dialogs.info({headline: "Plugin Not Installed", message: `${entry.name}: ${reasonOf(installed.error)}`})
        }
        if (installed.value.type === "next-start") {return informNextStart(installed.value.manifest)}
        return Dialogs.info({
            headline: update ? "Plugin Updated" : "Plugin Installed",
            message: `${entry.name} ${entry.version} is installed. You find it in the device browser.`
        })
    }

    // with a progress dialog, which can cancel it
    export const downloadAndInstall = (entry: OdplugIndexEntry): Promise<PluginPackages.Installation> => {
        const progress = new DefaultObservableValue(0.0)
        const abort = new AbortController()
        const dialog = RuntimeNotifier.progress({
            headline: "Downloading Plugin", message: entry.name, progress, cancel: () => abort.abort()
        })
        return fetchAndInstall(entry, value => progress.setValue(value), abort.signal).finally(() => dialog.terminate())
    }

    // downloads and installs it, nothing asked (the device browser shows its own loading)
    export const fetchAndInstall = async (entry: OdplugIndexEntry, progress: Progress.Handler = Progress.Empty,
                                          signal?: AbortSignal): Promise<PluginPackages.Installation> => {
        const archive = await CommunityAPI.get().loadOdplug(entry, progress, signal)
        const plugin = await Promises.tryCatch(PluginStorage.install(archive))
        await refresh()
        if (plugin.status === "rejected") {throw plugin.error}
        return plugin.value
    }

    export const nextStartMessage = ({name, version}: PluginManifest): string =>
        `${name}${isDefined(version) ? ` ${version}` : ""} is downloaded. It changes the plugin's fields, which openDAW loads `
        + "when it starts. Reload openDAW to use it."

    const informNextStart = (manifest: PluginManifest): Promise<void> =>
        Dialogs.info({headline: "Reload Needed", message: nextStartMessage(manifest)})

    // the dialog listing the plugins that failed is not awaited, the studio starts behind it
    // what went wrong in words, the stack goes to the console
    const reasonOf = (reason: unknown): string => reason instanceof Error ? reason.message : Errors.toString(reason)

    export const restore = async (): Promise<void> => {
        const failures = await PluginStorage.restore()
        await refresh()
        PluginStorage.subscribe(() => refresh())
        if (failures.length === 0) {return}
        failures.forEach(({file, reason}) => console.warn(`The plugin ${file} could not be installed`, reason))
        Dialogs.info({
            headline: "Plugins Not Installed",
            message: failures.map(({file, reason}) => `${file}: ${reasonOf(reason)}`).join("\n")
                + "\n\nRemove them in the dashboard under odPlug."
        }).finally()
    }

    export const installFromFile = (): Promise<void> => install().catch(reason => Dialogs.info({
        headline: "Plugin Not Installed", message: reasonOf(reason)
    }))

    const idOf = (file: string): string => file.slice(0, -PluginStorage.Extension.length)

    const labelOf = (file: string): string =>
        PluginCatalogue.added.find(({id}) => id === idOf(file))?.name ?? idOf(file)

    export const remove = (file: string): Promise<void> => removeFile(file).catch(reason => Dialogs.info({
        headline: "Plugin Not Removed", message: reasonOf(reason)
    }))

    const removeFile = async (file: string): Promise<void> => {
        const approved = await Dialogs.approve({
            headline: "Remove Plugin",
            message: `Delete ${labelOf(file)} from this device?`,
            approveText: "Remove", cancelText: "Cancel"
        })
        if (!approved) {return}
        const label = labelOf(file)
        await PluginStorage.remove(idOf(file))
        await refresh()
        await Dialogs.info({
            headline: "Plugin Removed",
            message: `${label} is deleted and stays loaded until you reload openDAW. After the reload, projects that use it `
                + "show its devices as unavailable."
        })
    }
}
