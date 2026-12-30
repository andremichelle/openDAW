import {isDefined, Provider, TimeSpan, UUID} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {SchemaBox} from "@opendaw/lib-box"
import {PluginCatalogue} from "@opendaw/studio-adapters"
import {PluginPackages, PluginStorage, PluginUpdates, Project, WclapBoxes, WclapBuilds, WclapBundles, WclapStorage} from "@opendaw/studio-core"
import {createWclapRehearser} from "@opendaw/studio-core-wasm"
import {CommunityAPI} from "@/opendaw-api/CommunityAPI"
import {OdplugIndexEntry} from "@/opendaw-api/OdplugIndex"
import {WclapCatalog} from "@/opendaw-api/WclapCatalog"
import {UpdateNotes} from "@/service/UpdateNotes"
import {WclapLineage} from "@/service/WclapLineage"
import {WclapUpdates} from "@/service/WclapUpdates"

// A project about to open gets the newest version of a plugin that its author calls backwards compatible and that openDAW
// measured to sound like the one it has, nothing asked. Whatever fails leaves its devices as they are (plans/plugin-versions.md, section 4)
export namespace SameSoundUpdates {
    const IndexTimeout = TimeSpan.seconds(5)
    const DownloadTimeout = TimeSpan.seconds(20)

    const updateOdplugs = async ({boxGraph}: Project): Promise<void> => {
        const buildOf = (box: SchemaBox) => PluginCatalogue.byBoxType(box.name).unwrapOrUndefined()?.build
        const boxes = boxGraph.boxes().filter(box => box instanceof SchemaBox).filter(box => isDefined(box.tags.deviceType) && isDefined(buildOf(box)))
        if (boxes.length === 0) {return}
        const {plugins} = await Promises.timeout(CommunityAPI.get().odplugs(), IndexTimeout, "The Community did not answer")
        for (const entry of plugins) {
            const devices = boxes.filter(box => UpdateNotes.isSameSound(entry, buildOf(box) ?? ""))
            if (devices.length === 0) {continue}
            await keepGoing(entry.name, () => updateOdplug(entry, boxGraph, devices))
        }
    }

    // one plugin that cannot be updated leaves the others their update
    const keepGoing = async (name: string, update: Provider<Promise<void>>): Promise<void> => {
        const result = await Promises.tryCatch(update())
        if (result.status === "rejected") {console.warn(`${name} keeps its version`, result.error)}
    }

    const updateOdplug = async (entry: OdplugIndexEntry, boxGraph: Project["boxGraph"], devices: ReadonlyArray<SchemaBox>): Promise<void> => {
        const key = `${entry.id}:${entry.uuid}`
        // a version tried in this session for a measurement runs without being kept
        if (PluginPackages.byId(key).isEmpty() || !await PluginStorage.holds({id: entry.id, build: UUID.asString(entry.uuid)})) {
            const archive = await Promises.timeout(CommunityAPI.get().loadOdplug(entry), DownloadTimeout, "The download takes too long")
            const newest = PluginPackages.byId(entry.id).unwrapOrUndefined()?.manifest.build
            // a version of one's own that the Community does not know stays the one of new devices, a removed plugin stays removed
            const replaces = isDefined(newest) && entry.supersedes.includes(newest) && await PluginStorage.isInstalled(entry.id)
            await (replaces ? PluginStorage.install(archive) : PluginStorage.installBeside(archive))
        }
        await PluginUpdates.runOffline(boxGraph, devices, PluginPackages.byId(key).unwrap(key).manifest)
    }

    const updateWclaps = async ({boxGraph}: Project): Promise<void> => {
        const boxes = boxGraph.boxes().filter(WclapBoxes.is).filter(box => WclapStorage.isLocal(box.url.getValue()))
        if (boxes.length === 0) {return}
        const entries = await Promises.timeout(WclapCatalog.get().all(), IndexTimeout, "The Community did not answer")
        const [stored, removed] = await Promise.all([WclapStorage.list(), WclapStorage.tombstones()])
        const rehearse = createWclapRehearser(WclapBundles.fetch)
        for (const entry of entries) {
            const devices = boxes.filter(box => UpdateNotes.isSameSound(entry, WclapStorage.idOf(box.url.getValue())))
            // a removed plugin stays removed, its devices keep the build that stayed for them
            if (devices.length === 0 || WclapLineage.isRemoved(entry, stored, removed)) {continue}
            await keepGoing(entry.name, async () => {
                const url = await Promises.timeout(WclapUpdates.fetch(entry), DownloadTimeout, "The download takes too long")
                await WclapBuilds.runOffline(boxGraph, devices, url, ({url, clapId, state}) => rehearse(url, clapId, state))
            })
        }
    }

    export const apply = async (project: Project): Promise<void> => {
        const results = [await Promises.tryCatch(updateOdplugs(project)), await Promises.tryCatch(updateWclaps(project))]
        results.forEach(result => {if (result.status === "rejected") {console.warn("Plugins keep their version", result.error)}})
    }
}
