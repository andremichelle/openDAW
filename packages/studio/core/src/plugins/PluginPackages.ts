import {Errors, Exec, Func, int, isDefined, isNotNull, isNull, MutableObservableOption, Nullable, Option, panic, UUID} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {SchemaRegistry, SchemaValidation} from "@opendaw/lib-box"
import {PluginBindings, PluginBoxNames, PluginCatalogue, PluginManifest, PluginManifests, PluginMigrations} from "@opendaw/studio-adapters"
import {PluginPackage} from "./PluginPackage"
import {ArchiveFile, TarArchives} from "./TarArchives"
import {PluginLoader} from "./PluginLoader"

// an installed plugin takes the place of the unpacked one with the same id
export namespace PluginPackages {
    export type Installation = { readonly type: "installed", readonly plugin: PluginPackage }

    const base: MutableObservableOption<string> = new MutableObservableOption()
    // every version by PluginManifests.keyOf, the newest of each plugin by its id
    const installed: Map<string, PluginPackage> = new Map()
    const newest: Map<string, PluginPackage> = new Map()
    const released: Map<string, Exec> = new Map()

    // the stock plugins served under `url`: installs its catalogue.json, the files are `${url}/<id>/<file>`
    export const serve = async (url: string): Promise<void> => {
        const folder = url.replace(/\/$/, "")
        if (base.nonEmpty()) {
            if (base.unwrap() === folder) {return}
            return panic(`The stock plugins are served from ${base.unwrap()} already`)
        }
        const response = await Promises.tryCatch(fetch(`${folder}/catalogue.json`, {cache: "no-cache"}))
        if (response.status === "rejected") {return Errors.warn(`The plugin catalogue at ${folder} is unreachable`)}
        if (!response.value.ok) {return Errors.warn(`No plugin catalogue at ${folder} (${response.value.status})`)}
        PluginCatalogue.install(await response.value.json())
        base.wrap(folder)
    }

    const unpacked = (manifest: PluginManifest): Option<PluginPackage> => base.map(url => ({
        manifest, source: "unpacked", url: (file: string): string => `${url}/${manifest.id}/${file}`
    }))

    const withSchema = (): ReadonlyArray<PluginManifest> => PluginCatalogue.stock.filter(({schema}) => isDefined(schema))

    // an installed plugin first, then a served one
    const find = (predicate: Func<PluginManifest, boolean>): Option<PluginPackage> => {
        const plugin = Array.from(installed.values()).find(({manifest}) => predicate(manifest))
            ?? Array.from(newest.values()).find(({manifest}) => predicate(plainOf(manifest)))
        return isDefined(plugin) ? Option.wrap(plugin) : Option.wrap(withSchema().find(predicate)).flatMap(unpacked)
    }

    const plainOf = (manifest: PluginManifest): PluginManifest => ({
        ...manifest, boxType: PluginBoxNames.plainOf(manifest.boxType),
        boxes: (manifest.boxes ?? []).map(box => ({...box, class: {...box.class, name: PluginBoxNames.plainOf(box.class.name)}}))
    })

    export const isStock = (id: string): boolean => PluginCatalogue.stock.some(manifest => manifest.id === id)

    const added = (): ReadonlyArray<PluginPackage> => Array.from(newest.values()).filter(({manifest: {id}}) => !isStock(id))

    // the newest version of a plugin by its id, one version by PluginManifests.keyOf
    export const byId = (id: string): Option<PluginPackage> => Option.wrap(installed.get(id) ?? newest.get(id))
        .match({none: () => Option.wrap(withSchema().find(manifest => manifest.id === id)).flatMap(unpacked), some: Option.wrap})

    // the newest version of a plugin, else any one a project runs
    export const anyById = (id: string): Option<PluginPackage> => byId(id).match({
        none: () => PluginCatalogue.byId(id).flatMap(manifest => byId(PluginManifests.keyOf(manifest))),
        some: Option.wrap
    })

    // a name without a build finds the build it is bound to, else the newest version
    export const byBoxType = (boxType: string): Option<PluginPackage> => {
        const name = PluginBindings.versioned(boxType)
        const bound = find(manifest => manifest.boxType === name)
        return bound.nonEmpty() || name === boxType ? bound : find(manifest => manifest.boxType === boxType)
    }

