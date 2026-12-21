# Standard MIDI File: skip SysEx events by their length

**Status (2026-12-20):** proposed on `fix/midi-sysex-decode`.

## Problem

`MidiFileDecoder.skipSysEx` skipped `length - 1` bytes of an `F0` or `F7` event and kept a `#sysMode` flag to pair
messages across events. In a Standard MIDI File the length of a complete SysEx event already counts every byte
that follows, including the terminating `F7` (`F0 04 43 10 4C F7`). Skipping one byte less left the `F7` in the
stream, the next delta-time varint swallowed it together with the following event's bytes, and `#sysMode` never
cleared. The next `F0` in the same track then threw "System message already in progress" and the whole MIDI import
aborted. A file with three XG System On messages (`F0 04 43 10 4C F7`) in one track failed this way.

`MidiTrack.decode` also dropped the delta time of every SysEx event: the branch skipped the message without
adding its varint to `ticks`, so all following events moved earlier by that delta.

## Design

Both `F0` and `F7` events (including the `F7` continuation form and the `F7` escape form) carry their own
length-prefixed payload, so the decoder reads the varint length and skips exactly that many bytes. The `#sysMode`
cross-event state is removed. A status byte from `0xF1` to `0xF6` (System Common, not allowed in a Standard MIDI
File) throws `Invalid SysEx status`, and a payload longer than the remaining buffer throws `Truncated SysEx
message`. `MidiTrack.decode` adds the delta time before it skips the event.

## Acceptance

`packages/lib/midi/src/MidiFileDecoder.test.ts`:

1. A note after `F0 04 43 10 4C F7` keeps its tick. Fails before: the note lands 15232 ticks late, and a second
   SysEx message throws "System message already in progress".
2. Three SysEx messages in one track decode. Fails before with "System message already in progress".
3. An `F0` message continued by an `F7` event, and a standalone `F7` escape event, decode and keep the ticks of
   the notes after them. Both fail before; the tick check also fails if the SysEx delta time is not added.
4. A SysEx whose length exceeds the buffer throws "Truncated SysEx message", and `0xF1` throws
   "Invalid SysEx status". Both fail before.
