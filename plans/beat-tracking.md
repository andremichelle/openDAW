# Beat tracking: tempo map and live beat match

**Status (2026-12-29):** plan only, nothing implemented. No model has been run on real songs yet.

## Goal

1. **Tempo map.** Right click an audio region, "Create Tempo Map...". The project follows the song: bar lines sit on its
   bars, the metronome clicks on its beats. The song itself is not stretched.
2. **Live beat match.** The Match Tempo screen can listen to an audio input and do the tapping. Tapping stays and works
   as today.

Both features use the same network and the same code that turns its output into beats.

## Rules

1. Existing projects and the tapping in Match Tempo behave exactly as before.
2. Applying a tempo map is one undo step.
3. No audio leaves the browser. The model is downloaded once, like the stem separation model.
4. When the result is uncertain, the user sees that before anything changes in the project.

## The network

"Beat This!" by JKU Linz, [code and weights](https://github.com/CPJKU/beat_this) under MIT,
[paper](https://arxiv.org/abs/2407.21658). It reads a spectrogram and answers, 50 times per second, how likely a beat and
a downbeat (first beat of a bar) are.

| Published score (GTZAN, mixed genres) | Beats | Downbeats | Size |
|---|---|---|---|
| Beat This!, large | 89.1% | 78.3% | 78 MB |
| **Beat This!, small** | 88.8% | 77.2% | 8.1 MB |
| Beat This! Live, large (needs no future audio) | 86.7% | 74.1% | to check |
| BeatNet, live | 75.4% | 46.5% | 1.6 MB |

We start with the small one. Pop, dance and ballroom music score far higher than this average, classical far lower.

A beat counts as correct within 70 ms. That is not precise enough for a DAW, so finding the exact time of each beat is
our own work (phase 2).

### One model for live, too

"Beat This!" needs future audio, so it cannot answer for the current moment. Match Tempo does not need that. It needs the
tempo and the position of the beat grid, and both can be calculated from beats that are a second old:

1. Keep the last 30 seconds of the input.
2. Run the network on them about once per second.
3. Ignore the newest part, where the network lacks future audio.
4. Lay a steady grid through the found beats and continue it to now.

This would save a second model and a streaming version of the network, which the authors of
[Beat This! Live](https://github.com/CPJKU/beat_this_live) have not built either. Phase 0 decides whether it holds. If
not, Beat This! Live takes its place in phase 4 and the rest of the plan stays.

## Phases

Each phase ends with something to look at or listen to.

### 0. Measure first

No studio code. A Python script outside the repository runs the original models.

1. **Exact test material.** Render openDAW projects with known tempo: steady, slow drift, tempo jump, 3/4, long intro
   without drums. The true beat times are known to the sample.
2. **Real songs.** 5 to 10 songs from André. Output: each song with a click on the found beats.
3. **Live.** Feed the same files as if they arrived in real time, once with the rolling 30 seconds, once with Beat This!
   Live. Note how long the first correct tempo takes and how far the grid is off.
4. **Browser speed.** Export the small model to ONNX and time one 30 second run with `wasm` in onnxruntime-web, on a fast
   and a slow machine.

Results go into this file.

**Go on if:**
- the steady renders have every beat, after phase 2's correction within 10 ms
- one run takes clearly less than the one second between two runs
- the clicks on the real songs sound right to André

### 1. Beats of a file

A new task `beat-tracking` in `lib-inference`, next to `tempo-detection`.

1. **Model.** ONNX export of the small model, static input of 1500 frames (30 seconds) by 128 bands. Conversion in
   `scripts/download-inference-models.sh`, file on `assets.opendaw.studio`, with license and attribution beside it.
2. **Spectrogram.** Must match the original exactly: mono as the mean of both channels, 22050 Hz, window 1024, step 441,
   128 mel bands (Slaney) from 30 to 11000 Hz, `log1p(1000 * x)`.
3. **Long files.** Windows of 1500 frames that overlap by 6 frames on each side, joined as in the original.
4. **Output.** The two curves (beat, downbeat), not only the picked beats. Phases 2 and 4 need the curves.

`wasm` only at first. The [existing browser export](https://huggingface.co/musetric/beat-this-onnx) reports wrong results
with WebGPU on some mobile GPUs.

**Test:** spectrogram and beats against stored results of the Python original.

### 2. From beats to a tempo map

Pure functions without UI or project access, so everything here is unit tested.

1. **Exact beat times.** The network answers in steps of 20 ms. Read the peak between two steps from the curve, then move
   the beat to the attack in the audio next to it, found by the transient analysis we already have. A beat without a clear
   attack keeps its place between its neighbours.
2. **Repair.** Fill single missing beats, drop single extra ones, settle on one reading of half or double tempo for the
   whole song.
3. **Bars.** Beats per bar and bar start by majority over the song, so one wrong downbeat does not move a bar line.
4. **As few tempo events as possible.** Find the longest stretches that one constant tempo describes within a few
   milliseconds. A song made to a click ends up with exactly one tempo. If a round value such as 128.00 fits the whole
   song, it is used.
5. **Certainty.** A value for beats and one for bars, from the strength of the curves and the amount of repair.

Each tempo is calculated from the absolute time of its beats, never from the previous tempo, so errors do not add up over
the song.

Tempo events are steps on beats, without ramps. The engine changes tempo only every 80 pulses, and beats always lie on
that raster, so what is written is what is played.

**Test:** the renders of phase 0. Error of every bar line over the full length. The steady song must give one event.

### 3. Create Tempo Map

"Create Tempo Map..." in the context menu of an audio region. Download and progress as in the existing detection.

The dialog shows:
1. The found tempo, or the range from slowest to fastest, and the beats per bar.
2. The waveform with bar and beat lines, and playback with a click on the beats.
3. Corrections: half tempo, double tempo, move the bar start by one beat.
4. A clear note when beats or bars are uncertain.

"Apply" does this in one undo step:
1. Set the region to No Warp, so it plays at its original speed.
2. Move the region so that its first downbeat lies on a bar line. An intro or pickup before it stays audible. If there is
   no room before that bar line, the next one is taken.
3. Replace the tempo events within the region and write the tempo that was valid before at its end, so that the project
   after the region keeps its tempo.
4. Set the time signature within the region if it differs, and restore it at the end.
5. Switch the tempo track on, and widen its displayed range if the song lies outside.

**To take care of:**
- Every No Warp region changes its length in bars when the tempo changes. A region that ends right before another one may
  then overlap it, a known cause of errors. Check all audio tracks in the same transaction and solve overlaps with the
  existing resolver.
- Notes and stretched audio in the region's range follow the new tempo. That is the purpose, but the dialog says so when
  there are any.
- Trimmed and looped regions: only the audible part of the file counts, a loop is analysed once.

**Test:** the engine renders a song plus metronome in node, clicks against the known beats. Undo restores everything.
Overlap cases with neighbours on the same and on other tracks.

### 4. Match Tempo listens

A "Listen" switch and an input selector on the Match Tempo screen.

1. **Input.** Opened without echo cancellation, noise suppression and automatic gain. The existing `RecordingProcessor`
   delivers the samples and the exact time of the first one.
2. **Own inference worker.** Jobs in `lib-inference` wait for each other. A stem separation would stop the listening for
   minutes, so listening gets its own worker, closed when the switch goes off.
3. **Grid.** Fit tempo and beat position through the recent beats, newer ones count more. When the newest beats leave the
   grid steadily (someone moves the pitch fader), forget the old ones and fit again.
4. **Start.** When the tempo is stable, playback starts on a downbeat of the source, like after the fifth tap today.
5. **Follow.** The beat position is corrected by the same small tempo bend that taps use today. The bend logic moves out
   of `TapTempo.tsx` into its own class, tapping and listening both use it.
6. **Break.** Without beats the last tempo simply continues.

New controls next to the existing ones: half, double, and "This is the One" to set the bar start by hand. The notch and the
bpm arrows stay as they are. A tap while listening corrects the beat position.

**Latency.** The input arrives late and the output is heard late. If the round trip of the devices has been measured for
recording, that value is used, otherwise the reported ones. The rest is corrected with the notch.

**To take care of:**
- With a microphone, openDAW hears its own playback and would follow itself. The screen recommends a cable. Phase 4 tests
  how bad it is with speakers.
- If the project has tempo events, they win over the tempo Match Tempo writes, today as well. After phase 3 many projects
  will have them, so the screen must say so and offer to switch the tempo track off.
- Tempo corrections while listening must not fill the undo history.

**Test:** recorded material fed through a fake input: time to the first tempo, beat error over ten minutes, pitch fader
move, break without drums, change of song. Then by ear with a real source.

### 5. Correct single beats

For songs the network gets partly wrong. In the dialog of phase 3: drag a beat line, delete one, add one. The tempo map is
calculated again around it, fixed beats stay fixed.

After phases 3 and 4, because real use shows how often it is needed.

## Not in this plan

1. Stretching the song to the project tempo. The same beats could set its warp markers, a good next step.
2. Automatic tempo maps on import.
3. Listening to another browser tab or application without a cable.
4. Replacing the bpm detection on import or the localhost entry "Detect BPM (AI)...".

## Needs an OK before it is built

1. The model on `assets.opendaw.studio` and the new task in `lib-inference`.
2. A second inference worker for listening.
3. Opening an audio input without an armed track, which `studio-core` does not offer today.
4. The training data: the authors note that some of it is copyrighted and leave it to the user to judge whether that
   matters. Code and weights are MIT.
