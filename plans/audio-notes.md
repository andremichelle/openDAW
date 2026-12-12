# Audio Notes

Per-note pitch editing of an audio region, in the manner of a note-based pitch editor. A region in the
Signalsmith play mode carries a list of notes. Each note is a span of the source file with its own pitch offset.

## Design

1. **Schema**
    1. `AudioNoteBox`: `owner` (pointer, `Pointers.AudioNotes`), `position` and `duration` in seconds of the
       source file, `pitch` in semitones (-24 to 24), `detected` as a fractional MIDI note (0 when unknown).
    2. `AudioSignalsmithBox` gets field 3 `notes`, a hub accepting `Pointers.AudioNotes`.
    3. `Pointers.AudioNotes` is appended as the last enum member.
    4. Positions are file seconds, not timeline units, so a note stays on its audio when warp markers move.
2. **Engine** (`crates/engine`)
    1. `SignalsmithConfig` holds the notes sorted by start. `semitones_at(seconds)` returns the region transpose
       plus the pitch of the note at that source position, ramped over 10 ms at both note edges.
    2. `play_signalsmith` asks for the pitch once per render block and passes it to the stretcher.
    3. A region without notes takes the old code path, its output is unchanged.
    4. The region observes the notes hub and every note box and rebuilds its config on a change.
3. **Adapters**
    1. `AudioNoteBoxAdapter` exposes the fields and notifies its owning `AudioSignalsmithBoxAdapter`.
    2. `AudioSignalsmithBoxAdapter.notes` lists the notes, `clone()` copies them.
4. **Detection** (`AudioNoteDetection.detect`)
    1. Normalised autocorrelation on a copy decimated to about 12 kHz, frame 512, hop 128, 70 to 1000 Hz.
    2. A note ends on an unvoiced frame or when the pitch drifts more than 0.8 semitones. Notes shorter than
       6 frames are dropped.
    3. Monophonic, first channel only, runs on the calling thread.
5. **Editor** (`AudioNoteEditor`, a lane between the warp markers and the waveform)
    1. The lane is a piano roll. A note sits at the pitch it plays, detected pitch plus offset, and its label
       names that pitch. The lane shows the range of its notes plus three semitones on each side, at least an
       octave, with a line per semitone. A note without a detected pitch sits relative to the average of the
       detected ones. The range holds still during a drag.
    2. Double-click empty space creates a note of one snap interval, double-click a note deletes it.
    3. Drag a note vertically to set its pitch in semitones (Shift for free).
    4. Drag a note sideways to move its audio in time. The drag puts warp markers on both note edges and on
       the nearest note edge or warp marker on either side, then shifts the two edge markers. The audio between
       stretches or shrinks, the note itself keeps its length. A move takes at most 75% of a neighbour.
    5. Drag either end of a note to correct where the note begins or ends. This moves no audio. A note stops
       at its neighbours.
    6. Context menu: "Detect notes" replaces the notes with the detected ones, "Correct pitch" sets every
       detected note to its nearest semitone.
    7. Each action is one undo step.

## Plan

1. Schema, pointer type, generated registry and `all-boxes.od`.
2. Engine: read the notes, vary the pitch per block, observe edits.
3. Adapters.
4. Notes lane with create, delete and pitch drag.
5. Detection and the "Detect notes" action.
6. "Correct pitch".
7. Resize, and move through warp markers.

## Acceptance test

1. Automated
    1. `crates/engine`: a note shifts only its own span, a note with pitch 0 changes no sample.
    2. `signalsmith-audio-notes.test.ts`: a 440 Hz sine with a +2 st note over second 1 to 2, built through the
       box graph and rendered by the WASM engine, measures 440 Hz before and after the note and 494 Hz inside.
    3. `AudioNoteDetection.test.ts`: two notes around a gap, a pitch step without a gap, silence.
2. By hand in the studio
    1. Drop an audio file, open the region, choose the Signalsmith stretch mode.
    2. "Detect notes" on a monophonic melody shows one bar per note with its note name.
    3. "Correct pitch" gives out-of-tune notes a non-zero offset and leaves in-tune notes at 0.
    4. Drag a note up, sideways and at its ends, undo each with one step. A sideways drag moves the
       waveform under the note and adds warp markers, a vertical drag adds none.
    5. Play back and listen for the shifted notes.

## Known limits

1. Timeline clips do not observe note edits while they play.
2. Switching the play mode away from Signalsmith and back drops the notes.
3. No formant correction, large shifts change the timbre.
4. Detection is monophonic, can place a note start up to about 57 ms late and blocks the UI on long files.
5. A resized note keeps the detected pitch of its old span.
6. Notes have no selection, no Delete key, no grid snapping when moved and no resize cursor.
7. A moved note leaves its warp markers behind, they are not removed when the note is deleted.
