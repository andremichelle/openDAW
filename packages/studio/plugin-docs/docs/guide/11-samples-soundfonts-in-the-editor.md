---
title: Samples and Soundfonts in the Editor
group: Guide
order: 11
---

# Samples and Soundfonts in the Editor

A device refers to a sample, a soundfont, a Neural Amp Modeler model, a groove or a sidechain source through a
pointer field of its schema. The pointer type says what it refers to:

| Pointer type     | Refers to                                    | Editor                                               |
|------------------|----------------------------------------------|------------------------------------------------------|
| `AudioFile`      | a sample of the project                      | `ui.sampleDropZone`, `ui.sampleTarget`               |
| `SoundfontFile`  | a soundfont of the project                   | `ui.soundfont`                                       |
| `NeuralAmpModel` | a Neural Amp Modeler model                   | `ui.neuralAmpModel`                                  |
| `Groove`         | one of the project's grooves                 | `ui.grooveEditor`, `factory.grooveMenu`              |
| `SideChain`      | the output of another unit                   | `factory.sidechainButton`                            |

The editor gets the pointer with `context.fields.pointer(path)`. The host's controls do the loading, the storing and
the undo steps.

## Audio files

### The drop zone

`context.ui.sampleDropZone(pointer, entries)` is the house drop zone of an `AudioFile` pointer. It shows the sample's
name and waveform, takes a sample dropped from the browser or a file from the disk, and has a context menu to record
or remove the sample. `entries` adds entries of your own to that menu:

```tsx
export default (context: PluginEditorContext): HTMLElement => {
    const {parameters, fields, ui} = context
    const factory = DefaultFactory.of(context)
    const file = fields.pointer("file")
    return (
        <div className={className}>
            {ui.sampleDropZone(file)}
            {["wet", "dry"].map(name => factory.knob(parameters.number(name)))}
        </div>
    )
}
```

### Your own sample display

`context.ui.sampleTarget(pointer, elements)` gives elements of your own the same behaviour. `drop` takes dropped
samples and files, a click on `browse` opens the studio's sample browser, a right click on `menu` opens the sample
menu (Record Sample... and Remove Sample), and a click on `record` opens the studio's recorder. Only `drop` is
required:

```tsx
const file = fields.pointer("file")
const browseButton: HTMLElement = <div>{factory.icon("AudioFile")}</div>
const recordButton: HTMLElement = <div>{factory.icon("Microphone")}</div>
const display: HTMLElement = <div className="display">{waveform.element}{browseButton}{recordButton}</div>
ui.sampleTarget(file, {drop: display, browse: browseButton, menu: display, record: recordButton})
lifecycle.ownAll(
    ui.tooltip(browseButton, () => "Browse sample"),
    ui.tooltip(recordButton, () => "Record sample")
)
```

### Reading the sample

`context.project.audioFile(pointer)` returns the sample a pointer refers to as a `PluginEditorContext.AudioFile`, or
none. It holds the `name`, and once loaded its `info` (`numFrames` and `sampleRate`) and its `peaks`.
`context.project.audioFileSeconds(pointer)` returns its length in seconds.

`context.project.subscribeAudioFile(pointer, observer)` notifies when the pointer changes and while the sample loads.
The observer gets a `PluginEditorContext.AudioFileState`, narrowed by its `type`:

```tsx
lifecycle.own(project.subscribeAudioFile(file, state => {
    switch (state.type) {
        case "none":
            nameLabel.textContent = "Drop audio here"
            break
        case "file":
        case "loaded":
            nameLabel.textContent = state.name
            break
        case "progress":
            nameLabel.textContent = `Loading... (${Math.round(state.progress * 100.0)}%)`
            break
        case "error":
            nameLabel.textContent = state.reason
            break
    }
    waveform.update()
}))
```

`peaks.paint(context, channel, layout)` draws a channel of the sample into a canvas. A `PluginEditorContext.PeaksLayout`
gives the frames `u0` to `u1` to draw, the pixels `x0` to `x1` and `y0` to `y1` to draw them into, and the levels
`v0` at the bottom and `v1` at the top. `peaks` also tells `numFrames` and `numChannels`:

