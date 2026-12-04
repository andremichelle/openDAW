import {DefaultObservableValue, Option, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {Promises} from "@opendaw/lib-runtime"
import {PluginEditorContext, Sample, SampleLoader} from "@opendaw/studio-adapters"
import {ExternalLib, Project, ResourceStructures, SampleStorage, StructureFile} from "@opendaw/studio-core"
import {AudioFileBox} from "@opendaw/studio-boxes"
import {PointerField} from "@opendaw/lib-box"
import {AudioData} from "@opendaw/lib-dsp"
import {StudioService} from "@/service/StudioService"
import {Dialogs} from "@/ui/components/dialogs"

// The studio's services a plugin's editor and its import module share, for the project open when they are made: a
// project closed or replaced while an import runs keeps its own
export namespace PluginServices {
    export const create = (service: StudioService): PluginEditorContext.Services => {
        const {project} = service
        return {
            select: spec => Dialogs.select(spec),
            soundfontReader: async () => {
                const library = await ExternalLib.Soundfont()
                return library.status === "resolved" ? Option.wrap((buffer: ArrayBuffer) => library.value(buffer)) : Option.None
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
