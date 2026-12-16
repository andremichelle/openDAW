# MIDI song position in sixteenth notes

**Status (2026-12-17):** done on `midi-song-position`.

## Problem

The MIDI song position message counts sixteenth notes (6 clocks), which is 240 pulses at 960 per quarter. `MidiData.positionInPPQN` and its Rust mirror `position_in_ppqn` divided by 96, so every locate told synced gear a position 2.5 times too far: bar 2 in 4/4 went out as 40 instead of 16.

## Design

Both divide by the sixteenth note constant of their `ppqn` module. The message layout stays as it was, and so does the wrap of a negative count-in position.

## Acceptance

1. `midi_output.rs` and `audio_unit/tests.rs`: one 4/4 bar is position 16.
2. `midi-output.test.ts`: the same through the wasm engine.
