import {
    int,
    isDefined,
    isNotNull,
    isNull,
    MutableObservableOption,
    Nullable,
    Option,
    Optional,
    panic
} from "@opendaw/lib-std"
import {BoxSchema, PointerTypes, SchemaRegistry} from "@opendaw/lib-box"
import {
    PluginCatalogue,
    PluginCreateBox,
    PluginCreateValue,
    PluginManifest,
    PluginSchemas,
    PluginShortcut
} from "@opendaw/studio-adapters"
import {PluginPackage} from "./PluginPackage"
import {ArchiveFile, TarArchives} from "./TarArchives"
import {PluginLoader} from "./PluginLoader"

// The plugins the studio runs (plans/opendaw-plugin-fold.md, section 5): the stock plugins from their unpacked files
// under the served base, a plugin installed from its .odplug from its files in memory. An installed plugin takes the
// place of the unpacked one with the same id.
export namespace PluginPackages {
    const KINDS: ReadonlyArray<PluginManifest["kind"]> = ["instrument", "audio-effect", "midi-effect"]
    const base: MutableObservableOption<string> = new MutableObservableOption()
    const installed: Map<string, PluginPackage> = new Map()

    // the stock plugins' files are served under `url` (`${url}/<id>/<file>`), absolute
    export const serveUnpacked = (url: string): void => base.wrap(url.replace(/\/$/, ""))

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

    const text = (record: unknown, key: string, optional: boolean = false): string => {
        const value: unknown = Reflect.get(Object(record), key)
        return typeof value === "string" ? value
            : optional && !isDefined(value) ? "" : panic(`plugin.json: '${key}' must be a string`)
    }

    const shortcutOf = (value: unknown): PluginShortcut => {
        const {code, description, ctrl, shift, alt}: Record<string, unknown> = Object(value)
        const flag = (key: string, flagValue: unknown): Optional<boolean> => typeof flagValue === "boolean" ? flagValue
            : isDefined(flagValue) ? panic(`plugin.json: shortcut '${key}' must be true or false`) : undefined
        return typeof code === "string" && typeof description === "string"
            ? {code, description, ctrl: flag("ctrl", ctrl), shift: flag("shift", shift), alt: flag("alt", alt)}
            : panic("plugin.json: a shortcut needs a code and a description")
    }

    const shortcutsOf = (value: unknown): Optional<Readonly<Record<string, PluginShortcut>>> => {
        if (!isDefined(value)) {return undefined}
        if (typeof value !== "object" || Array.isArray(value)) {return panic("plugin.json: 'shortcuts' must map ids to shortcuts")}
        return Object.fromEntries(Object.entries(Object(value)).map(([id, shortcut]) => [id, shortcutOf(shortcut)]))
    }

    // plugin.json's `create`: field paths to a value, or to a reset value, a random range or a project box by name
    const createOf = (value: unknown): Optional<Readonly<Record<string, PluginCreateValue>>> => {
        if (!isDefined(value)) {return undefined}
        if (typeof value !== "object" || Array.isArray(value)) {return panic("plugin.json: 'create' must map field paths to values")}
        const valueOf = (path: string, entry: unknown): PluginCreateValue => {
            if (typeof entry === "number" || typeof entry === "boolean" || typeof entry === "string") {return entry}
            const field = (key: string): unknown => Reflect.get(Object(entry), key)
            const number = (key: string): number => {
                const found = field(key)
                return typeof found === "number" ? found : panic(`plugin.json: create '${path}' needs a number '${key}'`)
            }
            const type = field("type")
            const plain = field("value")
            if (type === "init" && (typeof plain === "number" || typeof plain === "boolean" || typeof plain === "string")) {
                return {type, value: plain}
            }
            if (type === "random") {return {type, min: number("min"), max: number("max")}}
            const target = field("target")
            if (type === "refer" && typeof target === "string") {return {type, target}}
            return panic(`plugin.json: create '${path}' is no value, init, random or refer`)
        }
        return Object.fromEntries(Object.entries(Object(value)).map(([path, entry]) => [path, valueOf(path, entry)]))
    }

    // plugin.json's `createBoxes`: own boxes a new device starts with
    const createBoxesOf = (value: unknown): ReadonlyArray<PluginCreateBox> => {
        if (!isDefined(value)) {return []}
        if (!Array.isArray(value)) {return panic("plugin.json: 'createBoxes' must be a list")}
        return value.map((entry: unknown): PluginCreateBox => {
            const box: unknown = Reflect.get(Object(entry), "box")
            const into: unknown = Reflect.get(Object(entry), "into")
            const values = createOf(Reflect.get(Object(entry), "values"))
            return typeof box === "string" && typeof into === "string"
                ? {box, into, ...(isDefined(values) ? {values} : {})}
                : panic("plugin.json: a createBoxes entry needs a box and the field it goes into")
        })
    }

