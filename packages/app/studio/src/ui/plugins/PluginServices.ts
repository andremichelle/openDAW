import {DefaultObservableValue, Errors, isDefined, isRecord, Option, Optional, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {Files} from "@opendaw/lib-dom"
import {Promises} from "@opendaw/lib-runtime"
import {PluginEditorContext, Sample, SampleLoader} from "@opendaw/studio-adapters"
import {ExternalLib, Project, ResourceStructures, SampleStorage, StructureFile} from "@opendaw/studio-core"
import {AudioFileBox} from "@opendaw/studio-boxes"
import {PointerField} from "@opendaw/lib-box"
import {AudioData} from "@opendaw/lib-dsp"
import {StudioService} from "@/service/StudioService"
import {Dialogs} from "@/ui/components/dialogs"

// bound to the project open when made, a project closed or replaced during an import keeps its own
export namespace PluginServices {
    type SaveOptions = Parameters<PluginEditorContext.Services["saveFile"]>[1]

    export const create = (service: StudioService): PluginEditorContext.Services => {
        const {project} = service
        return {
            select: spec => Dialogs.select(spec),
            soundfontReader: async () => {
                const library = await ExternalLib.Soundfont()
                return library.status === "resolved" ? Option.wrap((buffer: ArrayBuffer) => library.value(buffer)) : Option.None
            },
            openFiles: ({types, multiple}) => Files.open({types: pickerTypes(types), multiple}),
            saveFile: (buffer, {suggestedName, types}) => Files.save(buffer, {suggestedName, types: pickerTypes(types)}),
            readSoundfont: async buffer => {
                const library = await ExternalLib.Soundfont()
                return library.status === "resolved" ? Option.wrap(library.value(buffer)) : Option.None
            },
            importSample: async (name, arrayBuffer) => {
                // a tempo of 0 is "none": no detection, these are notes and hits, not loops
                const sample = await service.sampleService.importFile({name, arrayBuffer, bpm: 0})
                project.trackUserCreatedSample(UUID.parse(sample.uuid))
                return sample
            },
            importFiles: async files => {
                const imported: Array<Sample> = []
                const failed: Array<string> = []
                const progress = new DefaultObservableValue(0.0)
                const dialog = Dialogs.progress({headline: "Importing Samples", message: "", progress})
                for (const [index, file] of files.entries()) {
                    progress.setValue(index / files.length)
                    dialog.message = file.name
                    // a tempo of 0 is "none": no detection, these are notes and hits, not loops
                    const {status, value} = await Promises.tryCatch(file.arrayBuffer()
                        .then(arrayBuffer => service.sampleService.importFile({name: file.name, arrayBuffer, bpm: 0})))
                    if (status === "resolved") {imported.push(value)} else {failed.push(file.name)}
                }
                dialog.terminate()
                imported.forEach(sample => project.trackUserCreatedSample(UUID.parse(sample.uuid)))
                if (failed.length > 0) {
                    await RuntimeNotifier.info({
                        headline: "Samples Not Imported",
                        message: failed.length === 1
                            ? `'${failed[0]}' could not be read as audio.`
                            : `${failed.length} of ${files.length} files could not be read as audio.`
                    })
                }
                return imported
            },
            fileSamples: async (folder, samples) => {
                const structureFile = SampleStorage.get().structure
                const structure = (await structureFile.load()).unwrapOrElse(StructureFile.Empty)
                await structureFile.save(ResourceStructures.place(structure, [...folder], samples.map(({uuid}) => uuid)))
            }
        }
    }

    // inside an edit: the project's audio file of `sample`, made when there is none
    const isMime = (value: string): value is `${string}/${string}` => /^[\w.+-]+\/[\w.+*-]+$/.test(value)
    const isExtension = (value: string): value is `.${string}` => /^\.[\w-]{1,16}$/.test(value)

    // file types a frame sent: the valid ones, the rest left out
    export const fileTypes = (value: unknown): Array<PluginEditorContext.FileType> => (Array.isArray(value) ? value : [])
        .slice(0, 16).filter(isRecord).map(({description, accept}) => {
            const types: Record<`${string}/${string}`, ReadonlyArray<`.${string}`>> = {}
            if (isRecord(accept)) {
                Object.entries(accept).slice(0, 16).forEach(([mime, extensions]) => {
                    if (isMime(mime) && Array.isArray(extensions)) {
                        types[mime] = extensions.slice(0, 32).filter((extension: unknown): extension is `.${string}` =>
                            typeof extension === "string" && isExtension(extension))
                    }
                })
            }
            return {description: typeof description === "string" ? description.slice(0, 256) : "", accept: types}
        })

    const pickerTypes = (types: Optional<ReadonlyArray<PluginEditorContext.FileType>>): Optional<Array<FilePickerAcceptType>> =>
        types?.map(({description, accept}) => {
            const copy: Record<`${string}/${string}`, Array<`.${string}`>> = {}
            Object.entries(accept).forEach(([mime, extensions]) => {if (isMime(mime)) {copy[mime] = [...extensions]}})
            return {description, accept: copy}
        })

    // a frame's file is saved through the picker, a browser without one downloads it only once the user approved
    export const saveFromFrame = async (buffer: ArrayBuffer, {suggestedName, types}: SaveOptions): Promise<string> => {
        const options = {suggestedName, types: pickerTypes(types)}
        if (isDefined(window.showSaveFilePicker)) {
            const handle = await window.showSaveFilePicker(options)
            const writable = await handle.createWritable()
            await writable.write(buffer)
            await writable.close()
            return handle.name
        }
        const approved = await RuntimeNotifier.approve({
            headline: "Save File", message: `Save '${suggestedName ?? "Unknown"}'?`, approveText: "Save"
        })
        return approved ? Files.save(buffer, options) : Promise.reject(Errors.AbortError)
    }

    export const useSample = ({boxGraph}: Project, sample: Sample): string => {
        const uuid = UUID.parse(sample.uuid)
        return UUID.toString(boxGraph.findBox<AudioFileBox>(uuid).unwrapOrElse(() => AudioFileBox.create(boxGraph, uuid, box => {
            box.fileName.setValue(sample.name)
            box.endInSeconds.setValue(sample.duration)
        })).address.uuid)
    }

    export const sampleFrames = async ({sampleManager}: Project, pointer: PointerField): Promise<Option<AudioData>> => {
        const file = pointer.targetVertex.flatMap(({box}) => box instanceof AudioFileBox ? Option.wrap(box) : Option.None)
        if (file.isEmpty()) {return Option.None}
        const loaded = await Promises.tryCatch(SampleLoader.frames(sampleManager.getOrCreate(file.unwrap().address.uuid)))
        return loaded.status === "resolved" ? Option.wrap(loaded.value) : Option.None
    }
}
