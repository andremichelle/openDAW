import {isDefined, MutableObservableOption, Option, panic} from "@opendaw/lib-std"
import {SchemaRegistry} from "@opendaw/lib-box"
import {IconSymbol} from "@opendaw/studio-enums"
import {DeviceFactory} from "../factories/DeviceFactory"
import {PluginManifest} from "./PluginManifest"
import {PluginManifests} from "./PluginManifests"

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
    const addedSources: Map<string, unknown> = new Map()

    // the plugins installed from an .odplug that are no stock plugin, their schemas are registered
    export const added: ReadonlyArray<PluginManifest> = addedManifests

    // `source` is the manifest as written (pointer types by name), the one `PluginManifests.parse` read
    export const add = (manifest: PluginManifest, source: unknown): void => {
        addedSources.set(manifest.id, source)
        const index = addedManifests.findIndex(({id}) => id === manifest.id)
        if (index === -1) {addedManifests.push(manifest)} else {addedManifests[index] = manifest}
    }

    // the added plugins as JSON, for a scope of its own (a worker) to install with `installAdded`
    export const addedJson = (): string => JSON.stringify(addedManifests.map(({id}) => addedSources.get(id)))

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

    // a stock plugin first, then an added one
    export const byBoxType = (boxType: string): Option<PluginManifest> =>
        Option.wrap(manifests.find(manifest => manifest.boxType === boxType)
            ?? addedManifests.find(manifest => manifest.boxType === boxType))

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
