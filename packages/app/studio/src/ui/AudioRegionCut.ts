import {Errors, Procedure, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {AudioSplice, WavFile} from "@opendaw/lib-dsp"
import {Promises} from "@opendaw/lib-runtime"
import {AudioFileBoxAdapter, Sample} from "@opendaw/studio-adapters"
import {StudioService} from "@/service/StudioService"
import {AudioRegionDrop} from "@/ui/AudioRegionDrop"
import {PluginProjectQueries} from "@/ui/plugins/PluginProjectQueries"

export namespace AudioRegionCut {
    export const isWhole = ({start, end}: AudioRegionDrop.Clip): boolean => start <= 0.0 && end >= 1.0

    const sampleOf = async (service: StudioService, clip: AudioRegionDrop.Clip): Promise<Sample> => {
        const {project, sampleService} = service
        const file = project.boxAdapters.adapterFor(clip.file, AudioFileBoxAdapter)
        if (isWhole(clip)) {return PluginProjectQueries.dragSample(project, clip.file).sample}
        const audio = await file.audioData
        const from = Math.round(clip.start * audio.numberOfFrames)
        const to = Math.max(Math.round(clip.end * audio.numberOfFrames), from + 1)
        const arrayBuffer = WavFile.encodeFloats(AudioSplice.slice(audio, from, to))
        const sample = await sampleService.importFile({name: `${file.fileName} (cut)`, arrayBuffer, bpm: 0})
        project.trackUserCreatedSample(UUID.parse(sample.uuid))
        return sample
    }

    // the part of the file the clip covers as a sample of its own, the whole file stays the sample it is
    export const withSample = async (service: StudioService, clip: AudioRegionDrop.Clip,
                                     place: Procedure<Sample>): Promise<void> => {
        const {project} = service
        const {status, value: sample, error} = await Promises.tryCatch(sampleOf(service, clip))
        if (status === "rejected") {
            if (Errors.isAbort(error)) {return}
            console.warn(error)
            RuntimeNotifier.notify({message: "Could not cut the sample.", icon: "Warning"})
            return
        }
        if (service.hasProfile && service.project === project) {place(sample)}
    }
}