    const manifestOf = (record: unknown, schema: BoxSchema<PointerTypes>,
                        boxes: ReadonlyArray<BoxSchema<PointerTypes>>): PluginManifest => {
        const kind = KINDS.find(entry => entry === Reflect.get(Object(record), "kind"))
        const workers: unknown = Reflect.get(Object(record), "workers")
        const editorWorkers: unknown = Reflect.get(Object(record), "editorWorkers")
        const tags: unknown = Reflect.get(Object(record), "tags")
        const strings = (value: unknown, key: string): ReadonlyArray<string> => !isDefined(value) ? []
            : Array.isArray(value) && value.every(entry => typeof entry === "string") ? value.map(String)
                : panic(`plugin.json: '${key}' must be a list of names`)
        const editor = text(record, "editor", true)
        const script = text(record, "script", true)
        const migrate = text(record, "migrate", true)
        const importer = text(record, "import", true)
        const accepts = strings(Reflect.get(Object(record), "accepts"), "accepts")
            .map((entry): "soundfont" => entry === "soundfont" ? entry : panic(`plugin.json: '${entry}' is nothing a plugin accepts`))
        const createBoxes = createBoxesOf(Reflect.get(Object(record), "createBoxes"))
        const shortcuts = shortcutsOf(Reflect.get(Object(record), "shortcuts"))
        const create = createOf(Reflect.get(Object(record), "create"))
        return {
            id: text(record, "id"), key: text(record, "key"), version: text(record, "version"),
            kind: isDefined(kind) ? kind : panic("plugin.json: 'kind' must be instrument, audio-effect or midi-effect"),
            name: text(record, "name"), icon: text(record, "icon"), brief: text(record, "brief"),
            description: text(record, "description"), manual: text(record, "manual"), tags: strings(tags, "tags"),
            boxType: text(record, "boxType"), module: text(record, "module"), workers: strings(workers, "workers"),
            ...(isDefined(editorWorkers) ? {editorWorkers: strings(editorWorkers, "editorWorkers")} : {}),
            ...(editor === "" ? {} : {editor}), ...(script === "" ? {} : {script}),
            ...(migrate === "" ? {} : {migrate}), ...(isDefined(shortcuts) ? {shortcuts} : {}),
            ...(isDefined(create) ? {create} : {}), ...(createBoxes.length > 0 ? {createBoxes} : {}),
            ...(accepts.length > 0 ? {accepts} : {}), ...(importer === "" ? {} : {import: importer}),
            schema, ...(boxes.length > 0 ? {boxes} : {})
        }
    }

    const nameOf = (schema: BoxSchema<PointerTypes>): unknown => Reflect.get(Object(schema.class), "name")

    // reads an .odplug: its manifest, its box types from schema.json (the device box plugin.json names and the plugin's
    // other boxes, the stock catalogue's copies must be identical, a box built from either is the same box) and its
    // files, then registers the box types and runs the plugin from the archive
    export const install = async (archive: ArrayBuffer): Promise<PluginPackage> => {
        const files = await TarArchives.unpack(archive)
        const record = json(files, "plugin.json")
        const list: unknown = PluginSchemas.pointerNumbers(json(files, "schema.json"))
        const schemas: ReadonlyArray<BoxSchema<PointerTypes>> = Array.isArray(list) && list.length > 0
            ? list.map(entry => Object(entry)) : panic("schema.json must be a list of box schemas")
        const boxType = text(record, "boxType")
        const schema = schemas.find(entry => nameOf(entry) === boxType)
            ?? panic(`schema.json declares no '${boxType}', the box type plugin.json names`)
        const manifest = manifestOf(record, schema, schemas.filter(entry => entry !== schema))
        PluginCatalogue.stock.filter(({id}) => id === manifest.id).forEach(({schema: copy, boxes}) => {
            if (JSON.stringify([copy, ...(boxes ?? [])]) !== JSON.stringify([manifest.schema, ...(manifest.boxes ?? [])])) {
                panic(`${manifest.id} ${manifest.version}: its schema differs from the one this studio was built with`)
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
        installed.set(manifest.id, plugin)
        PluginLoader.forget(manifest.id)
        return plugin
    }
}
