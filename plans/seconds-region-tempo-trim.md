# Seconds region trim across a tempo change (issue #682)

## Problem
Trimming the start of a not-stretched (seconds time-base) audio region that spans a
tempo change moved its end. Example: 120 bpm for two bars, then 60 bpm, an 8 second
region at bar 1 ends at bar 4; moving its content start to bar 2 moved the end to
bar 3.5.

## Cause
`AudioRegionBoxAdapter.moveContentStart` and `RegionStartModifier.approve` changed
`position` first and only then read `duration` / `loopDuration` / `loopOffset`.
For a seconds-based region those getters convert the stored seconds at the new
position, so subtracting the musical delta double-counted the tempo change.
`RegionClipResolver.#trimStart` already captured the old values first; these two
sites did not. The audio `loopOffset` setter also reduced the value modulo the
loop duration resolved at the current position, unlike the note/value adapters.

## Fix
Capture duration, loop duration and loop offset before moving the position, then
write the reduced values at the new position. Store `loopOffset` as given, like
the note and value region adapters; callers already wrap it where needed.

## Acceptance test
`SecondsRegionTrim.test.ts`: 120 bpm, tempo event to 60 bpm at bar 3, 8 second
region. Its end is bar 4, stays at bar 4 after `moveContentStart(Bar)`, and a
split at bar 2 keeps the right part ending at bar 4 with a one-bar loop offset.
Without the fix the end moved to 9600 ppqn (bar 3.5).