```tsx
const waveform = factory.canvas(({context: graphics, width, height}) => {
    graphics.clearRect(0, 0, width, height)
    project.audioFile(file).flatMap(audio => audio.peaks).ifSome(peaks => {
        const rowHeight = height / peaks.numChannels
        graphics.fillStyle = theme.color("blue")
        for (let channel = 0; channel < peaks.numChannels; channel++) {
            peaks.paint(graphics, channel, {
                u0: 0, u1: peaks.numFrames, x0: 0, x1: width,
                v0: 1.1, v1: -1.1, y0: rowHeight * channel, y1: rowHeight * (channel + 1)
            })
        }
    })
})
```

`context.project.sampleFrames(pointer)` resolves with the sample's frames as an `AudioData` from lib-dsp
(`sampleRate`, `numberOfFrames`, `numberOfChannels`, `frames`), or none. Use it to analyse or export the audio.

`context.project.previewSample(pointer)` plays the sample in the studio's sample preview, a second call stops it.
`context.project.stopPreview()` stops it. Stop the preview when the editor ends:

```tsx
lifecycle.own({terminate: () => project.stopPreview()})
```

### Samples in your own boxes

A plugin with many samples, such as a sampler with zones, keeps an `AudioFile` pointer in each of its own boxes.

`context.ui.sampleDrop(target, highlight, locate)` takes samples and audio files dropped on an element. `highlight`
gets the CSS class `accept` while a drop is allowed. `locate` gets the drop event and returns what takes the samples
once they are ready, a list of `Sample` from the library. Files from the disk are stored in the library first:

```tsx
lifecycle.own(ui.sampleDrop(element, element, () => samples => {
    if (samples.length === 0 || !context.box.isAttached()) {return}
    context.edit(() => samples.forEach(sample => {
        context.boxes.append("acme.sampler:ZoneBox", zonesField, zone =>
            context.boxes.refer(context.fields.pointer("file", zone), context.project.useSample(sample)))
    }))
}))
```

`context.project.useSample(sample)` returns the uuid of the project's audio file of a library sample, made when the
project has none. Call it inside an edit and refer the pointer to it with `context.boxes.refer`. When a box that used
a sample goes, or its pointer refers to another sample, call `context.boxes.releaseSample(uuid)` inside the same edit.
The project's audio file goes when nothing uses it any more:

```tsx
const replaceSample = (zone: PluginEditorContext.Box, sample: Sample): void => context.edit(() => {
    const pointer = context.fields.pointer("file", zone)
    const before = context.boxes.targetOf(pointer)
    context.boxes.refer(pointer, context.project.useSample(sample))
    if (isDefined(before)) {context.boxes.releaseSample(before)}
})
```

`Sample` is imported as a type from `@opendaw/studio-adapters`.

`context.ui.sampleSource(element, pointer)` lets the user drag the sample a pointer refers to from an element, as from
the sample browser: onto a track or into another sampler. `pointer` is read when the drag starts and may return
`undefined`.

### Recording

`context.ui.recordSample()` opens the studio's recorder. It resolves with the saved recording, or none when the user
cancelled. Call it from a click. In a frame it needs a user gesture, and an import module cannot call it:

```tsx
const record = async (): Promise<void> => {
    const recorded = await ui.recordSample()
    recorded.ifSome(sample => replaceSample(selectedZone(), sample))
}
```

### Importing audio from files

`context.services` stores audio in the user's sample library:

- `services.importFiles(files)` stores audio files as samples, with a progress dialog. Files that cannot be read are
  reported and left out.
- `services.importSample(name, buffer)` stores one audio file without tempo detection, kept as made by its user.
- `services.fileSamples(folder, samples)` files library samples under a folder path, such as
  `["My Sampler", "Piano"]`.

`services.openFiles(options)` opens the studio's file picker, also in a frame. It resolves with the chosen files and
rejects with an AbortError when the user cancels. `options.types` lists `PluginEditorContext.FileType` entries, each a
`description` and the extensions it accepts by MIME type. `multiple` allows several files:

```tsx
const WavFiles = {types: [{description: "WAV file", accept: {"audio/wav": [".wav"]}}], multiple: true} as const

const browse = (): void => {
    context.services.openFiles(WavFiles)
        .then(files => context.services.importFiles(files))
        .then(samples => addZones(samples), (error: unknown) => {
            if (!Errors.isAbort(error)) {ui.notify(`Could not import: ${String(error)}`, "Warning")}
        })
}
```

`services.saveFile(buffer, options)` saves bytes to a file the user chooses. It resolves with the file's name and
rejects with an AbortError when cancelled. `suggestedName` and `types` set up the picker.

Both pickers need a user gesture in a frame. Call them from a click or a menu entry's action. A cancelled picker is
the expected case, report every other error.

