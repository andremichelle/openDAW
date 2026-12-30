# Region drag preview

Requested by Igor, implemented with Claude Code. First of three parts split from PR 660. Next: `region-drop-new-track.md`, `region-drop-samples.md`.

## Design

- Dragging a region leaves the original where it is and draws it at 50% opacity where it will land, following the snapping. Nothing is written until the pointer is released.
- A drag starts after more than 5 pixels, the same distance that decides whether Shift + click deselects (`ClickDistance`), so a click never moves a region.
- A copy shows the browser's `copy` cursor, a move keeps the normal one. Escape takes the copy cursor back at once.
- `RegionModifier.previewOpacity` is optional, `RegionRenderer` composites the preview from a scratch canvas because the content renderers set their own alpha.

## Keys

Existing keys stay: Ctrl (Cmd) copies, Ctrl + Shift copies mirrored, Alt + click cuts, Alt + Shift + click cuts without consolidating, Escape cancels. New, on keys that did nothing in a region drag:

- Shift without Ctrl moves without snapping. It also turns snapping off while resizing (start, end, loop, content start). Shift + press still adds a region to the selection, and dragging on from there does not snap.
- Alt pressed during the drag keeps the region on its track. Pressed before it, Alt still cuts.

## Acceptance test

1. Drag a region: the original stays, a dimmed copy snaps to the grid, release moves it.
2. Hold Shift: it leaves the grid. Resize a region with Shift: the edge leaves the grid.
3. Start a drag, press Alt and move up and down: the region stays on its track.
4. Hold Ctrl (Cmd): copy cursor, release copies. With Shift as well: the copy is mirrored and snapped.
5. Press Escape during a drag: nothing changes, and the cursor is the normal one before the button is released.