    // the plugin a box name belongs to: its device box or one of its other box types
    export const byBoxName = (name: string): Option<PluginPackage> => {
        const owning = (searched: string): Option<PluginPackage> =>
            find(({boxType, boxes}) => boxType === searched || (boxes ?? []).some(box => box.class.name === searched))
        const versioned = PluginBindings.versioned(name)
        const bound = owning(versioned)
        return bound.nonEmpty() || versioned === name ? bound : owning(name)
    }

    // the plugin that takes what the studio hands over (a soundfont): a stock one (an installed copy first), then an added one
    export const accepting = (kind: "soundfont"): Option<PluginPackage> => {
        const takes = ({accepts}: PluginManifest): boolean => (accepts ?? []).includes(kind)
        const stock = withSchema().find(takes)
        if (isDefined(stock)) {return Option.wrap(installed.get(stock.id)).match({none: () => unpacked(stock), some: Option.wrap})}
        return Option.wrap(added().find(({manifest}) => takes(manifest)))
    }

    // where the engine fetches the DSP module of a box type, null when no known plugin realizes it
    export const moduleUrl = (boxType: string): Nullable<string> =>
        byBoxType(boxType).mapOr(({manifest, url}) => url(manifest.module), null)

    // worker `index` of a loaded plugin package, the plugin workers of a stock plugin with a schema come from its package
    export const workerUrl = (boxType: string, index: int): Nullable<string> =>
        byBoxType(boxType).mapOr(({manifest, url}) => {
            const file = manifest.workers?.[index]
            return isDefined(file) ? url(file) : null
        }, null)

    // with the names of a live room from before builds, which are registered beside the ones with a build
    const knownTypes = (): ReadonlyArray<string> => {
        const added = Array.from(installed.values()).map(({manifest}) => manifest.boxType)
        const unversioned = Array.from(new Set(added.map(PluginBoxNames.plainOf)))
            .filter(name => !added.includes(name) && SchemaRegistry.find(name).nonEmpty())
        return [...withSchema().map(({boxType}) => boxType), ...added, ...unversioned]
    }

    // every known plugin's workers by box type, for an engine in a worker
    export const workerUrls = (): Record<string, ReadonlyArray<string>> => Object.fromEntries(knownTypes().flatMap((boxType): Array<[string, ReadonlyArray<string>]> => {
        const urls = (byBoxType(boxType).mapOr(({manifest}) => manifest.workers ?? [], []))
            .map((_, index) => workerUrl(boxType, index)).filter(isNotNull)
        return urls.length === 0 ? [] : [[boxType, urls]]
    }))

    // every known plugin's DSP module by box type, for an engine in a worker
    export const moduleUrls = (): Record<string, string> => Object.fromEntries(knownTypes().flatMap((boxType): Array<[string, string]> => {
        const url = moduleUrl(boxType)
        return isNull(url) ? [] : [[boxType, url]]
    }))

    const json = (files: ReadonlyArray<ArchiveFile>, name: string): unknown => {
        const file = files.find(({path}) => path === name)
        return isDefined(file) ? JSON.parse(new TextDecoder().decode(file.bytes)) : panic(`The plugin has no ${name}`)
    }

    // the parsed manifest and the plugin.json record it came from
    const manifestFrom = (files: ReadonlyArray<ArchiveFile>): { manifest: PluginManifest, source: object } => {
        const record = json(files, "plugin.json")
        const list: unknown = json(files, "schema.json")
        if (!Array.isArray(list) || list.length === 0) {return panic("schema.json must be a list of box schemas")}
        const boxType: unknown = Reflect.get(Object(record), "boxType")
        if (typeof boxType !== "string") {return panic("plugin.json: 'boxType' must be a string")}
        const schema: unknown = list.find(entry => Reflect.get(Object(Reflect.get(Object(entry), "class")), "name") === boxType)
        if (!isDefined(schema)) {return panic(`schema.json declares no '${boxType}', the box type plugin.json names`)}
        const source = {...Object(record), schema, boxes: list.filter(entry => entry !== schema)}
        return {manifest: PluginManifests.parse(source), source}
    }

    // the manifest of an .odplug, nothing is installed
    export const manifestOf = async (archive: ArrayBuffer): Promise<PluginManifest> =>
        manifestFrom(await TarArchives.unpack(archive)).manifest

    export const buildOf = (archive: ArrayBuffer): Promise<UUID.String> => UUID.sha256(archive).then(UUID.toString)

