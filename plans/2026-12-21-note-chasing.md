# Design: Note chasing (play a note that started before the playhead)

Code references are to `main` at `055ec2caa`.

## Intent

A note sounds only when its start falls inside a rendered block. Put the playhead inside a long note and
press play, and the note stays silent until the next note starts. The same happens on a seek during
playback and on a loop wrap whose loop start sits inside a note.

Every major DAW can play such a note from the playhead: "Chase MIDI Notes" in Ableton Live, "Chase" in
Logic Pro, "Chase Events" in Cubase, "Play truncated notes on transport" in FL Studio. Users coming from
those tools read the silence as a bug. This plan adds the same behaviour to the engine, modelled on
Ableton Live.

## Current behaviour

- `crates/engine-env/src/note_sequencer.rs:327` (`process_collection`) starts a plain note only when
  `local_from <= note.position && note.position < local_to`. `play_grooved` has the same gate at `:492`.
- Both functions already iterate back by `notes.max_duration()` (`:303`, `:482`), but only ratchet notes
  (`play_count > 1`) use the look-back.
- `process_notes` (`:130`) releases every held note when a block is not reading or is discontinuous, so a
  note held across a jump is cut, and nothing starts it again.
- `crates/transport/src/transport.rs`: `seek` (`:160`) and `stop(true)` (`:150`) set `leap`, and the loop
  wrap (`:347`) and marker jumps raise `discontinuous`. `play()` (`:129`) only sets `playing`, so the first
  block after a play from pause is not flagged.

## Reference behaviour (Ableton Live with Chase MIDI Notes on)

1. On by default, with a toggle in the Options menu. The Live 12 manual: "To ensure that MIDI notes play
   even if playback starts after the beginning of a note, Live will chase MIDI notes by default."
2. Playback started inside a note plays it from the playhead to its end.
3. With the arrangement loop on and the loop start inside a long note, the note sounds again on every
   wrap. Users report this as an unwanted retrigger that stops when chasing is turned off.
4. A jump during playback chases. No source states it outright: the manual puts the chase sentence right
   after a scrub click that "will make clip playback jump to that point", and a loop wrap (point 3) is a
   jump during playback that chases.
5. A note that starts before the clip's left edge is not chased, and neither is a note left in the first
   half of a split clip: "Live's note chase doesn't work with notes outside of the clip's boundaries."
   This comes from a forum reply (siliconarc, 20 July 2018), not from the manual. Pro Tools and Cubase
   document similar rules of their own; see `plans/2026-12-21-note-chasing-daw-comparison.md`.
6. No source says whether Live chases a note that rings on past the end of its clip or loop pass. Logic
   documents the general principle for its cycle jump: it "sends the same messages as it would if you were
   starting playback at that position".

Sources:

