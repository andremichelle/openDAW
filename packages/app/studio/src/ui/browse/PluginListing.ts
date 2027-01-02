import {isDefined, Option, StringComparator} from "@opendaw/lib-std"
import {PluginCatalogue, PluginManifest, WclapPluginInfo} from "@opendaw/studio-adapters"
import {PluginStorage, WclapStorage} from "@opendaw/studio-core"
import {OdplugIndexEntry} from "@/opendaw-api/OdplugIndex"
import {WclapIndex, WclapIndexEntry} from "@/opendaw-api/WclapIndex"
import {WclapCatalog} from "@/opendaw-api/WclapCatalog"
import {CommunityAPI} from "@/opendaw-api/CommunityAPI"
import {OdplugUpdates} from "@/service/OdplugUpdates"
import {WclapDescriber} from "@/service/WclapDescriber"
import {WclapLineage} from "@/service/WclapLineage"
import {WclapNames} from "@/service/WclapNames"
import {AssetLocation} from "@/ui/browse/AssetLocation"

// The plugins of both formats in one list, whoever offers them (plans/plugin-versions.md, section 6)
export namespace PluginListing {
    export type Format = "odPlug" | "WebCLAP"

    // what a click installs, or what this device has
    export type Source =
        | { readonly type: "shared-odplug", readonly entry: OdplugIndexEntry }
        | { readonly type: "shared-wclap", readonly entry: WclapIndexEntry }
        | { readonly type: "stored-odplug", readonly id: string }
        | { readonly type: "stored-wclap", readonly id: string }

    export type State = "available" | "installed" | "outdated"

    export type Entry = {
        readonly name: string, readonly bundle: string, readonly kind: Option<PluginManifest["kind"]>, readonly format: Format
        readonly vendor: string, readonly link: string, readonly license: string, readonly version: string, readonly size: number
        readonly description: string, readonly icon: Option<string>, readonly state: State, readonly source: Source
    }

    export const KindLabels: Readonly<Record<PluginManifest["kind"], string>> = {"instrument": "Instrument", "audio-effect": "Audio Effect", "midi-effect": "MIDI Effect"}

    const KindOfWclap: Readonly<Record<WclapDescriber.Kind, PluginManifest["kind"]>> = {
        "instrument": "instrument", "audio-effect": "audio-effect", "note-effect": "midi-effect"
    }

    const kindOf = (kind: string): Option<PluginManifest["kind"]> =>
        kind === "instrument" || kind === "audio-effect" || kind === "midi-effect" ? Option.wrap(kind) : Option.None

    const byName = (a: Entry, b: Entry): number => StringComparator(a.name.toLowerCase(), b.name.toLowerCase())

    export const search = (entries: ReadonlyArray<Entry>, query: string): ReadonlyArray<Entry> => entries
        .filter(({name, bundle, vendor, format}) => `${name} ${bundle} ${vendor} ${format}`.toLowerCase().includes(query.toLowerCase()))

    const ofWclap = (plugins: ReadonlyArray<WclapPluginInfo>, id: string, rest: Pick<Entry, "link" | "license" | "size" | "state" | "source" | "description">)
        : ReadonlyArray<Entry> => {
        if (plugins.length === 0) {
            const name = `Unknown bundle ${id.substring(0, 8)}`
            return [{...rest, name, bundle: name, kind: Option.None, format: "WebCLAP", vendor: "", version: "", icon: Option.None}]
        }
        const bundle = plugins.map(({name}) => name).join(", ")
        const names = WclapNames.distinct(plugins.map(({name}) => name))
        return plugins.map((info, index) => ({
            ...rest, name: names[index], bundle, kind: Option.wrap(KindOfWclap[WclapDescriber.kindOf(info)]), format: "WebCLAP",
            vendor: info.vendor, version: "", icon: Option.None,
            description: plugins.length > 1 && info.description.length > 0 ? info.description : rest.description
        }))
    }

    const ofIndex = (index: WclapIndex, stored: ReadonlyArray<string>, removed: WclapStorage.Tombstones): ReadonlyArray<Entry> => WclapIndex.flatten(WclapIndex.listed(index))
        .flatMap(entry => ofWclap(entry.plugins, entry.uuid, {
            link: entry.credits, license: entry.license, size: entry.size, description: entry.description, source: {type: "shared-wclap", entry},
            state: stored.includes(entry.uuid) ? "installed" : !WclapLineage.isRemoved(entry, stored, removed) && entry.supersedes.some(id => stored.includes(id)) ? "outdated" : "available"
        }))