    // a stock id is refused unless `replaceStock`, the stock catalogue's copies must equal the ones in schema.json
    // versions of an added plugin stand beside each other, one a project uses beside a newer one is not `asNewest`
    export const install = (archive: ArrayBuffer, replaceStock: boolean = false, asNewest: boolean = true): Promise<PluginPackage> =>
        place(archive, replaceStock, asNewest ? "newest" : "beside")

    // a version to try in this session: found by its key only, new devices and names without a build do not get it
    export const installTrial = (archive: ArrayBuffer): Promise<PluginPackage> => place(archive, false, "trial")

    const place = async (archive: ArrayBuffer, replaceStock: boolean, role: "newest" | "beside" | "trial"): Promise<PluginPackage> => {
        const files = await TarArchives.unpack(archive)
        const {manifest: written, source: record} = manifestFrom(files)
        const build = await buildOf(archive)
        const source = isStock(written.id) ? record : PluginManifests.withBuild(record, build)
        const manifest = PluginManifests.parse(source)
        const schemas = [manifest.schema, ...(manifest.boxes ?? [])].filter(isDefined)
        if (!/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(manifest.id)) {return panic(`'${manifest.id}' is no plugin id`)}
        const stock = isStock(manifest.id)
        if (stock && !replaceStock) {return panic(`${manifest.id} is a stock plugin and cannot be replaced`)}
        if (!stock) {
            schemas.forEach(({class: {name}}) => {
                if (!name.startsWith(`${manifest.id}:`)) {panic(`${manifest.id}: the box type '${name}' must start with '${manifest.id}:'`)}
            })
        }
        PluginCatalogue.stock.filter(({id}) => id === manifest.id).forEach(({schema: copy, boxes}) => {
            if (JSON.stringify([copy, ...(boxes ?? [])]) !== JSON.stringify(schemas)) {
                panic(`${manifest.id} ${manifest.version}: its schema differs from the one of the served catalogue`)
            }
        })
        const key = PluginManifests.keyOf(manifest)
        const present = installed.get(key)
        if (!stock && isDefined(present)) {
            if (role !== "trial") {PluginBindings.bind(manifest.id, build)}
            if (role === "newest") {
                newest.set(manifest.id, present)
                PluginCatalogue.add(present.manifest, source)
            }
            return present
        }
        const needed = [manifest.module, ...Option.wrap(manifest.workers).mapOr(workers => workers, []),
            ...Option.wrap(manifest.editorWorkers).mapOr(workers => workers, []),
            ...Option.wrap(manifest.editor).mapOr(editor => [editor], []),
            ...Option.wrap(manifest.script).mapOr(script => [script], []),
            ...Option.wrap(manifest.migrate).mapOr(migrate => [migrate], []),
            ...Option.wrap(manifest.import).mapOr(importer => [importer], []),
            ...Option.wrap(manifest.presets).mapOr(presets => [presets], [])]
        needed.forEach(name => {if (!files.some(({path}) => path === name)) {panic(`${manifest.id}: ${name} is not in the plugin`)}})
        schemas.forEach(entry => SchemaValidation.check(entry))
        schemas.forEach(entry => SchemaRegistry.register(entry))
        const urls: ReadonlyMap<string, string> = new Map(files.map(({path, bytes}) =>
            [path, URL.createObjectURL(new Blob([bytes], {type: path.endsWith(".js") ? "text/javascript" : "application/octet-stream"}))]))
        const plugin: PluginPackage = {
            manifest, source: "packed",
            url: (file: string): string => urls.get(file) ?? panic(`${manifest.id}: ${file} is not in the plugin`)
        }
        Option.wrap(present).ifSome(({manifest: {boxType, boxes}}) =>
            PluginMigrations.uninstall([boxType, ...(boxes ?? []).map(({class: {name}}) => name)]))
        released.get(key)?.()
        released.set(key, () => urls.forEach(url => URL.revokeObjectURL(url)))
        installed.set(key, plugin)
        if (role === "newest") {newest.set(manifest.id, plugin)}
        if (!stock) {
            if (role !== "trial") {PluginBindings.bind(manifest.id, build)}
            PluginCatalogue.add(manifest, source, newest.get(manifest.id) === plugin)
        }
        PluginLoader.forget(key)
        return plugin
    }

    export const tryInstall = async (archive: ArrayBuffer, replaceStock: boolean = false): Promise<Installation> =>
        ({type: "installed", plugin: await install(archive, replaceStock)})
}
