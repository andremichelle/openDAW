# Note preview while the mouse is held

## Problem

With "Note audition while editing" on, the note editor previews a note when you create, move or resize it.
`PitchEditor` sent a `note-audition` with the note's full length, so pressing a note four bars long played four
bars. Dragging it up or down sent a new four-bar preview at every pitch it crossed. Each one cut the one before,
so the last pitch rang on for the note's full length after the mouse was released.

## Behaviour

- Pressing a note (to move or resize it) plays it until the mouse is released. Moving it to another pitch ends
  the old pitch and starts the new one.
- Alt-drag to create a note plays its pitch until release.
- Double-click to create a note plays it until the second click's mouse-up.
- The keyboard shortcuts that move the selection (semitone, octave, position) have no mouse-up, so they keep
  `note-audition`, cut to a sixteenth or the note's length, whichever is shorter.
- With "Note audition while editing" off, nothing plays, as before.

## Design

`PitchEditor.tsx` (in `packages/app/studio/src/ui/timeline/editors/notes/pitch/`):

- `heldNote` is a `Terminator` owned by the editor's lifecycle. It holds at most one note, started with
  `NoteLifeCycle.start`, whose `terminate` sends the note-off.
- `holdNote(pitch, velocity)` ends the held note, then starts one at the new pitch. It starts nothing when the
  preference is off. A pitch change during a move calls it again.
- `releaseAtEnd` wraps the drag process from `modifyContext.startModifier` so `heldNote` ends in its `finally`.
  `Dragging` calls `finally` after approve and after cancel (Escape, pointer cancel).
- The double-click path has no drag process; it ends `heldNote` on the next `pointerup` on the window.
- The editor closes without a `finally` when an undo or a peer in a live room removes the region mid-drag.
  The engine releases a held note only on its note-off, so `heldNote` belongs to the editor's lifecycle, and
  closing the editor ends the note.

`PianoRoll.tsx` had the same gap for a held piano key. The key's note-off now sits in a `Terminator` owned by the
lifecycle too.

`NoteMoveModifier` reported `reference.pitch + deltaPitch` without a clamp, so dragging the top note past the
canvas edge previewed pitch 128 and up. It now reports the clamped pitch, the one the note gets, and only when
that pitch changes.
- The piano keys on the left already work this way (`PianoRoll.tsx`), through the unit's capture. The editor
  sends to `project.engine.noteSignal` as before, so previews never reach a recording.

The engine and the SDK are unchanged: `note-on`, `note-off` and `note-audition` already exist.

## Acceptance test (studio app)

1. Turn on Preferences > "Note audition while editing". Draw a note four bars long.
2. Press it and hold: it sounds. Release: it stops.
3. Press it and drag up through several pitches: one pitch sounds at a time, and nothing sounds after release.
4. Press Escape mid-drag: the note stops.
5. In a new region with one note, press the note and hold, then press Cmd+Z until the region is gone: the note
   stops. Do the same with a piano key held on the left.
6. Drag the note's end: it sounds until release.
7. Alt-drag on empty space: the new note sounds until release.
8. Double-click on empty space: the new note sounds briefly, until the mouse-up.
9. Select the long note and press the semitone shortcut: a short preview, not four bars.
10. Drag the top note above the canvas edge: the preview stays on the note's pitch.
11. Turn the preference off: steps 2 to 10 are silent, except the piano key in step 5.
