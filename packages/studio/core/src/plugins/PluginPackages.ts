import {Errors, Exec, Func, int, isDefined, isNotNull, isNull, MutableObservableOption, Nullable, Option, panic} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {SchemaRegistry, SchemaValidation} from "@opendaw/lib-box"
import {PluginCatalogue, PluginManifest, PluginManifests, PluginMigrations} from "@opendaw/studio-adapters"
import {PluginPackage} from "./PluginPackage"
import {ArchiveFile, TarArchives} from "./TarArchives"
import {PluginLoader} from "./PluginLoader"

// an installed plugin takes the place of the unpacked one with the same id
export namespace PluginPackages {
    const base: MutableObservableOption<string> = new MutableObservableOption()
    const installed: Map<string, PluginPackage> = new Map()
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
        return isDefined(plugin) ? Option.wrap(plugin) : Option.wrap(withSchema().find(predicate)).flatMap(unpacked)
    }

    export const isStock = (id: string): boolean => PluginCatalogue.stock.some(manifest => manifest.id === id)

    const added = (): ReadonlyArray<PluginPackage> => Array.from(installed.values()).filter(({manifest: {id}}) => !isStock(id))

    export const byId = (id: string): Option<PluginPackage> => find(manifest => manifest.id === id)

    export const byBoxType = (boxType: string): Option<PluginPackage> => find(manifest => manifest.boxType === boxType)

    // the plugin a box name belongs to: its device box or one of its other box types
    export const byBoxName = (name: string): Option<PluginPackage> =>
        find(({boxType, boxes}) => boxType === name || (boxes ?? []).some(box => box.class.name === name))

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

    // every known plugin's workers by box type, for an engine in a worker
    export const workerUrls = (): Record<string, ReadonlyArray<string>> => Object.fromEntries([
        ...withSchema().map(({boxType}) => boxType),
        ...Array.from(installed.values()).map(({manifest}) => manifest.boxType)
    ].flatMap((boxType): Array<[string, ReadonlyArray<string>]> => {
        const urls = (byBoxType(boxType).mapOr(({manifest}) => manifest.workers ?? [], []))
            .map((_, index) => workerUrl(boxType, index)).filter(isNotNull)
        return urls.length === 0 ? [] : [[boxType, urls]]
    }))

    // every known plugin's DSP module by box type, for an engine in a worker
    export const moduleUrls = (): Record<string, string> => Object.fromEntries([
        ...withSchema().map(({boxType}) => boxType),
        ...Array.from(installed.values()).map(({manifest}) => manifest.boxType)
    ].flatMap((boxType): Array<[string, string]> => {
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

    // a box schema of the plugin is registered with other content, so this version can only install at the next start
    export const needsReload = (manifest: PluginManifest): boolean =>
        [manifest.schema, ...(manifest.boxes ?? [])].filter(isDefined).some(entry => SchemaRegistry.find(entry.class.name)
            .mapOr(known => JSON.stringify(known) !== JSON.stringify(entry), false))

    // the manifest of an .odplug, nothing is installed
    export const manifestOf = async (archive: ArrayBuffer): Promise<PluginManifest> =>
        manifestFrom(await TarArchives.unpack(archive)).manifest

    // a stock id is refused unless `replaceStock`, the stock catalogue's copies must equal the ones in schema.json
    const check = (manifest: PluginManifest, files: ReadonlyArray<ArchiveFile>, replaceStock: boolean): void => {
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
        const needed = [manifest.module, ...Option.wrap(manifest.workers).mapOr(workers => workers, []),
            ...Option.wrap(manifest.editorWorkers).mapOr(workers => workers, []),
            ...Option.wrap(manifest.editor).mapOr(editor => [editor], []),
            ...Option.wrap(manifest.script).mapOr(script => [script], []),
            ...Option.wrap(manifest.migrate).mapOr(migrate => [migrate], []),
            ...Option.wrap(manifest.import).mapOr(importer => [importer], [])]
        needed.forEach(name => {if (!files.some(({path}) => path === name)) {panic(`${manifest.id}: ${name} is not in the plugin`)}})
        schemas.forEach(entry => SchemaValidation.check(entry))
    }

    // the manifest of a complete and valid .odplug, nothing is installed
    export const verify = async (archive: ArrayBuffer): Promise<PluginManifest> => {
        const files = await TarArchives.unpack(archive)
        const {manifest} = manifestFrom(files)
        check(manifest, files, false)
        return manifest
    }

    export const install = async (archive: ArrayBuffer, replaceStock: boolean = false): Promise<PluginPackage> => {
        const files = await TarArchives.unpack(archive)
        const {manifest, source} = manifestFrom(files)
        check(manifest, files, replaceStock)
        if (needsReload(manifest)) {
            return panic(`${manifest.id} ${manifest.version}: a loaded version has other box schemas, reload openDAW to install this version`)
        }
        const schemas = [manifest.schema, ...(manifest.boxes ?? [])].filter(isDefined)
        const stock = isStock(manifest.id)
        schemas.forEach(entry => SchemaRegistry.register(entry))
        const urls: ReadonlyMap<string, string> = new Map(files.map(({path, bytes}) =>
            [path, URL.createObjectURL(new Blob([bytes], {type: path.endsWith(".js") ? "text/javascript" : "application/octet-stream"}))]))
        const plugin: PluginPackage = {
            manifest, source: "packed",
            url: (file: string): string => urls.get(file) ?? panic(`${manifest.id}: ${file} is not in the plugin`)
        }
        Option.wrap(installed.get(manifest.id)).ifSome(({manifest: {boxType, boxes}}) =>
            PluginMigrations.uninstall([boxType, ...(boxes ?? []).map(({class: {name}}) => name)]))
        released.get(manifest.id)?.()
        released.set(manifest.id, () => urls.forEach(url => URL.revokeObjectURL(url)))
        installed.set(manifest.id, plugin)
        if (!stock) {PluginCatalogue.add(manifest, source)}
        PluginLoader.forget(manifest.id)
        return plugin
    }
}
