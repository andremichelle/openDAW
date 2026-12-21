# Quick Recorder

**Status (2026-12-11):** done, all four phases on next-release (50b25a77b, 2026-12-08). All four places checked in Chrome.

## Goal

Record a sound in a few clicks and use it at once: on an empty Playfield slot, in a sampler plugin like Nano, or as a sketch that only lands in the sample library. Every recording is a local sample filed under `Recordings`.

## The dialog

One small dialog, `RecordSampleDialog.open(service): Promise<Option<Sample>>`, none when cancelled.

1. Input: a dropdown of the inputs (the default first, named by the browser) and a Mono / Stereo dropdown. Opening the dialog opens the input stream, so the browser asks for the microphone once and the device names fill in. The choice is kept for the session, an input that is gone falls back to the default.
2. Meter: a `HorizontalPeakMeter` fed by a meter worklet on the recorder's input, live from the moment the dialog opens, before and during recording.
3. Record / Stop: one button, plus the elapsed time and a live level history in the display. Record again replaces the take.
4. After Stop: the take's waveform. Its two edges carry a small tab in their middle, dragged to cut silence off both ends, the cut parts darken. Zoom as in the sample editor: the wheel zooms at the pointer, a sideways scroll moves, and −, + and Fit buttons. A Play button auditions the kept part.
5. Record, Play and the time sit above the waveform. Below it: −, + and Fit, then two checkboxes, remembered for the session and off by default. Normalize sets the peak of the kept part to -1 dB (the sample editor's normalize default), it changes the display, Play and Use, never the recorded take, and follows the trim when a drag ends. Auto Fade fades the kept part in and out over 1 ms for Play and Use. Buttons are plain dim gray text without a frame (DESIGN.md 11.2), the dropdowns use the dialog's font size (DESIGN.md 3.8).
6. Use and Cancel. Use trims, stores the sample, files it, resolves with it. Cancel and Escape drop the take.

Storing: `sampleService.importRecording(uuid, audio, 0, name)` (tempo 0, no detection), name `Recording 2026-12-05 14.32.07`, then `ResourceStructures.place(structure, ["Recordings"], [uuid])` on `SampleStorage.get().structure`, then `StorageUpdated`. No recording is tracked with `project.trackUserCreatedSample`: every recording is a library item under Recordings, so removing it from a slot or an undo never deletes it from storage. A plugin frame asks for the dialog only with user activation, one dialog at a time.

## Shared parts

1. `SampleRecorder` moves from `ui/pages/sample-editor/` to `ui/recording/`, the sample editor imports it from there, its behaviour stays identical.
2. Trim and normalize are pure functions on `AudioData`, tested on their own.

## Where it opens

1. Empty Playfield slot: a third button with `IconSymbol.Microphone` between Browse sample and Choose instrument, tooltip "Record sample". `SampleSelector.record()` opens the dialog and hands the sample to the slot like a browsed file, so `PlayfieldPads.create` makes the Nano pad in one `editing.modify`. One undo step removes it.
2. Plugins: every sample menu of the studio (`SampleSelector.createMenuItems`, so `ui.sampleTarget`, `ui.sampleDropZone`, the script device) starts with "Record Sample...". In a frame the menu sends the new `record` action of `sample-target` and the studio opens the dialog. No new plugin API. Nano's sample menu moves from the waveform to its whole display, so it opens on an empty Nano too.
3. Quick sketch: a microphone button in the sample browser's header, to the right of the search field (`ResourceBrowser.tsx`, samples only, the soundfont browser gets none). It opens the dialog with no target, Use only stores and files the sample, the browser switches to the local samples with `Recordings` open.

## Phases

1. ~~Dialog with trim, normalize and filing, `SampleRecorder` moved.~~
2. ~~Empty Playfield slot button with the Nano pad.~~
3. ~~"Record Sample..." in every sample menu, on the page and in a frame.~~
4. ~~Microphone button in the sample browser header.~~
