import {isDefined, MutableObservableOption, Option, panic} from "@opendaw/lib-std"
import {SchemaRegistry} from "@opendaw/lib-box"
import {IconSymbol} from "@opendaw/studio-enums"
import {DeviceFactory} from "../factories/DeviceFactory"
import {PluginManifest} from "./PluginManifest"
import {PluginManifests} from "./PluginManifests"
import {PluginBindings} from "./PluginBindings"
import {PluginBoxNames} from "./PluginBoxNames"

// The stock plugins of the served catalogue.json (PluginPackages.serve), empty until it is installed
export namespace PluginCatalogue {
    const manifests: Array<PluginManifest> = []
    const source: MutableObservableOption<string> = new MutableObservableOption<string>()

    export const stock: ReadonlyArray<PluginManifest> = manifests

    export const isInstalled = (): boolean => source.nonEmpty()

    // the installed catalogue as JSON, for a scope of its own (a worker) to install
    export const json = (): string => source.unwrap("No plugin catalogue is served")

    // checks every manifest and registers its schemas, the same catalogue again changes nothing
    export const install = (catalogue: unknown): void => {
        const text = JSON.stringify(catalogue)
        if (source.nonEmpty()) {
            if (source.unwrap() === text) {return}
            return panic("Another plugin catalogue is installed")
        }
        if (!Array.isArray(catalogue)) {return panic("The plugin catalogue must be a list of manifests")}
        const parsed = catalogue.map(entry => PluginManifests.parse(entry))
        parsed.forEach(({schema, boxes}) => {
            if (isDefined(schema)) {SchemaRegistry.register(schema)}
            boxes?.forEach(box => SchemaRegistry.register(box))
        })
        manifests.push(...parsed)
        source.wrap(text)
    }

    const addedManifests: Array<PluginManifest> = []
    const buildManifests: Map<string, PluginManifest> = new Map()
    const addedSources: Map<string, unknown> = new Map()

    // the newest version of every plugin installed from an .odplug that is no stock plugin, their schemas are registered
    export const added: ReadonlyArray<PluginManifest> = addedManifests

    // `source` is the manifest as written (pointer types by name), the one `PluginManifests.parse` read
    // a build a project uses beside a newer one is added with `newest` false
    export const add = (manifest: PluginManifest, source: unknown, newest: boolean = true): void => {
        const key = PluginManifests.keyOf(manifest)
        addedSources.set(key, source)
        buildManifests.set(key, manifest)
        if (!newest) {return}
        const index = addedManifests.findIndex(({id}) => id === manifest.id)
        if (index === -1) {addedManifests.push(manifest)} else {addedManifests[index] = manifest}
    }

    // the added plugins as JSON, for a scope of its own (a worker) to install with `installAdded`
    // the newest versions come last, `installAdded` ends with the same ones as the newest
    export const addedJson = (): string => {
        const newest = addedManifests.map(PluginManifests.keyOf)
        const older = Array.from(buildManifests.keys()).filter(key => !newest.includes(key))
        return JSON.stringify([...older, ...newest].map(key => addedSources.get(key)))
    }

    export const installAdded = (json: string): void => {
        const list: unknown = JSON.parse(json)
        if (!Array.isArray(list)) {return panic("The added plugins must be a list of manifests")}
        list.forEach(source => {
            const manifest = PluginManifests.parse(source)
            ;[manifest.schema, ...(manifest.boxes ?? [])].filter(isDefined).forEach(schema => SchemaRegistry.register(schema))
            add(manifest, source)
        })
    }

    export const byKey = (key: string): Option<PluginManifest> =>
        Option.wrap(manifests.find(manifest => manifest.key === key))

    // a stock plugin first, then the build the name says or is bound to, then the newest one for a name without a build
    export const byBoxType = (boxType: string): Option<PluginManifest> =>
        Option.wrap(manifests.find(manifest => manifest.boxType === boxType)
            ?? Array.from(buildManifests.values()).find(manifest => manifest.boxType === PluginBindings.versioned(boxType))
            ?? addedManifests.find(manifest => PluginBoxNames.plainOf(manifest.boxType) === boxType))

    // any installed version of an added plugin, the newest one first: a removed plugin has the ones its projects use
    export const byId = (id: string): Option<PluginManifest> => Option.wrap(addedManifests.find(manifest => manifest.id === id)
        ?? Array.from(buildManifests.values()).find(manifest => manifest.id === id))

    const manifestOf = (key: string): PluginManifest => byKey(key).unwrap(isInstalled()
        ? `no stock plugin '${key}'` : `no plugin catalogue is served, '${key}' is unknown`)

    // a device factory of a stock plugin, its facts read from the catalogue when they are asked for
    export const stockFactory = <T extends object>(key: string, rest: T): T & DeviceFactory => ({
        ...rest,
        get defaultName(): string {return manifestOf(key).name},
        get defaultIcon(): IconSymbol {return IconSymbol.fromName(manifestOf(key).icon)},
        get briefDescription(): string {return manifestOf(key).brief},
        get description(): string {return manifestOf(key).description},
        get manualPage(): string {return manifestOf(key).manual}
    })
}
