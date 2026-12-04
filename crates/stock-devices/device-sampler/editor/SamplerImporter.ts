import {DefaultObservableValue, Errors, int, isDefined, Option, Optional, Procedure, RuntimeNotifier} from "@opendaw/lib-std"
import type {PluginEditorContext, Sample, SoundfontBank} from "@opendaw/studio-adapters"
import {SamplerBoxes} from "./SamplerBoxes"
import {SamplerImport} from "./SamplerImport"
import {SamplerSfz} from "./SamplerSfz"
import {SamplerSoundfont} from "./SamplerSoundfont"
import {SamplerText} from "./SamplerText"

// Imports a soundfont preset or an SFZ file into a Sampler: the preset chosen and the samples stored first, the zones
// written in one edit
export namespace SamplerImporter {
    const Folder = "Multi Samples"
    const Accept: Parameters<PluginEditorContext.Services["openFiles"]>[0] = {
        multiple: true,
        types: [{description: "Soundfont, or SFZ with its samples", accept: {"application/octet-stream": [".sf2", ".sf3", ".dls", ".sfz", ".wav"]}}]
    }
    type Source = { readonly name: string, readonly read: () => Promise<ArrayBuffer> }
    type Prepared = { readonly instrument: SamplerImport.Instrument, readonly stored: ReadonlyArray<Optional<Sample>> }

    const hasExtension = (file: File, extension: string): boolean => file.name.toLowerCase().endsWith(extension)
    const stem = (name: string): string => name.replace(/\.[A-Za-z0-9]+$/, "")
    const baseName = (path: string): string => path.slice(path.lastIndexOf("/") + 1).toLowerCase()

    // inside an edit: the stored instrument becomes the zones of the context's Sampler
    const applyPrepared = (context: PluginEditorContext, {instrument, stored}: Prepared): void => {
        const access = SamplerBoxes.accessOf(context)
        SamplerImport.apply(access, instrument, stored.map(sample => isDefined(sample) ? access.useSample(sample) : undefined))
    }

    // Stores each sample once (a sample that is already there is found by its content) and files them under Multi Samples
    const storeSamples = async (services: PluginEditorContext.Services, instrument: SamplerImport.Instrument, folder: string,
                                sources: ReadonlyArray<Optional<Source>>): Promise<Prepared> => {
        const failed = {count: 0}
        const progress = new DefaultObservableValue(0.0)
        const dialog = RuntimeNotifier.progress({headline: "Importing Samples", message: "", progress})
        const stored: Array<Optional<Sample>> = []
        for (const [index, source] of sources.entries()) {
            progress.setValue(index / sources.length)
            if (!isDefined(source)) {
                stored.push(undefined)
                continue
            }
            dialog.message = source.name
            const imported = await source.read().then(buffer => services.importSample(source.name, buffer))
                .then(sample => Option.wrap(sample), () => Option.None)
            if (imported.isEmpty()) {failed.count++}
            stored.push(imported.unwrapOrUndefined())
        }
        dialog.terminate()
        await services.fileSamples([Folder, folder], stored.filter(isDefined))
        if (failed.count > 0) {
            await RuntimeNotifier.info({
                headline: "Samples Not Imported",
                message: `${failed.count} of ${SamplerText.count(sources.length, "sample", "samples")} could not be stored. ${failed.count === 1 ? "Its" : "Their"} sample zones were left out.`
            })
        }
        return {instrument, stored}
    }

    const choosePreset = async (services: PluginEditorContext.Services, bank: SoundfontBank.Bank, name: string,
                                replaces: boolean): Promise<Option<int>> => {
        if (bank.presets.length === 1) {return Option.wrap(0)}
        return services.select({
            headline: "Import Soundfont",
            message: `Choose the preset of '${name}' to import.${replaces ? " It replaces the sample zones of this Sampler." : ""}`,
            choices: SamplerSoundfont.presetNames(bank).map((text, value) => ({text, value})),
            okText: "Import"
        })
    }

