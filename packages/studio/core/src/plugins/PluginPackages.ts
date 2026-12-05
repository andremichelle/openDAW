import {Errors, Exec, int, isDefined, isNotNull, isNull, MutableObservableOption, Nullable, Option, panic} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {SchemaRegistry} from "@opendaw/lib-box"
import {PluginCatalogue, PluginManifest, PluginManifests} from "@opendaw/studio-adapters"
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

    export const byId = (id: string): Option<PluginPackage> => {
        const plugin = installed.get(id)
        if (isDefined(plugin)) {return Option.wrap(plugin)}
        return Option.wrap(withSchema().find(manifest => manifest.id === id)).flatMap(unpacked)
    }

    export const byBoxType = (boxType: string): Option<PluginPackage> => {
        const plugin = Array.from(installed.values()).find(({manifest}) => manifest.boxType === boxType)
        if (isDefined(plugin)) {return Option.wrap(plugin)}
        return Option.wrap(withSchema().find(manifest => manifest.boxType === boxType)).flatMap(unpacked)
    }

    // the plugin a box name belongs to: its device box or one of its other box types
    export const byBoxName = (name: string): Option<PluginPackage> => {
        const owns = ({boxType, boxes}: PluginManifest): boolean =>
            boxType === name || (boxes ?? []).some(box => box.class.name === name)
        const plugin = Array.from(installed.values()).find(({manifest}) => owns(manifest))
        if (isDefined(plugin)) {return Option.wrap(plugin)}
        return Option.wrap(withSchema().find(owns)).flatMap(unpacked)
    }

    // the plugin that takes what the studio hands over (a soundfont), an installed one first
    export const accepting = (kind: "soundfont"): Option<PluginPackage> => {
        const takes = ({accepts}: PluginManifest): boolean => (accepts ?? []).includes(kind)
        const plugin = Array.from(installed.values()).find(({manifest}) => takes(manifest))
        if (isDefined(plugin)) {return Option.wrap(plugin)}
        return Option.wrap(withSchema().find(takes)).flatMap(unpacked)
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

    // the stock catalogue's copies of a box type must be identical to the ones in schema.json
    export const install = async (archive: ArrayBuffer): Promise<PluginPackage> => {
        const files = await TarArchives.unpack(archive)
        const record = json(files, "plugin.json")
        const list: unknown = json(files, "schema.json")
        if (!Array.isArray(list) || list.length === 0) {return panic("schema.json must be a list of box schemas")}
        const boxType: unknown = Reflect.get(Object(record), "boxType")
        if (typeof boxType !== "string") {return panic("plugin.json: 'boxType' must be a string")}
        const schema: unknown = list.find(entry => Reflect.get(Object(Reflect.get(Object(entry), "class")), "name") === boxType)
        if (!isDefined(schema)) {return panic(`schema.json declares no '${boxType}', the box type plugin.json names`)}
        const manifest = PluginManifests.parse({...Object(record), schema, boxes: list.filter(entry => entry !== schema)})
        const schemas = [manifest.schema, ...(manifest.boxes ?? [])].filter(isDefined)
        if (!/^[a-z0-9][a-z0-9._-]{0,127}$/i.test(manifest.id)) {return panic(`'${manifest.id}' is no plugin id`)}
        if (!PluginCatalogue.stock.some(({id}) => id === manifest.id)) {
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
        schemas.forEach(entry => SchemaRegistry.register(entry))
        const urls: ReadonlyMap<string, string> = new Map(files.map(({path, bytes}) =>
            [path, URL.createObjectURL(new Blob([bytes], {type: path.endsWith(".js") ? "text/javascript" : "application/octet-stream"}))]))
        const plugin: PluginPackage = {
            manifest, source: "packed",
            url: (file: string): string => urls.get(file) ?? panic(`${manifest.id}: ${file} is not in the plugin`)
        }
        released.get(manifest.id)?.()
        released.set(manifest.id, () => urls.forEach(url => URL.revokeObjectURL(url)))
        installed.set(manifest.id, plugin)
        PluginLoader.forget(manifest.id)
        return plugin
    }
}
