# A key pressed just before the first downbeat is heard

**Status (2026-12-16):** done on `record-midi-key-before-heard-downbeat`.

## Problem

`RecordMidi.openFirstTake` runs when the engine reports `recordingStart`, which it does as it renders the downbeat, about an output latency (plus any plugin delay compensation) before the speakers play it. It was the only place `flushPendingNotes` ran. A key pressed after that report reached the main thread but before the downbeat was heard had `timeOf(stamp) < laps[0].from`, so `lapAt` found no lap and the key went into `pendingNotes`, which nothing emptied again. Its key-up deleted it, so a key held into the take was never written. The same press handled before `recordingStart` reached the main thread was flushed at the start of the take, so whether a held key was written depended on message timing. The window is about one output latency wide, plus any plugin delay compensation (Chrome reported 29 ms of output latency on a MacBook's built-in speakers), so a player a few milliseconds early on the first downbeat lost the note. #493 asks whether keys played in the count-in should be kept as pickups; this change keeps its current rule and applies it to this window.

## Design

A pending key is decided when the first downbeat is heard, by the rule the count-in tests already pin: still held, it starts the take; released, it is dropped.

1. `flushHeldPendingNotes(time)` flushes the pending keys into the first take once `time` has reached `laps[0].from`, at the take's start and measured from `laps[0].from`, as `openFirstTake` does.
2. `handleSignal` calls it with the signal's time before anything else, so a later key, or the pending key's own key-up, flushes it first. A key-up handled before the downbeat is heard still deletes the key.
3. The position update calls it with the current time, so a held key shows in the take from the first frame after the downbeat is heard.
4. Neither it nor a key-down writes into a take that has been removed; the position update ends the recorder, as before. A key-down already could on `next-release`, leaving an event whose collection is gone, and the flush would have added a second way in.

`openFirstTake` still flushes at once, so keys held from the count-in are written as before. A flushed key starts at the take's start, which on a take that starts off a beat (a punch-in while playing, or a count-in from a playhead between beats) is the beat before the recording start, as for keys held from the count-in today. Writing both at the recording start instead would also move held keys on an on-beat start by up to one render quantum, because the engine reports the position at the end of the quantum, so that is left for a separate change. A key pressed before `recordingStart` reaches the main thread and released after it, but before the downbeat is heard, is still written at the take's start with the minimum length. A short hit that ends before the downbeat is heard is dropped like a count-in tap.

## Acceptance

`RecordMidi.test.ts`, latency, with 20 ms of output latency and the downbeat rendered at 1.0:

1. A key pressed at 1.015 and released a quarter after the downbeat is heard is written at 0, a quarter long.
2. The same key, still held, shows at 0 after the first position update past 1.020.
3. A key pressed at 1.008 and released at 1.014 is dropped, also after a position update past 1.020.
4. With the take removed while the key from 2 waits, a key-down at 1.025 and a position update leave no broken pointer.

1, 2 and 4 fail on `next-release`. Removing either call of `flushHeldPendingNotes` fails its own test (1 for `handleSignal`, 2 for the position update), and removing either attachment check fails 4. 3 passes before and after; it fails if a pending key is flushed as soon as it arrives.
