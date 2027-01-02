import {DefaultObservableValue, Errors, isDefined, Notifier, Observer, Progress, RuntimeNotifier, Subscription} from "@opendaw/lib-std"
import {Files} from "@opendaw/lib-dom"
import {Promises} from "@opendaw/lib-runtime"
import {PluginCatalogue, PluginCompatibility, PluginDeviceKey, PluginManifest, PluginManifests} from "@opendaw/studio-adapters"
import {FilePickerAcceptTypes, PluginPackages, PluginStorage, WclapBundles, WclapStorage} from "@opendaw/studio-core"
import {Dialogs} from "@/ui/components/dialogs"
import {CommunityAPI} from "@/opendaw-api/CommunityAPI"
import {OdplugIndexEntry} from "@/opendaw-api/OdplugIndex"
import {WclapIndexEntry} from "@/opendaw-api/WclapIndex"
import {WclapDescriber} from "@/service/WclapDescriber"
import {WclapUpdates} from "@/service/WclapUpdates"
import type {PluginListing} from "@/ui/browse/PluginListing"

// plugins from outside: installed from an .odplug after a warning, kept for the next start, removed by the user
export namespace PluginInstalls {
    const changes: Notifier<void> = new Notifier()

    export const subscribe = (observer: Observer<void>): Subscription => changes.subscribe(observer)

    export const deviceKeyOf = PluginDeviceKey.of

    export const notifyChanged = (): void => changes.notify()

    export const install = async (): Promise<void> => {
        const files = await Promises.tryCatch(Files.open(FilePickerAcceptTypes.AnyPluginFiles))
        if (files.status === "rejected") {
            if (!Errors.isAbort(files.error)) {throw files.error}
            return
        }
        const [file] = files.value
        if (!isDefined(file)) {return}
        const wclap = !file.name.toLowerCase().endsWith(PluginStorage.Extension)
        const approved = await Dialogs.approve({
            headline: "Install Plugin",
            message: `${file.name} adds its own devices to openDAW. `
                + (wclap ? "Its code runs in the audio engine and, for its window, in the browser. "
                    : "Its code runs sandboxed, with no access to the internet or your other projects. It can change its own devices "
                    + "and open openDAW's file dialogs. ")
                + "Only install plugins from people you trust.",
            approveText: "Install", cancelText: "Cancel"
        })
        if (!approved) {return}
        const installed = await Promises.tryCatch(file.arrayBuffer().then(archive => wclap ? importWclap(archive) : importOdplug(archive)))
        notifyChanged()
        if (installed.status === "rejected") {
            return Dialogs.info({headline: "Plugin Not Installed", message: `${file.name}: ${reasonOf(installed.error)}`})
        }
        return Dialogs.info({
            headline: "Plugin Installed",
            message: `${installed.value.label} is installed. You find it in the device browser. ${installed.value.note}`.trimEnd()
        })
    }

    // the name for the message and what the user has to know
    type Imported = { readonly label: string, readonly note: string }

    const importOdplug = async (archive: ArrayBuffer): Promise<Imported> => {
        const {id} = await PluginPackages.manifestOf(archive)
        const before = PluginCatalogue.added.find(manifest => manifest.id === id)
        const {plugin: {manifest}} = await PluginStorage.install(archive)
        const label = labelOf(manifest)
        const losses = isDefined(before) ? PluginCompatibility.odplug(PluginManifests.settingsOf(before), PluginManifests.settingsOf(manifest)) : []
        return {label, note: isDefined(before) && losses.length > 0
            ? `Devices that use ${labelOf(before)} keep that version, they cannot be updated: ${losses.join(", ")}.` : ""}
    }

    const labelOf = ({name, version}: PluginManifest): string => isDefined(version) ? `${name} ${version}` : name

    const importWclap = async (archive: ArrayBuffer): Promise<Imported> => {
        const url = await WclapStorage.urlFor(archive)
        await WclapBundles.register(url, archive)
        const plugins = await WclapDescriber.describe(url)
        if (plugins.length === 0) {throw new Error("the file holds no plugin")}
        await WclapStorage.store(archive)
        return {label: plugins.map(({name}) => name).join(", "), note: ""}
    }

    // a WebCLAP of a catalogue, installed at a click like an odPlug
    export const installWclap = async (entry: WclapIndexEntry): Promise<void> => {
        const progress = new DefaultObservableValue(0.0)
        const abort = new AbortController()
        const dialog = RuntimeNotifier.progress({
            headline: "Downloading Plugin", message: entry.name, progress, cancel: () => abort.abort(Errors.AbortError)
        })
        const stored = await Promises.tryCatch(WclapUpdates.fetch(entry, value => progress.setValue(value), abort.signal))
        dialog.terminate()
        notifyChanged()
        if (stored.status === "rejected") {
            if (Errors.isAbort(stored.error)) {return}
            return Dialogs.info({headline: "Plugin Not Installed", message: `${entry.name}: ${reasonOf(stored.error)}`})
        }
        return Dialogs.info({headline: "Plugin Installed", message: `${entry.name} is installed. You find it in the device browser.`})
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
        return Dialogs.info({
            headline: update ? "Plugin Updated" : "Plugin Installed",
            message: `${entry.name} ${entry.version} is installed. You find it in the device browser.`
        })
    }

    export const installListed = ({source}: PluginListing.Entry): Promise<void> => {
        switch (source.type) {
            case "shared-odplug": return installFromCommunity(source.entry)
            case "shared-wclap": return installWclap(source.entry)
            case "stored-odplug":
            case "stored-wclap": return Promise.resolve()
        }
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
        notifyChanged()
        if (plugin.status === "rejected") {throw plugin.error}
        return plugin.value
    }

    // the dialog listing the plugins that failed is not awaited, the studio starts behind it
    // what went wrong in words, the stack goes to the console
    const reasonOf = (reason: unknown): string => reason instanceof Error ? reason.message : Errors.toString(reason)

    export const restore = async (): Promise<void> => {
        const failures = await PluginStorage.restore()
        notifyChanged()
        PluginStorage.subscribe(notifyChanged)
        if (failures.length === 0) {return}
        failures.forEach(({file, reason}) => console.warn(`The plugin ${file} could not be installed`, reason))
        Dialogs.info({
            headline: "Plugins Not Installed",
            message: failures.map(({file, reason}) => `${file}: ${reasonOf(reason)}`).join("\n")
                + "\n\nRemove them in the dashboard under Plugins."
        }).finally()
    }

    export const installFromFile = (): Promise<void> => install().catch(reason => Dialogs.info({
        headline: "Plugin Not Installed", message: reasonOf(reason)
    }))
}
