import {asInstanceOf, int, isDefined, Option, panic, tryCatch, UUID} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {Box, BoxGraph, PlaceholderBox, SchemaBox} from "@opendaw/lib-box"
import {BoxIO} from "@opendaw/studio-boxes"
import {PluginBoxNames, PluginCatalogue, PluginManifest, PluginManifests, PluginMigrations, PluginReplacement} from "@opendaw/studio-adapters"
import {Project} from "../project/Project"
import {PluginLoader} from "./PluginLoader"

// Devices move to another installed version of their plugin (plans/plugin-versions.md, section 3): tried on a copy of the whole
// project first, then done in one edit, or not at all
export namespace PluginUpdates {
    const versionOf = (box: Box): Option<PluginManifest> => box instanceof SchemaBox && isDefined(box.tags.deviceType)
        ? PluginCatalogue.byBoxType(box.name).flatMap(manifest => isDefined(manifest.build) ? Option.wrap(manifest) : Option.None) : Option.None

    // whether a version is ahead of another one by its number, 1.0.0 is ahead of 1.0.0-beta
    export const isAhead = ({version: a = ""}: Pick<PluginManifest, "version">, {version: b = ""}: Pick<PluginManifest, "version">): boolean =>
        b.startsWith(`${a}-`) || (!a.startsWith(`${b}-`) && a.localeCompare(b, "en", {numeric: true}) > 0)

    // the installed version of the device's plugin that new devices use, when the device has another one that is not ahead of it
    export const newerOf = (box: Box): Option<PluginManifest> => versionOf(box).flatMap(current =>
        Option.wrap(PluginCatalogue.added.find(manifest => manifest.id === current.id && isDefined(manifest.build)
            && manifest.build !== current.build && !isAhead(current, manifest))))

    // the installed version a device can switch to when its own is missing, whether that one was older or newer is not known
    export const standInOf = (box: Box): Option<PluginManifest> => box instanceof PlaceholderBox && isDefined(box.tags.deviceType)
        && PluginBoxNames.buildOf(box.name).nonEmpty() && PluginCatalogue.byBoxType(box.name).isEmpty()
        ? Option.wrap(PluginCatalogue.added.find(({id, build, boxType}) => id === PluginBoxNames.pluginIdOf(box.name) && isDefined(build)
            && PluginBoxNames.plainOf(boxType) === PluginBoxNames.plainOf(box.name))) : Option.None

    // every device of the same missing version, they switch together
    export const missingWith = (box: Box): ReadonlyArray<Box> =>
        box.graph.boxes().filter(other => other.name === box.name && other instanceof PlaceholderBox)

    // every device of the plugin that has another version than `target`
    export const devicesOf = (graph: BoxGraph, target: PluginManifest): ReadonlyArray<Box> => graph.boxes()
        .filter(box => versionOf(box).mapOr(({id, build}) => id === target.id && build !== target.build, false))

    // the module compiles and its migration and presets load, else the update fails before anything changes
    const load = async (target: PluginManifest): Promise<void> => {
        const {manifest: {name, module}, url} = await PluginLoader.load(PluginManifests.keyOf(target))
        const response = await fetch(url(module))
        const compiled = await Promises.tryCatch(response.arrayBuffer().then(bytes => WebAssembly.compile(bytes)))
        if (compiled.status === "rejected") {return panic(`${name} does not load: ${compiled.error instanceof Error ? compiled.error.message : String(compiled.error)}`)}
    }

    const rehearse = async (bytes: ArrayBufferLike, uuids: ReadonlyArray<UUID.Bytes>, target: PluginManifest): Promise<void> => {
        const graph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        graph.fromArrayBuffer(bytes, false)
        graph.beginTransaction()
        const boxes = PluginReplacement.replace(graph, uuids.map(uuid => graph.findBox(uuid).unwrap("device")), target).map(({target}) => target)
        graph.endTransaction()
        await PluginMigrations.prepare(graph)
        graph.beginTransaction()
        PluginMigrations.migrateOnly(graph, boxes)
        graph.endTransaction()
    }

