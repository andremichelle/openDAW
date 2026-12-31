# Ghost notes in the note editor (#628)

Goal: while editing a region, see the notes of other tracks behind your own, exactly where they play in the song.

## What the user sees

1. The note editor's **View** menu gets a **Ghost Tracks** submenu. It lists every note track with a check mark, plus **Clear Ghosts**.
2. A ghost track is drawn like its lane in the timeline: all its regions, cut at the region edges, with every loop pass.
3. Ghost notes are flat, dimmed blocks in their region's colour, behind the notes being edited. No velocity, cent, chance or split.
4. Muted regions and disabled tracks are drawn fainter.
5. Ghosts are only visual. They can't be clicked, selected, snapped to or edited, and Zoom To All Notes ignores them.
6. The track being edited is not listed and never drawn as a ghost.
7. Launcher clips have no song position, so the submenu is disabled while a clip is open and clips are never drawn as ghosts.
8. The choice is saved with the project per user, like collapsed groups. Others in a live room don't see it.

## Steps

1. **Saved state:** new `ghost` switch in `ViewStateBox` (new field, no migration), `ViewStates.ghost(track)`, then `npm run build` for the boxes and the Rust registry.
2. **Drawing:** new `GhostNotes.ts` next to `PitchPainter.ts`. It walks the regions in view with `LoopableRegion.locateLoops`, as the timeline does. `PitchPainter` calls it after the note rows and before the notes.
3. **Redraw:** the editor repaints when a ghost is switched, or when a ghost track's regions, notes, colour or mute change.
4. **Menu:** `NoteViewMenu.ts` gets the submenu, named by track. Clear Ghosts is one step.
5. **Docs:** a Ghost Tracks section in `note-editor.md`, and the changelog entry with the deploy.

## Tests

1. Loops, loop offset, notes crossing a region edge, mirrored regions, a region starting before the view.
2. The saved state survives save and load, stays per user, and goes away when its track is deleted.
3. In Chrome: three tracks with a looped region, compared with the timeline, then undo, track deletion and a long song.

## Your decision

Should the other regions and loop repeats of the track being edited be shown as ghosts too? I left them out, since the request is about other tracks.

Branch: `next-release`, since this is a feature.
