import {DefaultObservableValue, Errors, Func, isDefined, Option, Optional, Progress, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {Box, PlaceholderBox, SchemaBox} from "@opendaw/lib-box"
import {PluginBoxNames, PluginCatalogue, PluginManifest} from "@opendaw/studio-adapters"
import {
    MenuItem, PluginPackages, PluginStorage, PluginUpdates, Project, ProjectCopies, ProjectProfile, WclapBoxes, WclapBuilds, WclapBundles, WclapStorage
} from "@opendaw/studio-core"
import {createWclapRehearser} from "@opendaw/studio-core-wasm"
import {CommunityAPI} from "@/opendaw-api/CommunityAPI"
import {OdplugIndexEntry} from "@/opendaw-api/OdplugIndex"
import {WclapCatalog} from "@/opendaw-api/WclapCatalog"
import {WclapIndexEntry} from "@/opendaw-api/WclapIndex"
import {UpdateComparison} from "@/service/UpdateComparison"
import {UpdateNotes} from "@/service/UpdateNotes"
import {WclapUpdates} from "@/service/WclapUpdates"
import {PresetOrigins} from "@/ui/browse/PresetOrigins"
import {Dialogs} from "@/ui/components/dialogs"
import {StudioService} from "@/service/StudioService"

// A device keeps the version of its plugin until the user moves it to a newer one, alone or with every other device of the plugin
// in the project. The project as it was before is kept, Go Back opens it (plans/plugin-versions.md, section 3)
export namespace DeviceUpdates {
    // both files of an update, for its measurement
    type Files = {
        readonly format: UpdateComparison.Format
        readonly older: Func<string, Promise<ArrayBuffer>>
        readonly newer: Func<Progress.Handler, Promise<ArrayBuffer>>
    }

    // target: the version it brings, files: for its measurement, devices: every device in the project it is for, buildOf: the version one of them is on, fetch: gets the version onto this device, apply: one undo step
    export type Offer = {
        readonly name: string, readonly version: string, readonly target: string, readonly changes: string, readonly notes: UpdateNotes
        // none when the version of the devices is missing, there is nothing to compare
        readonly files: Option<Files>
        readonly devices: (project: Project) => ReadonlyArray<Box>
        readonly buildOf: Func<Box, string>
        readonly fetch: (progress: Progress.Handler) => Promise<void>
        readonly apply: (project: Project, devices: ReadonlyArray<Box>) => Promise<void>
    }

    const known: { odplugs: ReadonlyArray<OdplugIndexEntry>, wclaps: ReadonlyArray<WclapIndexEntry>, copies: ReadonlyArray<ProjectCopies.Copy> } =
        {odplugs: [], wclaps: [], copies: []}

    // what the menus show, read while a project opens; an unreachable server offers nothing
    export const install = (service: StudioService): void => {
        service.projectProfileService.subscribeOpened(profile => {askMissing(service, profile).catch(console.warn)})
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
        const offerOf = (target: string, version: string, entry: Optional<OdplugIndexEntry>,
                         newer: Files["newer"], fetch: Offer["fetch"]): Offer => {
            const manifestOf = (): Optional<PluginManifest> => PluginPackages.byId(`${id}:${target}`).unwrapOrUndefined()?.manifest
            return {
                name, version, target, changes: entry?.changes ?? "", notes: entry ?? UpdateNotes.None, fetch,
                files: Option.wrap({format: "odplug", older: build => PluginStorage.readVersion({id, build: UUID.asString(build)}), newer}),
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
            return Option.wrap(offerOf(shared.uuid, shared.version, shared, progress => CommunityAPI.get().loadOdplug(shared, progress), async progress => {
                await PluginStorage.install(await CommunityAPI.get().loadOdplug(shared, progress))
            }))
        }
        if (!isDefined(installed?.build)) {return Option.None}
        const {build: target} = installed
        return Option.wrap(offerOf(target, installed.version ?? "", shared?.uuid === target ? shared : undefined,
            () => PluginStorage.readVersion({id, build: target}), () => Promise.resolve()))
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
            name: plugins.find(plugin => plugin.clapId === clapId)?.name ?? name, version: "", target: uuid, changes, notes: successor,
            files: Option.wrap({
                format: "wclap", older: build => WclapStorage.load(WclapStorage.urlOf(build)),
                newer: async progress => await WclapStorage.exists(uuid) ? WclapStorage.loadId(uuid) : WclapCatalog.get().load(uuid, progress)
            }),
            buildOf: box => WclapBoxes.is(box) ? WclapStorage.idOf(box.url.getValue()) : "",
            devices: project => project.boxGraph.boxes().filter(WclapBoxes.is).filter(box => WclapStorage.isLocal(box.url.getValue())
                && box.clapId.getValue() === clapId && supersedes.includes(WclapStorage.idOf(box.url.getValue()))),
            fetch: async progress => {await WclapUpdates.fetch(successor, progress)},
            apply: (project, devices) => WclapBuilds.run(project, devices.filter(WclapBoxes.is), target,
                ({url, clapId, state}) => rehearse(url, clapId, state))
        })
    }

    // the installed version in place of a missing one, for every device that misses it
    const switchOffer = (box: PlaceholderBox): Option<Offer> => PluginUpdates.standInOf(box).map((manifest): Offer => ({
        name: manifest.name, version: manifest.version ?? "", target: manifest.build ?? "", changes: "", notes: UpdateNotes.None, files: Option.None,
        devices: () => PluginUpdates.missingWith(box),
        buildOf: ({name}) => PluginBoxNames.buildOf(name).mapOr(build => build, ""),
        fetch: () => Promise.resolve(),
        apply: async (project, devices) => {
            const replaced = await PluginUpdates.run(project, devices, manifest)
            replaced.forEach(({source, target}) => PresetOrigins.move(source, target))
        }
    }))

    // the newer version of the device's plugin, on this device or shared, or the installed one when its own is missing
    export const offerOf = (box: Box): Option<Offer> => WclapBoxes.is(box) ? wclapOffer(box)
        : box instanceof SchemaBox ? odplugOffer(box) : box instanceof PlaceholderBox ? switchOffer(box) : Option.None

    const labelOf = ({name, version}: Offer): string => version.length > 0 ? `${name} ${version}` : name

    const headlineOf = (offer: Offer): string => offer.files.isEmpty() ? `Switch to ${labelOf(offer)}`
        : offer.version.length > 0 ? `Update to ${labelOf(offer)}` : `Update ${offer.name}`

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

    // measured on this device while the studio is open, by both versions
    const measurements: Map<string, UpdateNotes.Measured> = new Map()

    // no update without a measurement: what the Community did not measure is measured here
    const measure = async (service: StudioService, {name, target, notes, buildOf}: Offer, files: Files, devices: ReadonlyArray<Box>): Promise<UpdateNotes> => {
        const keyOf = (build: string): string => `${build}:${target}`
        const builds = Array.from(new Set(devices.map(buildOf))).filter(build => !UpdateNotes.isMeasured(notes, build))
        const open = builds.filter(build => !measurements.has(keyOf(build)))
        if (open.length > 0) {
            const progress = new DefaultObservableValue(0.0)
            const abort = new AbortController()
            const dialog = RuntimeNotifier.progress({
                headline: "Measuring Update", message: `Comparing the sound of both versions of ${name}…`, progress,
                cancel: () => abort.abort(Errors.AbortError)
            })
            const measured = await Promises.tryCatch((async () => {
                const newer = await files.newer(value => progress.setValue(value * 0.2))
                for (const [index, build] of open.entries()) {
                    const older = await files.older(build)
                    const count = {planned: 0, done: 0}
                    const result = await UpdateComparison.compare(service, files.format, older, newer, {
                        onPlan: cases => {count.planned += cases},
                        onReport: () => {
                            abort.signal.throwIfAborted()
                            progress.setValue(0.2 + 0.8 * (index + ++count.done / count.planned) / open.length)
                        }
                    })
                    abort.signal.throwIfAborted()
                    measurements.set(keyOf(build), {uuid: build, status: result.status, reason: result.status === "same" ? "" : result.reason})
                }
            })())
            dialog.terminate()
            if (measured.status === "rejected") {throw measured.error}
        }
        const added = builds.flatMap(build => Option.wrap(measurements.get(keyOf(build))).mapOr(measured => [measured], []))
        return {...notes, measured: [...notes.measured, ...added]}
    }

    const askSwitch = async (service: StudioService, offer: Offer): Promise<void> => {
        const devices = offer.devices(service.project)
        const approved = await Dialogs.approve({
            headline: headlineOf(offer),
            message: [
                `This project was made with another version of ${offer.name} that is not on this device. ${devices.length === 1
                    ? "The device does" : `The ${devices.length} devices do`} not work without it.`,
                `You can switch to ${labelOf(offer)}, which is installed. It may sound different: openDAW cannot compare the two, because the other version is missing.`,
                "openDAW saves a copy of this project first. Go Back in the device menu opens that copy."
            ].join("\n\n"),
            approveText: "Switch", cancelText: "Cancel", maxWidth: "32em"
        })
        if (approved) {await update(service, offer, devices)}
    }

    // a project that just opened, each missing version once
    const askMissing = async (service: StudioService, {project}: ProjectProfile): Promise<void> => {
        const names = new Set(project.boxGraph.boxes().filter(box => PluginUpdates.standInOf(box).nonEmpty()).map(({name}) => name))
        for (const name of names) {
            const box = project.boxGraph.boxes().find(box => box.name === name)
            if (!isDefined(box) || !service.optProject.contains(project)) {continue}
            const offer = offerOf(box)
            if (offer.nonEmpty()) {await askSwitch(service, offer.unwrap("offer"))}
        }
    }

    const ask = async (service: StudioService, offer: Offer, devices: ReadonlyArray<Box>): Promise<void> => {
        const {buildOf, changes, files} = offer
        if (files.isEmpty()) {return askSwitch(service, offer)}
        const measured = await Promises.tryCatch(measure(service, offer, files.unwrap("files"), devices))
        if (measured.status === "rejected") {
            if (Errors.isAbort(measured.error)) {return}
            console.warn(measured.error)
            return Dialogs.info({
                headline: "Update Not Possible",
                message: `The sound of ${labelOf(offer)} could not be compared with the version in this project (${Errors.toString(measured.error)}).\n\n`
                    + "The project keeps its version."
            })
        }
        const notes = measured.value
        const possible = devices.filter(box => !UpdateNotes.isBroken(notes, buildOf(box)))
        const kept = devices.length - possible.length
        if (possible.length === 0) {
            return Dialogs.info({
                headline: "Update Not Possible",
                message: `${labelOf(offer)} does not work with projects made with the older version. openDAW tested it.\n\n`
                    + "The project keeps its version. New devices use the new one."
            })
        }
        const builds = Array.from(new Set(possible.map(buildOf)))
        const approved = await Dialogs.approve({
            headline: headlineOf(offer),
            message: [
                `There is a newer version of ${offer.name}. This project still uses the older one.`,
                ...(changes.length > 0 ? [`What changed:\n${changes}`] : []),
                ...UpdateNotes.describe(notes, builds),
                ...(kept > 0 ? [`${kept === 1 ? "1 device keeps its" : `${kept} devices keep their`} version, the new one does not open it.`] : []),
                "openDAW saves a copy of this project first. If you do not like the new version, choose Go Back in the device menu to open that copy."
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
            MenuItem.default({label: `Update in the Whole Project (${all.length})…`, hidden: all.length < 2 || offer.mapOr(({files}) => files.isEmpty(), false)}).setTriggerProcedure(run(all)),
            MenuItem.default({label: "Go Back", hidden: copies.length === 0, separatorBefore: offer.isEmpty()})
                .setRuntimeChildrenProcedure(items => items.addMenuItem(...copies.map(copy => MenuItem
                    .default({label: `Before ${copy.label}, ${new Date(copy.created).toLocaleString(undefined, {dateStyle: "medium", timeStyle: "short"})}`})
                    .setTriggerProcedure(() => service.projectProfileService.openCopy(copy).catch(console.warn)))))
        )
    }
}