- [Live 12 manual, Arrangement View](https://www.ableton.com/en/manual/arrangement-view/)
- [Live 12 manual, Clip View](https://ableton.com/en/live-manual/12/clip-view/)
- [Forum: Unwanted retrigger of sustaining note on the second bar](https://forum.ableton.com/viewtopic.php?t=230892)
- [Forum: Please explain Note Chasing to me](https://forum.ableton.com/viewtopic.php?t=231166)
- [Forum: Truncated notes](https://forum.ableton.com/viewtopic.php?t=246753)
- [Forum: Chase midi note not working](https://forum.ableton.com/viewtopic.php?t=251456)

## Goals

1. **Chase points.** A reading block (`TRANSPORTING | PLAYING`) is a chase point when the block before it
   did not read (play from stop or from pause) or when it is discontinuous (seek during playback, loop wrap,
   marker jump). No other block chases.
2. **Which notes.** At a chase point the engine starts every plain note (`play_count == 1`) that playing
   through from the start of the track would have sounding there. That covers a note from an earlier
   loop pass, or from a region that has already ended, while it still rings. A note is chased when all of
   these hold:
   - it passes `plays(...)` with the same arguments its normal start would use, so chance and play-one
     groups decide exactly as if the note had started on time;
   - it starts inside the audible part of its own pass (`audible.0 <= note.position < audible.1`), so a
     note before a region's left edge, or past the loop end, stays silent, as it does when playing through;
   - in a grooved region, its grooved start lies inside the region, for the same reason;
   - it starts before the chase point;
   - it still sounds at the chase point: its end, capped by `end` when truncation is on, lies after the
     chase point. With truncation on, no note rings past its pass, so only the current pass chases.
3. **How a chased note sounds.** A `NoteStart` at the chase point, lasting from there to the note's
   original end, with the note's pitch, cent and velocity. It is retained like any other note, so its
   `NoteComplete` arrives at its original end.
4. **Nothing else changes.** Between chase points the output is the same as today: a held note is never
   started twice, notes that start inside a block start as now, and ratchet notes keep their current
   behaviour (they already emit the repeats that fall after the chase point).
5. **Preference.** `playback.chaseNotes`, read live per block like `truncateNotesAtRegionEnd`. With it off,
   the engine output is identical to today's.
6. **Scope.** Timeline regions, straight and grooved, and launched clips, which reach the same
   `process_collection` and `play_grooved` paths. A launched clip chases only notes that start in its
   current pass: the engine does not know when the clip was launched, so it cannot tell which earlier
   passes played.

## Non-goals

- Chasing a note from an earlier pass of a launched clip (Goals, point 6).
- Starting a sample from its middle. Instruments receive a normal note-on, so a sampler plays from its
  attack, as in other DAWs.
- Chasing on clip launch. Only the transport chase points above.
- Audition notes, live input notes, MIDI CC, pitch bend and automation.

## Open question for the maintainer

The default value. AGENTS.md says behaviour that already exists must stay identical, and a default of
`true` changes what every project sounds like on play. This plan proposes `true`, to match the DAWs
above, where Ableton documents chasing as on by default. The alternative is `false` with hosts turning
it on. Riffle, an app built on the SDK, will turn it on either way.

## Design (suggested)

1. In `NoteSequencer`, add a preference cell beside `truncate_at_region_end`, with `set_chase_notes` and
   `bind_chase_preference` built the same way, and a `was_reading: bool` field.
2. In `process_notes`, after the existing release step, compute
   `chase = chase_pref && read && (discontinuous || !self.was_reading)`, then set
   `self.was_reading = read`. Pass `chase` down through `process_grooved` to `process_collection` and
   `play_grooved`. The release step already runs first, so on a seek the held note ends before its chased
   copy starts.
3. In `process_collection`, add a branch after the plain-note branch: when `chase` is set and
   `audible.0 <= note.position && note.position < local_from`, compute the note's end as in the plain
   branch (`note.position + note.duration.min(end - note.position)`) and, if it lies after `local_from`,
   emit and retain a note at `delta + local_from` with the remaining length.
4. In `play_grooved`, add the same branch through its `start` closure, starting at `from` and stopping at
   `note.position + note.duration`. Skip the note when the warped remaining length is zero or less; the
   closure today would emit a note of length 0.
5. At a chase block, `process_notes` also visits the earlier regions of the track
   (`for_each_region(-inf, to)`) and the earlier passes of each region, back by the collection's
   `max_duration()`. It calls `process_collection` for an earlier pass with an empty play window at the
   chase point (`local_from == local_to`), so only the chase branch can fire. `process_grooved` does the
   same over its content passes. A region that ended more than `max_duration()` before the chase point
   yields no pass, so the extra cost is one visit per earlier region, and only at chase blocks.
6. In a later pass within the same block, or a straight region that begins mid-block, `local_from`
   equals `audible.0`, so no note meets the rule. A grooved region needs one more check: a groove can
   move a note before the region's start (an offset groove with negative ticks) or past its end, where
   it never sounds when playing through. `play_grooved` chases a note only when its grooved start lies
   inside the region. For a launched clip that span starts at the clip's current pass.
7. Plumb the preference the way `truncateNotesAtRegionEnd` is plumbed (TS side added in `830d59440`, the
   engine export in `2027edaa7`):
   - `packages/studio/adapters/src/engine/EnginePreferencesSchema.ts`: field and default. Check how a
     stored `playback` object without the new key loads; the object's `.default(...)` only covers a
     missing object.
   - `packages/app/studio/src/ui/pages/PreferencesPageLabels.ts`: label.
   - `packages/studio/core-wasm/src/engine-exports.ts` and `packages/studio/core-wasm/src/processor.ts`:
     export and subscription.
   - `crates/engine/src/lib.rs`: the cell and `extern "C"` setter, beside `:1729` and `:3767`.
   - `crates/engine/src/audio_unit/wiring.rs`: bind the cell at the three sites that bind the truncate
     cell (`:402`, `:821`, `:1182`).
   - `packages/studio/core-wasm/src/offline-worker.ts`: an offline render has no preferences channel, so
     `OfflineEngineRenderer` passes the `playback` settings in the initialize config and the worker sets
     both cells once. Before this, an export always chased and never cut notes at the region end.
8. Check that the engine calls `process_notes` on at least one non-reading block between a pause and the
   next play. The existing release on `!read` suggests it does. If some path skips it, `was_reading`
   stays `true` and a play from pause will not chase. Do not set `leap` in `Transport::play()` instead:
   it would also re-resolve markers on every play.

## Tests

Rust, in `crates/engine-env/tests/note_sequencer.rs` and `note_sequencer_grooved_clips.rs`:

1. Play from stop with the playhead inside a note: one `NoteStart` at the block start, lasting the
   remaining length, and its `NoteComplete` at the original end.
2. Pause, then play inside a note with no discontinuous flag: chased.
3. Seek during playback into a note: the held note completes at the block start, then the chased note
   starts, in that order.
4. Continuous blocks after a chase: no second `NoteStart` for the same note.
5. A note that starts exactly at the chase point starts once. A note that ends exactly there is not
   chased.
6. Truncation on: the remaining length is capped at the cycle or region end, and a note whose capped end
   lies at or before the chase point is not chased.
7. A region whose left edge is trimmed past a note's start (`loop_offset > note.position`): not chased.
8. A looped region, chase point in the second pass: that pass's note is chased, and so is a note from the
   first pass still ringing (truncation off). With truncation on, only that pass's note.
9. A note ringing past its region's end is chased after the region ends, unless truncation is on.
10. At every chase point across a trimmed, looped region, straight and with grooves that move notes later
    and earlier, truncation on and off: the chased notes, with their ends, are exactly the notes that
    playing through has sounding there.
11. A grooved region gives the same events as the straight path, through the warp. A note the groove
    moves before the region start is never chased.
12. A launched clip, straight and grooved, chases only notes that start in its current pass.
13. Chance: a chased note plays exactly when the same note plays from its start; same for a play-one
    group.
14. Ratchet notes: identical output with the preference on and off.
15. Preference off: identical output to today for every case above.

Existing tests that start reading inside a note will change once chasing is on. Set the preference off
in those tests rather than editing their expectations, so they keep pinning today's rules.

## Acceptance test (studio app)

1. New project, one instrument track, one region with a single note lasting bars 1 to 5.
2. Stopped, click the ruler at bar 3 and press play: the note sounds at once and stops at bar 5.
3. While playing, click the ruler at bar 2: the note starts again from there.
4. Loop bars 2 to 4, play from bar 2: the note sounds again on every wrap.
5. Trim the region's left edge to bar 2 and play from bar 3: silence until the next note.
6. Undo the trim. Shorten the region to end at bar 2, leaving the note at its full length, and play from
   bar 3: the note sounds at once and stops at bar 5. Turn "Stop notes at region end" on and repeat:
   silence.
7. Turn the preference off and repeat step 2: silence, as today.

## Checks

- `npx turbo run test:rust --filter=@opendaw/studio-core-wasm`
- `npx tsc --noEmit -p` for each touched package, and `npx turbo run test --filter=@opendaw/<package>`
  for `@opendaw/studio-adapters`, `@opendaw/studio-core-wasm` and `@opendaw/app-studio`.
