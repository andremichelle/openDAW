# Design: Note chasing on loop wrap

Builds on `okejminja/note-chasing-plan-impl` at `e9eea8df4`, which adds note chasing
(`plans/2026-12-21-note-chasing.md`). Research on other DAWs: `plans/2026-12-21-note-chasing-daw-comparison.md`.
Code references are to `e9eea8df4`.

## Intent

Chasing has one switch, the global preference `playback.chaseNotes`. A long note across the loop start
restarts on every loop wrap. Live users report it as an unwanted retrigger. Logic has its own "Chase on cycle
jump" checkbox, with a Notes box to leave notes out. In openDAW the only answer is to turn chasing off
everywhere, so this plan adds a switch for loop wraps.

A second switch, per instrument, was designed beside this one, for samplers that play loops and start out of
time when chased. It needs a new `AudioUnitBox` field, and a new field changes every recorded project in the
plugin fixtures (`packages/studio/adapters/src/plugins/fixtures`): their checksums, and the bytes a saved
`AudioUnitBox` writes back. It stays out of this plan until the maintainer says how a new field on a std box
should pass those fixtures.

## Behaviour

- A new global preference `playback.chaseNotesOnLoopWrap`, on by default, which keeps today's behaviour.
  It sits under Preferences > Playback, below `chaseNotes`.
- Off: at a loop wrap the engine still releases every held note, as now, and starts no chased note. Notes
  that start after the loop start play as usual. Play from stop or pause, a seek, and a marker jump still
  chase.
- Example: loop bars 2 to 4, a pad note from bar 1 to bar 5, play from bar 2. On: the pad sounds at once
  and restarts at bar 2 on every pass. Off: the pad sounds at once, stops at the first wrap, and stays
  silent on later passes.
- Only the transport loop counts as a wrap. A marker section that repeats (`plays` above 1) is a jump
  that still chases.
- When a seek or a play and a loop wrap land on the same block, the block chases.

## Design

1. `crates/transport/src/transport.rs`: `Action::Loop` (about `:350-364`) sets `discontinuous`, the
   same flag a seek (`leap`, `:155` and `:164`) and a marker jump (`:326`) set. Track a second flag that
   is true only when a loop wrap is the sole cause of the jump, and add it to `Block`. Carry it across the
   quantum boundary the way `leap` carries `discontinuous` (`:371`).
2. `crates/abi/src/lib.rs`: a new event bit in `BlockFlags` (for example `LOOP_WRAP = 1 << 4`), added to
   `EVENT_MASK`, and set from the transport block where the engine builds its blocks
   (`crates/engine/src/lib.rs:2133`). Check every reader of the flag bits: the `block_flags` re-export
   in `crates/engine-env/src/lib.rs:41`, `packages/studio/core-wasm/src/wclap/wclap-bridge.ts` and
   `packages/studio/core-wasm/src/script-spielwerk.ts`.
3. `NoteSequencer`: a second cell, bound like the chase preference. A block with the wrap bit chases only
   when that cell is on.
4. Plumb the preference the way `e9eea8df4` plumbs `chaseNotes`: a field with its own `.default(true)` in
   `EnginePreferencesSchema.ts` (so a stored `playback` object without the key keeps the user's other
   settings), a label in `PreferencesPageLabels.ts`, an export in `engine-exports.ts` and a subscription in
   `processor.ts`, a cell and an `extern "C"` setter in `crates/engine/src/lib.rs`, a bind at the three
   wiring sites, and a call in `offline-worker.ts` so an export follows the setting.

## Tests

- Transport: a loop wrap block carries the wrap bit; a seek does not; a marker repeat does not; a wrap on
  the quantum's last frame flags the next quantum's first block; a seek and a wrap in one quantum.
- `note_sequencer.rs`: with the cell off, a wrap block releases held notes and chases nothing, while a
  seek, a play from pause and a play from stop still chase; with the cell on, output equals the base
  branch.
- `EnginePreferences.test.ts`: a stored `playback` object without the key loads with `true` and keeps its
  other values.

## Out of scope

- A switch per instrument (see Intent), a switch per track, chasing per event type, controller chasing.
- Holding a note across a wrap without a new note-on.
- Pause and resume inside a loop, which is not a wrap.

## Acceptance test (studio app)

1. One region with a note from bar 1 to bar 5. Loop bars 2 to 4, play from bar 2: the note restarts on
   every wrap.
2. Turn the new preference off and play from bar 2: the note sounds until bar 4, then stays silent on
   later passes.
3. During playback, click the ruler at bar 3: the note starts there.

## Checks

- `npx tsc --noEmit -p` for each touched package; `npx turbo run test --filter=@opendaw/<package>` for each.
- `npx turbo run test:rust --filter=@opendaw/studio-core-wasm` after any change in `crates/`.