    // inside a transaction, after `rehearse` answered for the same state
    const replace = (graph: BoxGraph<BoxIO.TypeMap>, uuids: ReadonlyArray<UUID.Bytes>, target: PluginManifest)
        : ReadonlyArray<PluginReplacement.Replaced> => {
        const replaced = PluginReplacement.replace(graph, uuids.map(uuid => graph.findBox(uuid).unwrap("device")), target)
        PluginMigrations.migrateOnly(graph, replaced.map(({target}) => target))
        return replaced
    }

    // one undo step, rejects with the reason and leaves the project as it was. An edit in between starts it over
    export const run = (project: Project, devices: ReadonlyArray<Box>, target: PluginManifest)
        : Promise<ReadonlyArray<PluginReplacement.Replaced>> => attempt(project, devices, target, 5)

    const attempt = async (project: Project, devices: ReadonlyArray<Box>, target: PluginManifest, rounds: int)
        : Promise<ReadonlyArray<PluginReplacement.Replaced>> => {
        if (rounds === 0) {return panic(`The project keeps changing. Stop the recording or wait until nobody edits it, then update ${target.name} again.`)}
        const {boxGraph, editing, selection} = project
        await load(target)
        const uuids = devices.filter(box => box.isAttached()).map(({address: {uuid}}) => uuid)
        const state = {changed: false}
        const watching = boxGraph.subscribeToAllUpdates({onUpdate: () => {state.changed = true}})
        const rehearsed = await Promises.tryCatch(rehearse(boxGraph.toArrayBuffer(), uuids, target))
        watching.terminate()
        if (state.changed) {return attempt(project, devices, target, rounds - 1)}
        if (rehearsed.status === "rejected") {throw rehearsed.error}
        const replacing = tryCatch(() => editing.modify(() => {
            const selected = selection.selected().filter(({box}) => devices.includes(box))
            selection.deselect(...selected)
            const replaced = replace(boxGraph, uuids, target)
            selection.select(...replaced.filter(({source}) => selected.some(({box}) => box === source)).map(({target}) => target))
            return replaced
        }))
        if (replacing.status === "failure") {throw replacing.error}
        return replacing.value.unwrap("replaced")
    }

    // a device in a graph of its own (a preset) read as the version `boxType` names, one that is ahead of it stays what it is
    export const convert = async (source: SchemaBox, boxType: string): Promise<SchemaBox> => {
        if (source.name === boxType) {return source}
        const [current, target] = [source.name, boxType].map(name => PluginCatalogue.byBoxType(name).unwrap(`${name} is not installed`))
        if (!isDefined(target.build)) {return panic(`${target.name} has no versions`)}
        if (isAhead(current, target)) {return panic(`${current.name} ${current.version} is ahead of ${target.version}`)}
        const graph = new BoxGraph<BoxIO.TypeMap>(Option.wrap(BoxIO.create))
        graph.fromArrayBuffer(source.graph.toArrayBuffer(), false)
        await runOffline(graph, [graph.findBox(source.address.uuid).unwrap("source")], target)
        return asInstanceOf(graph.findBox(PluginReplacement.idOf(source.address.uuid, target.build)).unwrap("converted"), SchemaBox)
    }

    // a graph nobody has open yet: outside every history
    export const runOffline = async (graph: BoxGraph<BoxIO.TypeMap>, devices: ReadonlyArray<Box>, target: PluginManifest): Promise<void> => {
        await load(target)
        const uuids = devices.map(({address: {uuid}}) => uuid)
        await rehearse(graph.toArrayBuffer(), uuids, target)
        graph.beginTransaction()
        const attempt = tryCatch(() => replace(graph, uuids, target))
        if (attempt.status === "failure") {
            graph.abortTransaction()
            throw attempt.error
        }
        graph.endTransaction()
    }
}
