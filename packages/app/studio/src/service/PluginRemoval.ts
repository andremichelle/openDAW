import {Bytes, EmptyProcedure, Option, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {PluginStorage, StorageScan, WclapStorage} from "@opendaw/studio-core"
import {WclapCatalog} from "@/opendaw-api/WclapCatalog"
import {StorageDeletion} from "@/storage/StorageDeletion"
import {StorageInspector} from "@/storage/StorageInspector"
import {StorageReport} from "@/storage/StorageReport"
import {WclapLineage} from "@/service/WclapLineage"
import {StudioService} from "@/service/StudioService"

// Takes a plugin off this device after telling what uses it, with the older versions nothing uses. The open project keeps its plugins
export namespace PluginRemoval {
    export type Target = { readonly format: "odPlug" | "WebCLAP", readonly id: string, readonly name: string }

    // the older versions of a plugin: the ones to delete with it and what to tell about them
    export type Older = { readonly unused: ReadonlyArray<StorageScan.Asset>, readonly notes: ReadonlyArray<string> }

    const olderOdplugs = async (report: StorageScan.Report, id: string): Promise<ReadonlyArray<StorageScan.Asset>> => {
        const owned = await Promise.all(report.assets.map(async asset => {
            if (asset.kind !== "odplug" || asset.installed || !UUID.validateString(asset.id)) {return false}
            const version = await Promises.tryCatch(PluginStorage.versionOfBuild(asset.id))
            return version.status === "resolved" && version.value.mapOr(version => version.id === id, false)
        }))
        return report.assets.filter((_, index) => owned[index])
    }

    const olderWclaps = async (report: StorageScan.Report, id: string): Promise<ReadonlyArray<StorageScan.Asset>> => {
        const published = await Promises.tryCatch(WclapCatalog.get().all())
        if (published.status === "rejected") {return []}
        const replaced = WclapLineage.olderThan(published.value, id)
        return report.assets.filter(asset => asset.kind === "wclap" && replaced.includes(asset.id))
    }

    export const olderOf = async (report: StorageScan.Report, {format, id}: Pick<Target, "format" | "id">): Promise<Older> => {
        const versions = await (format === "odPlug" ? olderOdplugs(report, id) : olderWclaps(report, id))
        if (versions.length === 0) {return {unused: [], notes: []}}
        // a WebCLAP has no version number to tell its files apart
        const describe = (assets: ReadonlyArray<StorageScan.Asset>): string => format === "odPlug"
            ? StorageReport.summarize(assets.map(({name}) => name)) : assets.length === 1 ? "1 file" : `${assets.length} files`
        if (report.failures.length > 0) {
            return {unused: [], notes: [`Older versions stay, some files could not be checked for them: ${describe(versions)}`]}
        }
        const unused = versions.filter(({usedBy}) => usedBy.length === 0)
        const used = versions.filter(({usedBy}) => usedBy.length > 0)
        const users = Array.from(new Set(used.flatMap(({usedBy}) => usedBy.map(ref => StorageReport.nameOf(report, ref)))))
        return {
            unused, notes: [
                ...(unused.length > 0 ? [`Older versions that nothing uses are deleted too: ${describe(unused)} (${Bytes.toString(StorageReport.sizeOf(unused))})`] : []),
                ...(used.length > 0 ? [`Older versions that are still used stay on this device: ${describe(used)}, used by ${StorageReport.summarize(users)}.`] : [])
            ]
        }
    }

    export const run = async (service: StudioService, {format, id, name}: Target): Promise<boolean> => {
        const dialog = RuntimeNotifier.progress({headline: "Checking Plugin Usages"})
        const scanned = await Promises.tryCatch(StorageInspector.scan(EmptyProcedure, EmptyProcedure))
        dialog.terminate()
        if (scanned.status === "rejected") {
            await RuntimeNotifier.info({headline: "Could not check the usages", message: String(scanned.error)})
            return false
        }
        const profile = service.projectProfileService.getValue()
        const openProjectId: Option<string> = profile.map(({uuid}) => UUID.toString(uuid))
        const report = profile.mapOr(({uuid, project}) => StorageReport.withOpenProject(scanned.value, UUID.toString(uuid),
            StorageScan.referencesOf(project.boxGraph).refs), scanned.value)
        const asset = format === "WebCLAP" ? id : await PluginStorage.contentIdOf(id).catch(() => id)
        const usedBy = report.assets.find(entry => StorageReport.isSame(entry, {kind: format === "WebCLAP" ? "wclap" : "odplug", id: asset}))?.usedBy ?? []
        if (usedBy.some(ref => ref.kind === "project" && openProjectId.contains(ref.id))) {
            await RuntimeNotifier.info({headline: "In Use", message: `'${name}' is used by the open project. Remove it there first.`})
            return false
        }
        const users = Array.from(new Set(usedBy.map(ref => StorageReport.nameOf(report, ref))))
        const older = await olderOf(report, {format, id})
        const approved = await RuntimeNotifier.approve({
            headline: "Remove Plugin",
            message: [
                ...(users.length > 0 ? [`'${name}' is used by ${StorageReport.summarize(users)}. It will be missing there.`] : []),
                ...older.notes,
                ...(report.failures.length > 0 ? [`Some projects or presets could not be read. They may need '${name}' too.`] : []),
                `Delete '${name}' from this device and from your cloud backup?`
            ].join("\n\n"),
            approveText: "Remove", cancelText: "Cancel"
        })
        if (!approved) {return false}
        for (const version of older.unused) {await StorageDeletion.deleteAsset(version)}
        await (format === "WebCLAP" ? WclapStorage.remove(id) : PluginStorage.remove(id))
        return true
    }
}
