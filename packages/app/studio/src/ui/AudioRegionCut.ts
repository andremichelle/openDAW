import {clamp, Errors, Option, Procedure, RuntimeNotifier, UUID} from "@opendaw/lib-std"
import {AudioSplice, TempoMap, WavFile} from "@opendaw/lib-dsp"
import {Promises} from "@opendaw/lib-runtime"
import {AudioFileBoxAdapter, AudioRegionBoxAdapter, Sample} from "@opendaw/studio-adapters"
import {AudioReversals} from "@/service/AudioReversals"
import {StudioService} from "@/service/StudioService"
import {DragAudioPart} from "@/ui/AnyDragData"
import {PluginProjectQueries} from "@/ui/plugins/PluginProjectQueries"

export namespace AudioRegionCut {
    export const dataOf = (region: AudioRegionBoxAdapter, tempoMap: TempoMap): Option<DragAudioPart> =>
        region.optFile.map(({box: file, startInSeconds, endInSeconds}) => {
            const seconds = endInSeconds - startInSeconds
            const {from, to} = AudioReversals.sourceRange(region, tempoMap)
            const start = clamp(from / seconds, 0.0, 1.0)
            const end = clamp(to / seconds, 0.0, 1.0)
            return start < end
                ? {type: "audio-part", file, start, end}
                : {type: "audio-part", file, start: 0.0, end: 1.0}
        })

    const sampleOf = async (service: StudioService, {file, start, end}: DragAudioPart): Promise<Sample> => {
        const {project, sampleService} = service
        if (start <= 0.0 && end >= 1.0) {return PluginProjectQueries.dragSample(project, file).sample}
        const adapter = project.boxAdapters.adapterFor(file, AudioFileBoxAdapter)
        const audio = await adapter.audioData
        const from = Math.round(start * audio.numberOfFrames)
        const to = Math.max(Math.round(end * audio.numberOfFrames), from + 1)
        const arrayBuffer = WavFile.encodeFloats(AudioSplice.slice(audio, from, to))
        const sample = await sampleService.importFile({name: `${adapter.fileName} (cut)`, arrayBuffer, bpm: 0})
        project.trackUserCreatedSample(UUID.parse(sample.uuid))
        return sample
    }

    export const withSample = async (service: StudioService, part: DragAudioPart,
                                     place: Procedure<Sample>): Promise<void> => {
        const {project} = service
        const {status, value: sample, error} = await Promises.tryCatch(sampleOf(service, part))
        if (status === "rejected") {
            if (Errors.isAbort(error)) {return}
            console.warn(error)
            RuntimeNotifier.notify({message: "Could not cut the sample.", icon: "Warning"})
            return
        }
        if (service.hasProfile && service.project === project) {place(sample)}
    }
}