### The sample library menu

`context.ui.libraryMenu(pointer, path, options)` returns a menu entry with the samples of a folder of the openDAW
sample library, choosing one loads it into the pointer. It works for stock plugins only. In an installed plugin its
submenu shows "Not available".

## Soundfonts

`context.ui.soundfont(file, presetIndex)` is the studio's control of a `SoundfontFile` pointer and an integer field
holding the index of the preset. It chooses a soundfont from the library or imports one, and steps through its
presets. A soundfont player's whole editor can be this one control:

```tsx
import type {PluginEditorContext} from "@opendaw/studio-adapters"

export default ({ui, fields}: PluginEditorContext): HTMLElement =>
    ui.soundfont(fields.pointer("file"), fields.number("presetIndex"))
```

Each pointer can have one such control.

A plugin that turns a soundfont into boxes of its own (zones of a sampler) reads it as a `SoundfontBank.Bank`:

- `services.readSoundfont(buffer)` reads a soundfont's bytes. It resolves with the bank, with none when the reader
  cannot be loaded, and rejects when the bytes are no soundfont it can read.
- `services.soundfontReader()` returns the reader function itself. It works on the studio's page only (stock
  plugins), in a frame use `readSoundfont`.

A soundfont the user drops on the device or picks in the browser goes to the plugin's import module. See
[The Import Module](./12-import.md).

## Neural Amp Modeler models

`context.ui.neuralAmpModel(pointer)` is the studio's control of a `NeuralAmpModel` pointer. It browses TONE3000 or
the hard drive and steps through the models of a pack. Each pointer can have one such control:

```tsx
export default (context: PluginEditorContext): HTMLElement => (
    <div className={className}>
        {context.ui.neuralAmpModel(context.fields.pointer("model"))}
        {DefaultFactory.of(context).knob(context.parameters.number("gain"))}
    </div>
)
```

## Grooves

A `Groove` pointer refers to one of the project's grooves, which shift and accent the steps of a sequencer.

- `context.ui.grooveEditor(pointer)` is the studio's full groove editor: choosing the groove and its settings. It
  draws itself again when the groove changes. Each pointer can have one.
- `factory.grooveMenu(pointer, observe)` is a value label showing the groove's name with a menu choosing it.
  `pointer` is a provider, read again when `observe` notifies, so one menu can follow the pattern being edited.
- `factory.grooveButton(pointer, label, options)` is a button of your own label opening the same menu, with the
  groove's name as its tooltip.
- `context.ui.grooveEntries(pointer)` returns that menu's entries (go to the groove, none, every groove, new) for a
  menu of your own. `context.ui.grooveName(pointer)` and `context.project.grooveName(pointer)` return the groove's
  name, "None" without one.

```tsx
const grooveOf = (index: int): PluginEditorContext.Pointer => fields.pointer(`patterns.${index}.groove`)
const groove = factory.grooveMenu(() => grooveOf(state.edited), observe)
const zeitgeist = <div className={className}>{ui.grooveEditor(fields.pointer("groove"))}</div>
```

## Sidechain

A `SideChain` pointer chooses the output of another unit that the device listens to. The DSP binds it with
`bind_sidechain` (see [The DSP](./06-dsp.md)).

- `factory.sidechainButton(pointer)` is the house menu choosing the source, with Remove Sidechain while one is chosen.
- `context.ui.sidechainEntries(pointer, select)` returns the sources as menu entries for a menu of your own. Choosing
  one refers the pointer to it and runs `select` in the same edit.
- `context.project.sidechainLabel(pointer)` returns the name of the chosen output, none when it listens to nothing.

```tsx
const sideChain = fields.pointer("side-chain")
const source = fields.string("source")
const label = (): string => source.getValue() === "external"
    ? project.sidechainLabel(sideChain).unwrapOrElse("External") : "Internal"
const menu = factory.menuButton(sourceLabel, () => [
    {label: "Internal", checked: source.getValue() === "internal", action: () => context.edit(() => source.setValue("internal"))},
    ...ui.sidechainEntries(sideChain, () => source.setValue("external"))
])
lifecycle.ownAll(
    source.catchupAndSubscribe(() => sourceLabel.textContent = label()),
    sideChain.catchupAndSubscribe(() => sourceLabel.textContent = label())
)
```

## Editor workers

Decoding or analysing large files belongs off the page. `context.wasmWorker(file)` runs one of the plugin's
`editorWorkers` in a worker of its own. See [Workers](./09-workers.md).