    // a soundfont's preset chosen and its samples stored once, resolves with what writes it into a Sampler
    export const prepareBank = async (services: PluginEditorContext.Services, bank: SoundfontBank.Bank, name: string,
                                      replaces: boolean): Promise<Option<Procedure<PluginEditorContext>>> => {
        const choice = await choosePreset(services, bank, name, replaces)
        if (choice.isEmpty()) {return Option.None}
        const {instrument, samples} = SamplerSoundfont.convert(bank, choice.unwrap())
        const prepared = await storeSamples(services, instrument, name, samples.map(sample => ({
            name: `${sample.name}.wav`,
            read: async () => SamplerImport.encodeWav(sample)
        })))
        return Option.wrap(context => applyPrepared(context, prepared))
    }

    // writes `prepared` into this editor's Sampler unless it went away meanwhile
    const applyHere = (context: PluginEditorContext, prepared: Procedure<PluginEditorContext>): void => {
        if (context.box.isAttached()) {context.edit(() => prepared(context))}
    }

    const importBank = async (context: PluginEditorContext, bank: SoundfontBank.Bank, name: string): Promise<void> => {
        if (bank.presets.length === 0) {
            await RuntimeNotifier.info({headline: "Import Failed", message: `'${name}' has no presets.`})
            return
        }
        const prepared = await prepareBank(context.services, bank, name, true)
        prepared.ifSome(procedure => applyHere(context, procedure))
    }

    const importSoundfont = async (context: PluginEditorContext, file: File): Promise<void> => {
        // none when the file cannot be read, then none inside when the reader cannot be loaded
        const read: Option<Option<SoundfontBank.Bank>> = await file.arrayBuffer()
            .then(buffer => context.services.readSoundfont(buffer)).then(bank => Option.wrap(bank), () => Option.None)
        if (read.isEmpty()) {
            await RuntimeNotifier.info({headline: "Import Failed", message: `'${file.name}' is not a soundfont that can be read.`})
            return
        }
        const bank = read.unwrap()
        if (bank.isEmpty()) {
            await RuntimeNotifier.info({headline: "Import Failed", message: "The soundfont reader could not be loaded."})
            return
        }
        await importBank(context, bank.unwrap(), stem(file.name))
    }

    const importSfz = async (context: PluginEditorContext, file: File, files: ReadonlyArray<File>): Promise<void> => {
        const {instrument, samplePaths} = SamplerSfz.parse(await file.text(), stem(file.name))
        const sources: ReadonlyArray<Optional<Source>> = samplePaths.map(path => {
            const sample = files.find(candidate => candidate.name.toLowerCase() === baseName(path))
            return isDefined(sample) ? {name: sample.name, read: () => sample.arrayBuffer()} : undefined
        })
        const missing = sources.filter(source => !isDefined(source)).length
        if (missing === sources.length) {
            await RuntimeNotifier.info({
                headline: "Samples Missing",
                message: `'${file.name}' names ${sources.length} samples, none of them was chosen. Select the SFZ file together with its samples.`
            })
            return
        }
        const prepared = await storeSamples(context.services, instrument, stem(file.name), sources)
        applyHere(context, here => applyPrepared(here, prepared))
        if (missing > 0) {
            await RuntimeNotifier.info({
                headline: "Samples Missing",
                message: `${missing} of ${SamplerText.count(sources.length, "sample", "samples")} that '${file.name}' names ${missing === 1 ? "was" : "were"} not chosen. ${missing === 1 ? "Its" : "Their"} sample zones were left out.`
            })
        }
    }

    // a soundfont, or an SFZ file with its samples, chosen from the disk
    export const browse = async (context: PluginEditorContext): Promise<void> => {
        const opened = await context.services.openFiles(Accept).then(files => Option.wrap(files), (error: unknown) =>
            Errors.isAbort(error) ? Option.None : Promise.reject(error))
        if (opened.isEmpty()) {return}
        const files = opened.unwrap()
        const soundfont = files.find(file => [".sf2", ".sf3", ".dls"].some(extension => hasExtension(file, extension)))
        const sfz = files.find(file => hasExtension(file, ".sfz"))
        if (isDefined(soundfont)) {
            await importSoundfont(context, soundfont)
        } else if (isDefined(sfz)) {
            await importSfz(context, sfz, files)
        } else {
            await RuntimeNotifier.info({
                headline: "Nothing to Import",
                message: "Choose a soundfont (.sf2, .sf3, .dls), or an SFZ file together with the samples it names."
            })
        }
    }
}
