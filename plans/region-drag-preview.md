# Region drag preview

Requested by Igor, implemented with Claude Code.

## Design

- Dragging a region leaves the original where it is and draws a dimmed copy (50% opacity) where it will land. The copy jumps with the current snapping. Nothing is written until the pointer is released.
- A drag starts after the pointer moved 4 pixels, so a click never moves a region.
- Shift keeps the region on its own track (horizontal only). Without Shift it can go to any track.
- The cursor shows an arrow with a move badge, or with a plus badge when the drop copies.
- Alt (Option) or Ctrl (Cmd) copies. Alt can be held before the drag starts or pressed during it. Alt + Ctrl (Cmd) makes a mirrored copy.
- Alt + click without moving still cuts the region, as before. The cut now happens on release instead of press.
- Dragging below the last track shows a dashed orange "New track" lane, starting where regions can begin, with the dimmed regions in it. Releasing there duplicates the region's instrument like Duplicate AudioUnit (Ctrl+D), without its regions and clips, places the copy at the end of the track list where the placeholder was, and moves (or copies) the regions onto the matching track of the copy, in one undo step. Automation regions cannot leave their parameter. Only a selection from one track can create a track.
- Escape cancels the drag. Since the track is only created on release, a cancelled drag leaves nothing behind.

## Changed behaviour

- Shift used to make a Ctrl copy mirrored (issue 514). Shift now locks the track, mirrored copies are Ctrl + Alt.
- Alt + press used to cut immediately. Now Alt + drag copies and Alt + click cuts on release.

## Acceptance test

1. Drag a note region along its track: the original stays, a dimmed copy snaps to the grid, release moves it.
2. Hold Shift and move the pointer up and down: the copy stays on the track.
3. Hold Alt before pressing, drag: the cursor shows the plus badge, release leaves the original and adds a copy.
4. Drag below the last track: a dashed "New track" lane appears. Release creates the track with the region. Undo removes both.
5. Do the same and press Escape before releasing: nothing changes, no track is created.
6. Alt + click on a region without moving: the region is cut at the pointer.
