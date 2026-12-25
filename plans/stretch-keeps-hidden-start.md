# Turning stretch on keeps the audio hidden before a region's start

**Status (2026-12-23):** done on `okejminja/stretch-keeps-hidden-start`.

## Problem

An 8 s file at 120 bpm in a project at 120 bpm is four bars. Trimming the start of its region by one bar while it is not stretched sets `waveformOffset` to 2 and hides two seconds, which dragging the start back shows and plays again. After stretch was turned on, the same drag showed the waveform of the hidden bar and played silence.

`AudioContentModifier.adoptWarpMarkers` seeded the markers (0 → 0 s) and (11520 → 6 s) and left `waveformOffset` at 2, so the hidden seconds lay before the first marker. The renderer extrapolates before the first marker, the engine plays nothing outside the markers. A region trimmed while it was already stretched did not have the problem, because `moveContentStart` shifts the markers and leaves the first one at a negative position.

A stretched region whose start is hidden by `loopOffset`, as after a cut, reached the same state when it was switched to not stretched and back.

## Design

1. With a positive `waveformOffset`, the seeded markers cover the hidden start too and the offset becomes 0. In the example: (−3840 → 0 s) and (11520 → 8 s). Position 0 still maps to second 2.
2. The first marker is the start of the file, second 0, on the nearest whole pulse, because positions are int32. An offset that is not on a whole pulse moves the region's start by half a pulse at most (0.26 ms at 120 bpm). Round trips do not add up, the start stays within one pulse. Keeping the rest of the offset in the marker's `seconds` was exact, but `waveformOffset` is float32, so at most tempos dragging the start back skipped the first pulse or faded in the file's onset.
3. The sizing does not change: the span is still computed from the audio after the offset. A zero or negative offset is seeded as before.
4. `toNotStretched` reads the file second at content position 0 from the markers, takes it off the length and puts it into `waveformOffset`, for clips as well as regions. A region whose start lies past the end of its audio keeps the length it got before.
5. The engine fades a region in over 20 ms when it starts inside its file. It looked at `waveform_offset` and `loop_offset` only, and now also at the file second the markers give for the region's start.

Out of scope: projects saved with stretch on and `waveformOffset > 0` keep their markers and still play silence there. A region with a `loopOffset` still comes out of `toNotStretched` longer than its remaining audio by that offset.

## What changes besides the fix

- The audio editor shows a waveform offset of 0 after stretch is turned on, and the first warp marker sits before the region's start.
- Time stretch, slowed down, left a gap at the end of the first transient segment when the region started inside that segment (about 150 ms in a project at 90 bpm), because the engine placed the transient before the first marker at position 0. The markers now cover it and the segment is filled like any other.
- A region trimmed while it was stretched used to come out of `toNotStretched` longer than its audio by the trimmed part, and started without the 20 ms fade.

## Acceptance

`AudioContentModifier.warp.test.ts`:

1. The example for all three stretch modes: the region starts at file second 2, and at second 0 after `moveContentStart(-Bar)`.
2. Two round trips between stretched and not stretched keep start, length and hidden audio, for a region and for a clip.
3. A beat trimmed and dragged back at 110, 124, 140 and 174 bpm starts at second 0 on position 0.
4. A start hidden by `loopOffset`, looped content, offsets of zero, below one pulse, off a whole pulse and negative, a sample without a tempo, a neighbour that limits the length, and one undo.

The existing test "uses the sample's tempo even when the region no longer matches its audio" now expects the last marker at the end of the file instead of at the remaining seconds. Its position is the same.

`audio_region_player.rs`: a start hidden by a negative first marker fades in like one hidden by the offset, in all three modes, and a warped region that starts at the file's start keeps its onset.
