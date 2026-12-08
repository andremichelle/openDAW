import {
    asInstanceOf, DefaultObservableValue, EmptyExec, EmptyProcedure, isDefined, Option, Optional, panic, Procedure, RuntimeNotifier,
    Terminable, Terminator, UUID
} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {InstrumentDeviceSchemaBox} from "@opendaw/lib-box"
import {
    InstrumentFactories, InstrumentFactory, PluginAdapters, PluginEditorContext, PluginImportModule, PluginImportModules, PluginModules, Soundfont,
    SoundfontBank
} from "@opendaw/studio-adapters"
import {PluginFactories, PluginPackage, PluginPackages, Project, SoundfontLoading} from "@opendaw/studio-core"
import {StudioService} from "@/service/StudioService"
import {Dialogs} from "@/ui/components/dialogs"
import {PluginEditorContexts} from "@/ui/plugins/PluginEditorContexts"
import {PluginEditorModules} from "@/ui/plugins/PluginEditorModules"
import {PluginServices} from "@/ui/plugins/PluginServices"
import {PluginFrames} from "@/ui/plugins/PluginFrames"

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

    // the plugin a soundfont goes into: the target device's own, else the one that takes soundfonts
    const pluginFor = (target: Option<InstrumentDeviceSchemaBox>): Option<PluginPackage> => target.match({
        none: () => soundfontPlugin(),
        some: box => PluginPackages.byBoxType(box.name).flatMap(plugin =>
            (plugin.manifest.accepts ?? []).includes("soundfont") ? Option.wrap(plugin) : Option.None)
    })

    // a plugin from a file imports in a hidden frame of its own
    export const isSandboxed = ({manifest: {id}}: PluginPackage): boolean => !PluginPackages.isStock(id)

    const isInstrumentKey = (key: string): key is InstrumentFactories.Keys => Object.keys(InstrumentFactories.Named).includes(key)

    // the factory of the plugin that takes soundfonts
    export const soundfontFactory = (): Option<InstrumentFactory> => soundfontPlugin()
        .flatMap(({manifest: {key}}) => isInstrumentKey(key) ? Option.wrap(InstrumentFactories.Named[key]) : Option.None)

    // a new device of the plugin that takes soundfonts, inside an edit
    export const appendDevice: Placement = (project, factory) =>
        asInstanceOf(project.api.createInstrument(factory).instrumentBox, InstrumentDeviceSchemaBox)

    const loadFromLibrary = async (project: Project, soundfont: Soundfont) => {
        const loader = project.soundfontManager.getOrCreate(UUID.parse(soundfont.uuid))
        const progress = new DefaultObservableValue(0.0)
        const dialog: Terminable = loader.state.type === "loaded" ? Terminable.Empty
            : Dialogs.progress({headline: "Loading Soundfont", message: soundfont.name, progress})
        const bank = await Promises.tryCatch(SoundfontLoading.bank(loader, value => progress.setValue(value)))
        dialog.terminate()
        return bank
    }

    // the soundfont read, a failure told and none
    const bankOf = async (service: StudioService, soundfont: Soundfont): Promise<Option<SoundfontBank.Bank>> => {
        const bank = await loadFromLibrary(service.project, soundfont)
        if (bank.status === "rejected") {
            await RuntimeNotifier.info({headline: "Soundfont Not Loaded", message: `'${soundfont.name}' could not be loaded.`})
            return Option.None
        }
        if (bank.value.presets.length === 0) {
            await RuntimeNotifier.info({headline: "Import Failed", message: `'${soundfont.name}' has no presets.`})
            return Option.None
        }
        return Option.wrap(bank.value)
    }

    // a soundfont of the library loaded and handed to the plugin, which chooses its preset and stores its samples once
    export const prepare = async (service: StudioService, soundfont: Soundfont, existing: boolean,
                                  plugin: Option<PluginPackage> = soundfontPlugin()): Promise<Option<Procedure<PluginEditorContext>>> => {
        if (plugin.isEmpty()) {return Option.None}
        const bank = await bankOf(service, soundfont)
        if (bank.isEmpty()) {return Option.None}
        const {manifest, url} = plugin.unwrap()
        const module = await load(url(manifest.import ?? "import.js"))
        const importer = module.default.soundfont
        return isDefined(importer) ? importer(PluginServices.create(service), bank.unwrap(), soundfont.name, existing) : Option.None
    }

    // a sandboxed plugin's import into `box`: its frame writes into the pending edit, true when it imported
    export const inFrame = async (service: StudioService, soundfont: Soundfont, plugin: PluginPackage,
                                  box: InstrumentDeviceSchemaBox, existing: boolean): Promise<boolean> => {
        const bank = await bankOf(service, soundfont)
        if (bank.isEmpty()) {return false}
        const {manifest: {name, boxes, import: file}, url} = plugin
        const response = await fetch(url(file ?? "import.js"))
        if (!response.ok) {return panic(`${url(file ?? "import.js")}: ${response.status}`)}
        const code = await response.text()
        const scope = new Terminator()
        const result = await new Promise<{ readonly imported: boolean, readonly error: Optional<string> }>(resolve => {
            const element = PluginFrames.create({
                lifecycle: scope, service, box, editor: code, host: undefined,
                adapter: service.project.boxAdapters.adapterFor(box, PluginAdapters.isPluginDevice),
                ownTypes: (boxes ?? []).map(({class: {name: type}}) => type),
                view: {
                    kind: "import", name: "soundfont", input: null, buttons: EmptyProcedure, output: EmptyProcedure, close: EmptyExec,
                    ready: send => send({type: "import-soundfont", bank: bank.unwrap(), name: soundfont.name, existing}),
                    done: resolve
                }
            })
            element.classList.add("hidden")
            document.body.append(element)
            scope.own(Terminable.create(() => element.remove()))
        })
        scope.terminate()
        if (isDefined(result.error)) {
            console.warn(`${name} could not import '${soundfont.name}'`, result.error)
            await RuntimeNotifier.info({headline: "Import Failed", message: `${name} could not import '${soundfont.name}'.`})
        }
        return result.imported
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
        const plugin = pluginFor(target)
        if (plugin.isEmpty()) {return}
        if (isSandboxed(plugin.unwrap())) {return importInFrame(service, soundfont, plugin.unwrap(), target, place)}
        const prepared = await prepare(service, soundfont, target.nonEmpty(), plugin)
        if (prepared.isEmpty()) {return}
        const box = target.unwrapOrElse(() => project.editing.modify(() =>
            place(project, soundfontFactory().unwrap("No plugin takes soundfonts"))).unwrap("device"))
        if (!box.isAttached()) {return}
        project.editing.modify(() => apply(service, box, prepared.unwrap()))
    }

    // one undo step: the new device stays pending until the frame imported into it, else it goes again
    const importInFrame = async (service: StudioService, soundfont: Soundfont, plugin: PluginPackage,
                                 target: Option<InstrumentDeviceSchemaBox>, place: Placement): Promise<void> => {
        const {project: {editing}} = service
        const factory = PluginFactories.instrument(plugin.manifest)
        const box = target.unwrapOrElse(() => editing.modify(() => place(service.project, factory), false).unwrap("device"))
        const imported = await Promises.tryCatch(inFrame(service, soundfont, plugin, box, target.nonEmpty()))
        if (imported.status === "resolved" && imported.value) {return editing.mark()}
        if (target.isEmpty()) {editing.revertPending()}
        if (imported.status === "rejected") {throw imported.error}
    }
}
