import {
    asInstanceOf, DefaultObservableValue, isDefined, Option, Procedure, RuntimeNotifier, Terminator, UUID
} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {InstrumentDeviceSchemaBox} from "@opendaw/lib-box"
import {
    InstrumentFactories, InstrumentFactory, PluginAdapters, PluginEditorContext, PluginImportModule, PluginImportModules, PluginModules, Soundfont,
    SoundfontBank
} from "@opendaw/studio-adapters"
import {PluginPackage, PluginPackages, Project} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {Dialogs} from "@/ui/components/dialogs"
import {PluginEditorContexts} from "@/ui/devices/PluginEditorContexts"
import {PluginEditorModules} from "@/ui/devices/PluginEditorModules"
import {PluginServices} from "@/ui/devices/PluginServices"

// The studio's side of a plugin's import module: a soundfont of the library goes to the plugin that accepts soundfonts
// (the Sampler), which chooses its preset, stores its samples and writes its own boxes
export namespace PluginImports {
    // makes the device a soundfont goes into when there is no target, of the plugin's factory, inside an edit
    export type Placement = (project: Project, factory: InstrumentFactory) => InstrumentDeviceSchemaBox

    const loaded: Map<string, Promise<PluginImportModule>> = new Map()

    const load = (url: string): Promise<PluginImportModule> => {
        const existing = loaded.get(url)
        if (isDefined(existing)) {return existing}
        const module = PluginModules.load(url, PluginEditorModules.sharedInstances(), source => import(/* @vite-ignore */ source))
            .then((value: unknown) => PluginImportModules.isModule(value) ? value : Promise.reject(new Error(`${url} exports no import`)))
        loaded.set(url, module)
        module.catch(() => loaded.delete(url))
        return module
    }

    export const soundfontPlugin = (): Option<PluginPackage> => PluginPackages.accepting("soundfont")

    const isInstrumentKey = (key: string): key is InstrumentFactories.Keys => Object.keys(InstrumentFactories.Named).includes(key)

    // the factory of the plugin that takes soundfonts
    export const soundfontFactory = (): Option<InstrumentFactory> => soundfontPlugin()
        .flatMap(({manifest: {key}}) => isInstrumentKey(key) ? Option.wrap(InstrumentFactories.Named[key]) : Option.None)

    // a new device of the plugin that takes soundfonts, inside an edit
    export const appendDevice: Placement = (project, factory) =>
        asInstanceOf(project.api.createInstrument(factory).instrumentBox, InstrumentDeviceSchemaBox)

    const loadFromLibrary = (project: Project, soundfont: Soundfont) => Promises.tryCatch(new Promise<SoundfontBank.Bank>((resolve, reject) => {
        const loader = project.soundfontManager.getOrCreate(UUID.parse(soundfont.uuid))
        const progress = new DefaultObservableValue(0.0)
        const dialog = Dialogs.progress({headline: "Loading Soundfont", message: soundfont.name, progress})
        const subscription = loader.subscribe(state => {
            if (state.type === "progress") {
                progress.setValue(state.progress)
            } else if (state.type === "loaded") {
                done()
                resolve(loader.soundfont.unwrap("soundfont"))
            } else if (state.type === "error") {
                done()
                reject(new Error(state.reason))
            }
        })
        const done = () => {
            subscription.terminate()
            dialog.terminate()
        }
        if (loader.state.type === "loaded") {
            done()
            resolve(loader.soundfont.unwrap("soundfont"))
        }
    }))

    // a soundfont of the library loaded and handed to the plugin, which chooses its preset and stores its samples once
    export const prepare = async (service: StudioService, soundfont: Soundfont, existing: boolean): Promise<Option<Procedure<PluginEditorContext>>> => {
        const plugin = soundfontPlugin()
        if (plugin.isEmpty()) {return Option.None}
        const bank = await loadFromLibrary(service.project, soundfont)
        if (bank.status === "rejected") {
            await RuntimeNotifier.info({headline: "Soundfont Not Loaded", message: `'${soundfont.name}' could not be loaded.`})
            return Option.None
        }
        if (bank.value.presets.length === 0) {
            await RuntimeNotifier.info({headline: "Import Failed", message: `'${soundfont.name}' has no presets.`})
            return Option.None
        }
        const {manifest, url} = plugin.unwrap()
        const module = await load(url(manifest.import ?? "import.js"))
        const importer = module.default.soundfont
        return isDefined(importer) ? importer(PluginServices.create(service), bank.value, soundfont.name, existing) : Option.None
    }

    // inside an edit: a prepared import written into `box`
    export const apply = (service: StudioService, box: InstrumentDeviceSchemaBox, procedure: Procedure<PluginEditorContext>): void => {
        const lifecycle = new Terminator()
        const adapter = service.project.boxAdapters.adapterFor(box, PluginAdapters.isPluginDevice)
        procedure(PluginEditorContexts.create(lifecycle, service, adapter, box, adapter.deviceHost(), {first: [], last: []}))
        lifecycle.terminate()
    }

    // a soundfont of the library into `target`, or into a new device placed by `place`
    export const importSoundfont = async (service: StudioService, soundfont: Soundfont,
                                          target: Option<InstrumentDeviceSchemaBox> = Option.None,
                                          place: Placement = appendDevice): Promise<void> => {
        if (!service.hasProfile) {
            await service.newProject()
            if (!service.hasProfile) {return}
        }
        const {project} = service
        const prepared = await prepare(service, soundfont, target.nonEmpty())
        if (prepared.isEmpty()) {return}
        const box = target.unwrapOrElse(() => project.editing.modify(() =>
            place(project, soundfontFactory().unwrap("No plugin takes soundfonts"))).unwrap("device"))
        if (!box.isAttached()) {return}
        project.editing.modify(() => apply(service, box, prepared.unwrap()))
    }
}