    const ofOdplug = (entry: OdplugIndexEntry, updates: ReadonlyMap<string, OdplugUpdates.Outdated>): Entry => {
        const installed = Option.wrap(PluginCatalogue.added.find(({id}) => id === entry.id))
        const update = Option.wrap(updates.get(entry.id))
        return {
            name: entry.name, bundle: entry.id, kind: kindOf(entry.kind), format: "odPlug", vendor: entry.vendor, link: entry.url,
            license: entry.license, size: entry.size, description: entry.description, icon: installed.map(({icon}) => icon),
            version: update.mapOr(OdplugUpdates.labelOf, installed.mapOr(({version}) => version ?? "", entry.version)),
            state: update.nonEmpty() ? "outdated" : installed.nonEmpty() ? "installed" : "available", source: {type: "shared-odplug", entry}
        }
    }

    const openDAW = async (): Promise<ReadonlyArray<Entry>> => {
        const [{cloud}, stored, removed] = await Promise.all([WclapCatalog.get().trees(), WclapStorage.list(), WclapStorage.tombstones()])
        return ofIndex(cloud, stored, removed)
    }

    const community = async (): Promise<ReadonlyArray<Entry>> => {
        const [{plugins}, {community}, stored, removed, outdated] = await Promise.all([
            CommunityAPI.get().odplugs(), WclapCatalog.get().trees(), WclapStorage.list(), WclapStorage.tombstones(), OdplugUpdates.find()])
        const updates = new Map(outdated.map(update => [update.entry.id, update]))
        return [...plugins.map(entry => ofOdplug(entry, updates)), ...ofIndex(community, stored, removed)]
    }

    const local = async (): Promise<ReadonlyArray<Entry>> => {
        const [kept, stored, removed, wclaps, odplugs] = await Promise.all([PluginStorage.storedAt(), WclapStorage.list(), WclapStorage.tombstones(),
            WclapCatalog.get().all().catch(() => []), CommunityAPI.get().odplugs().then(({plugins}) => plugins, () => [])])
        const shared = new Map(odplugs.map(entry => [entry.id, entry]))
        const published = new Map(wclaps.map(entry => [entry.uuid, entry]))
        // an older build projects still use is on the Storage page, like the older versions of an odPlug
        const replaced = new Set(wclaps.flatMap(entry => WclapLineage.keptForProjects(entry, stored, removed)))
        const plugins = await Promise.all(Array.from(kept.keys(), async (id): Promise<Entry> => {
            const manifest = Option.wrap(PluginCatalogue.added.find(manifest => manifest.id === id))
            const entry = shared.get(id)
            return {
                name: manifest.mapOr(({name}) => name, id), bundle: id, kind: manifest.map(({kind}) => kind), format: "odPlug",
                vendor: entry?.vendor ?? "", link: entry?.url ?? "", license: entry?.license ?? "",
                version: manifest.mapOr(({version}) => version ?? "", ""),
                size: await PluginStorage.read(id).then(({byteLength}) => byteLength, () => 0),
                description: manifest.mapOr(({description}) => description, ""), icon: manifest.map(({icon}) => icon),
                state: "installed", source: {type: "stored-odplug", id}
            }
        }))
        const bundles = await Promise.all(stored.filter(id => !replaced.has(id)).map(async id => {
            const [size, infos] = await Promise.all([
                WclapStorage.loadId(id).then(({byteLength}) => byteLength, () => 0),
                WclapDescriber.describe(WclapStorage.urlOf(id)).catch(() => [])])
            const entry = published.get(id)
            return ofWclap(infos, id, {
                link: entry?.credits ?? "", license: entry?.license ?? "", size, description: isDefined(entry) ? entry.description : "",
                state: "installed", source: {type: "stored-wclap", id}
            })
        }))
        return [...plugins, ...bundles.flat()]
    }

    export const load = async (location: AssetLocation): Promise<ReadonlyArray<Entry>> => {
        const entries = location === AssetLocation.OpenDAW ? openDAW() : location === AssetLocation.Community ? community() : local()
        return (await entries).toSorted(byName)
    }
}
