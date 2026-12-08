import {Errors, isDefined} from "@opendaw/lib-std"
import {Files} from "@opendaw/lib-dom"
import {Promises} from "@opendaw/lib-runtime"
import {PluginCatalogue} from "@opendaw/studio-adapters"
import {FilePickerAcceptTypes, MenuItem, PluginStorage} from "@opendaw/studio-core"
import {Dialogs} from "@/ui/components/dialogs"

// plugins from outside: installed from an .odplug after a warning, kept for the next start, removed by the user
export namespace PluginInstalls {
    const stored: Array<string> = []

    // the device browser's key of an added plugin, apart from every stock key
    export const deviceKeyOf = (id: string): string => `plugin:${id}`

    const refresh = (): Promise<void> => PluginStorage.list().then(files => {stored.splice(0, stored.length, ...files)})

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
            message: `${file.name} runs inside openDAW with the same access as openDAW itself: your projects, your samples `
                + "and everything this page can do. Only install plugins from people you trust.",
            approveText: "Install", cancelText: "Cancel"
        })
        if (!approved) {return}
        const installed = await Promises.tryCatch(file.arrayBuffer().then(archive => PluginStorage.install(archive)))
        await refresh()
        if (installed.status === "rejected") {
            return Dialogs.info({headline: "Plugin Not Installed", message: `${file.name}: ${reasonOf(installed.error)}`})
        }
        const {manifest: {name, version}} = installed.value
        return Dialogs.info({
            headline: "Plugin Installed",
            message: `${name}${isDefined(version) ? ` ${version}` : ""} is installed. You find it in the device browser.`
        })
    }

    // the dialog listing the plugins that failed is not awaited, the studio starts behind it
    // what went wrong in words, the stack goes to the console
    const reasonOf = (reason: unknown): string => reason instanceof Error ? reason.message : Errors.toString(reason)

    export const restore = async (): Promise<void> => {
        const failures = await PluginStorage.restore()
        await refresh()
        if (failures.length === 0) {return}
        failures.forEach(({file, reason}) => console.warn(`The plugin ${file} could not be installed`, reason))
        Dialogs.info({
            headline: "Plugins Not Installed",
            message: failures.map(({file, reason}) => `${file}: ${reasonOf(reason)}`).join("\n")
                + "\n\nRemove them in the studio menu under Plugins."
        }).finally()
    }

    export const menu = (): MenuItem => MenuItem.default({label: "Plugins"})
        .setRuntimeChildrenProcedure(parent => {
            parent.addMenuItem(MenuItem.default({label: "Install from File..."})
                .setTriggerProcedure(() => install().catch(reason => Dialogs.info({
                    headline: "Plugin Not Installed", message: reasonOf(reason)
                }))))
            stored.forEach((file, index) => parent.addMenuItem(
                MenuItem.default({label: `Remove ${labelOf(file)}`, separatorBefore: index === 0})
                    .setTriggerProcedure(() => remove(file).catch(reason => Dialogs.info({
                        headline: "Plugin Not Removed", message: reasonOf(reason)
                    })))))
        })

    const idOf = (file: string): string => file.slice(0, -PluginStorage.Extension.length)

    const labelOf = (file: string): string =>
        PluginCatalogue.added.find(({id}) => id === idOf(file))?.name ?? idOf(file)

    const remove = async (file: string): Promise<void> => {
        const approved = await Dialogs.approve({
            headline: "Remove Plugin",
            message: `${labelOf(file)} is not installed at the next start. Projects that use it show its devices as unavailable.`,
            approveText: "Remove", cancelText: "Cancel"
        })
        if (!approved) {return}
        await PluginStorage.remove(idOf(file))
        await refresh()
    }
}
