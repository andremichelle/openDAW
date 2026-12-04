import {DefaultObservableValue, Errors, isDefined, Option, Optional, panic, RuntimeNotifier} from "@opendaw/lib-std"
import {Files} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {SamplerBoxes} from "./SamplerBoxes"
import {SamplerImport} from "./SamplerImport"
import {SamplerSoundfontExport} from "./SamplerSoundfontExport"
import {SamplerText} from "./SamplerText"

// Saves a Sampler as a soundfont (.sf2)
export namespace SamplerExporter {
    const Types: Array<FilePickerAcceptType> = [{description: "Soundfont", accept: {"application/octet-stream": [".sf2"]}}]

    const stem = (name: string): string => name.replace(/\.[A-Za-z0-9]+$/, "")

    export const save = async (context: PluginEditorContext): Promise<void> => {
        const {project} = context
        const {instrument, files, skipped} = SamplerSoundfontExport.describe(SamplerBoxes.accessOf(context))
        if (instrument.zones.length === 0) {
            await RuntimeNotifier.info({headline: "Nothing to Export", message: "This Sampler has no sample zones."})
            return
        }
        const progress = new DefaultObservableValue(0.0)
        const dialog = RuntimeNotifier.progress({headline: "Exporting Soundfont", message: "", progress})
        const samples: Array<Optional<SamplerImport.Sample>> = []
        const clipped = {count: 0}
        for (const [index, file] of files.entries()) {
            progress.setValue(index / files.length)
            const fileName = project.audioFile(file).mapOr(({name}) => name, "")
            dialog.message = fileName
            const optAudio = await project.sampleFrames(file).then(audio => audio, () => Option.None)
            if (optAudio.isEmpty()) {
                samples.push(undefined)
                continue
            }
            const audio = optAudio.unwrap()
            const channels = audio.frames.slice(0, 2).map(frames => {
                const quantized = SamplerSoundfontExport.quantize(frames)
                clipped.count += quantized.clipped
                return quantized.frames
            })
            samples.push({name: stem(fileName), sampleRate: audio.sampleRate, channels})
        }
        dialog.terminate()
        const missing = samples.filter(sample => !isDefined(sample)).length
        const notes: Array<string> = []
        const {count} = SamplerText
        if (clipped.count > 0) {notes.push(`${count(clipped.count, "frame is", "frames are")} louder than full scale and will be clipped, a soundfont stores 16 bit.`)}
        if (missing > 0) {notes.push(`${missing} of ${count(samples.length, "sample", "samples")} could not be loaded, ${missing === 1 ? "its" : "their"} sample zones are left out.`)}
        if (skipped > 0) {notes.push(`${count(skipped, "sample zone is", "sample zones are")} left out, a soundfont has no round robins and no release triggers.`)}
        const buffer = SamplerSoundfontExport.encode(instrument, samples)
        const approved = await RuntimeNotifier.approve({
            headline: "Export Soundfont",
            message: [`'${instrument.name}' with ${count(samples.length - missing, "sample", "samples")}.`, ...notes].join("\n\n"),
            approveText: "Save"
        })
        if (!approved) {return}
        await Files.save(buffer, {suggestedName: `${instrument.name}.sf2`, types: Types})
            .then(() => undefined, (error: unknown) => Errors.isAbort(error) ? undefined : panic(String(error)))
    }
}
