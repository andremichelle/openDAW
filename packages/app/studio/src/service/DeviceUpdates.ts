import {DefaultObservableValue, Errors, Func, isDefined, Option, Optional, Progress, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {Box, SchemaBox} from "@opendaw/lib-box"
import {PluginCatalogue, PluginManifest} from "@opendaw/studio-adapters"
import {
    MenuItem, PluginPackages, PluginStorage, PluginUpdates, Project, ProjectCopies, WclapBoxes, WclapBuilds, WclapBundles, WclapStorage
} from "@opendaw/studio-core"
import {createWclapRehearser} from "@opendaw/studio-core-wasm"
import {CommunityAPI} from "@/opendaw-api/CommunityAPI"
import {OdplugIndexEntry} from "@/opendaw-api/OdplugIndex"
import {WclapCatalog} from "@/opendaw-api/WclapCatalog"
import {WclapIndexEntry} from "@/opendaw-api/WclapIndex"
import {UpdateNotes} from "@/service/UpdateNotes"
import {WclapUpdates} from "@/service/WclapUpdates"
import {PresetOrigins} from "@/ui/browse/PresetOrigins"
import {Dialogs} from "@/ui/components/dialogs"
import {StudioService} from "@/service/StudioService"

// A device keeps the version of its plugin until the user moves it to a newer one, alone or with every other device of the plugin
// in the project. The project as it was before is kept, Go Back opens it (plans/plugin-versions.md, section 3)
export namespace DeviceUpdates {
    // devices: every device in the project it is for, buildOf: the version one of them is on, fetch: gets the version onto this device, apply: one undo step
    export type Offer = {
        readonly name: string, readonly version: string, readonly changes: string, readonly notes: UpdateNotes
        readonly devices: (project: Project) => ReadonlyArray<Box>
        readonly buildOf: Func<Box, string>
        readonly fetch: (progress: Progress.Handler) => Promise<void>
        readonly apply: (project: Project, devices: ReadonlyArray<Box>) => Promise<void>
    }

    const known: { odplugs: ReadonlyArray<OdplugIndexEntry>, wclaps: ReadonlyArray<WclapIndexEntry>, copies: ReadonlyArray<ProjectCopies.Copy> } =
        {odplugs: [], wclaps: [], copies: []}

    // what the menus show, read while a project opens; an unreachable server offers nothing
    export const install = (service: StudioService): void => {
        service.projectProfileService.catchupAndSubscribe(profile => {
            known.copies = []
            profile.ifSome(({uuid}) => {
                refreshCopies(uuid).catch(console.warn)
                CommunityAPI.get().odplugs().then(({plugins}) => {known.odplugs = plugins}, () => {})
                WclapCatalog.get().all().then(entries => {known.wclaps = entries}, () => {})
            })
        })
    }

    const refreshCopies = async (project: UUID.Bytes): Promise<void> => {known.copies = await ProjectCopies.list(project)}

    const rehearse = createWclapRehearser(WclapBundles.fetch)

    const odplugOffer = (box: SchemaBox): Option<Offer> => {
        const current = PluginCatalogue.byBoxType(box.name).unwrapOrUndefined()
        if (!isDefined(current?.build)) {return Option.None}
        const {id, name, build, version = ""} = current
        const shared = known.odplugs.find(entry => entry.id === id)
        const other = PluginUpdates.newerOf(box).unwrapOrUndefined()
        // an installed version that the device's own replaced is no update
        const installed = isDefined(other?.build) && shared?.uuid === build && shared.supersedes.includes(other.build) ? undefined : other
        const newest = installed?.version ?? version
        const offerOf = (target: string, version: string, entry: Optional<OdplugIndexEntry>, fetch: Offer["fetch"]): Offer => {
            const manifestOf = (): Optional<PluginManifest> => PluginPackages.byId(`${id}:${target}`).unwrapOrUndefined()?.manifest
            return {
                name, version, changes: entry?.changes ?? "", notes: entry ?? UpdateNotes.None, fetch,
                buildOf: box => PluginCatalogue.byBoxType(box.name).unwrapOrUndefined()?.build ?? "",
                devices: project => project.boxGraph.boxes().filter(box => PluginCatalogue.byBoxType(box.name)
                    .mapOr(manifest => manifest.boxType === box.name && manifest.id === id && manifest.build !== target
                        && !PluginUpdates.isAhead(manifest, {version}), false)),
                apply: async (project, devices) => {
                    const manifest = manifestOf()
                    if (!isDefined(manifest)) {return Errors.warn(`${name} ${version} is not installed.`)}
                    const replaced = await PluginUpdates.run(project, devices, manifest)
                    replaced.forEach(({source, target}) => PresetOrigins.move(source, target))
                }
            }
        }
        if (isDefined(shared) && shared.uuid !== build && shared.supersedes.includes(installed?.build ?? build) && !PluginUpdates.isAhead({version: newest}, shared)) {
            return Option.wrap(offerOf(shared.uuid, shared.version, shared, async progress => {
                await PluginStorage.install(await CommunityAPI.get().loadOdplug(shared, progress))
            }))
        }
        if (!isDefined(installed?.build)) {return Option.None}
        return Option.wrap(offerOf(installed.build, installed.version ?? "",
            shared?.uuid === installed.build ? shared : undefined, () => Promise.resolve()))
    }

    const wclapOffer = (box: WclapBoxes.Any): Option<Offer> => {
        const url = box.url.getValue()
        const clapId = box.clapId.getValue()
        if (!WclapStorage.isLocal(url)) {return Option.None}
        const successor = known.wclaps.find(({supersedes, plugins}) =>
            supersedes.includes(WclapStorage.idOf(url)) && plugins.some(plugin => plugin.clapId === clapId))
        if (!isDefined(successor)) {return Option.None}
        const {uuid, name, changes, supersedes, plugins} = successor
        const target = WclapStorage.urlOf(uuid)
        return Option.wrap({
            name: plugins.find(plugin => plugin.clapId === clapId)?.name ?? name, version: "", changes, notes: successor,
            buildOf: box => WclapBoxes.is(box) ? WclapStorage.idOf(box.url.getValue()) : "",
            devices: project => project.boxGraph.boxes().filter(WclapBoxes.is).filter(box => WclapStorage.isLocal(box.url.getValue())
                && box.clapId.getValue() === clapId && supersedes.includes(WclapStorage.idOf(box.url.getValue()))),
            fetch: async progress => {await WclapUpdates.fetch(successor, progress)},
            apply: (project, devices) => WclapBuilds.run(project, devices.filter(WclapBoxes.is), target,
                ({url, clapId, state}) => rehearse(url, clapId, state))
        })
    }

    // the newer version of the device's plugin, on this device or shared
    export const offerOf = (box: Box): Option<Offer> => WclapBoxes.is(box) ? wclapOffer(box)
        : box instanceof SchemaBox ? odplugOffer(box) : Option.None

    const labelOf = ({name, version}: Offer): string => version.length > 0 ? `${name} ${version}` : name

    const headlineOf = (offer: Offer): string => offer.version.length > 0 ? `Update to ${labelOf(offer)}` : `Update ${offer.name}`

    const keepCopy = async (service: StudioService, offer: Offer): Promise<ProjectCopies.Copy> => {
        const profile = service.projectProfileService.getValue().unwrap("profile")
        const {uuid, meta: {name}, project} = profile
        const copy = await ProjectCopies.write({name, project: UUID.toString(uuid), label: labelOf(offer), created: Date.now()}, project.toArrayBuffer())
        await refreshCopies(uuid)
        return copy
    }

    const update = async (service: StudioService, offer: Offer, devices: ReadonlyArray<Box>): Promise<void> => {
        const {project} = service
        const progress = new DefaultObservableValue(0.0)
        const dialog = RuntimeNotifier.progress({headline: "Updating Plugin", message: labelOf(offer), progress})
        const updated = await Promises.tryCatch(offer.fetch(value => progress.setValue(value)).then(async () => {
            const copy = await keepCopy(service, offer)
            await offer.apply(project, devices).catch(async reason => {
                await ProjectCopies.remove(copy.id)
                known.copies = known.copies.filter(({id}) => id !== copy.id)
                throw reason
            })
        }))
        dialog.terminate()
        if (updated.status === "rejected") {
            console.warn(updated.error)
            const reason = updated.error instanceof Error ? updated.error.message : String(updated.error)
            return Dialogs.info({headline: "Plugin Not Updated", message: `${reason}\n\nThe project is as it was.`})
        }
        RuntimeNotifier.notify({
            message: `${labelOf(offer)}: ${devices.length === 1 ? "the device is" : `${devices.length} devices are`} updated. Undo or Go Back in the device menu if it sounds different.`,
            icon: "Checkbox"
        })
    }

    const ask = async (service: StudioService, offer: Offer, devices: ReadonlyArray<Box>): Promise<void> => {
        const {buildOf, changes, notes} = offer
        const possible = devices.filter(box => !UpdateNotes.isBroken(notes, buildOf(box)))
        const kept = devices.length - possible.length
        if (possible.length === 0) {
            return Dialogs.info({
                headline: "Update Not Possible",
                message: `${labelOf(offer)} does not open projects made with the version in this project, the openDAW Community measured.\n\n`
                    + "The project keeps its version. New devices use the new one."
            })
        }
        const builds = Array.from(new Set(possible.map(buildOf)))
        const approved = await Dialogs.approve({
            headline: headlineOf(offer),
            message: [
                ...(changes.length > 0 ? [`What changed:\n${changes}`] : []),
                ...UpdateNotes.describe(notes, builds),
                ...(kept > 0 ? [`${kept === 1 ? "1 device keeps its" : `${kept} devices keep their`} version, the new one does not open it.`] : []),
                "The project is kept as it is now, Go Back in the device menu opens it."
            ].join("\n\n"),
            approveText: "Update", cancelText: "Cancel", maxWidth: "32em"
        })
        if (approved) {await update(service, offer, possible)}
    }

    // the Update button of a device
    export const start = async (service: StudioService, box: Box): Promise<void> => {
        known.wclaps = await WclapCatalog.get().all()
        await offerOf(box).mapOr(offer => ask(service, offer, [box]), Promise.resolve())
    }

    // the entries of a device's menu, hidden while there is nothing to update or to go back to
    export const populateMenu = (parent: MenuItem, service: StudioService, box: Box): void => {
        const offer = offerOf(box)
        const all = offer.mapOr(({devices}) => devices(service.project), [])
        const {copies} = known
        const run = (devices: ReadonlyArray<Box>) => () => offer.ifSome(offer => ask(service, offer, devices).catch(console.warn))
        parent.addMenuItem(
            MenuItem.default({label: offer.mapOr(offer => `${headlineOf(offer)}…`, ""), hidden: offer.isEmpty(), separatorBefore: true})
                .setTriggerProcedure(run([box])),
            MenuItem.default({label: `Update in the Whole Project (${all.length})…`, hidden: all.length < 2}).setTriggerProcedure(run(all)),
            MenuItem.default({label: "Go Back", hidden: copies.length === 0, separatorBefore: offer.isEmpty()})
                .setRuntimeChildrenProcedure(items => items.addMenuItem(...copies.map(copy => MenuItem
                    .default({label: `Before ${copy.label}, ${new Date(copy.created).toLocaleString(undefined, {dateStyle: "medium", timeStyle: "short"})}`})
                    .setTriggerProcedure(() => service.projectProfileService.openCopy(copy).catch(console.warn)))))
        )
    }
}
