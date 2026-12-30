# Region drag preview

Requested by Igor, implemented with Claude Code. First of three parts split from PR 660. Next: `region-drop-new-track.md`, `region-drop-samples.md`.

## Design

- Dragging a region leaves the original where it is and draws it at 50% opacity where it will land, following the snapping. Nothing is written until the pointer is released.
- A drag starts after 4 pixels, so a click never moves a region.
- The cursor is an arrow with a page badge for a move and a plus badge for a copy.
- `RegionModifier.previewOpacity` is optional, `RegionRenderer` composites the preview from a scratch canvas because the content renderers set their own alpha.

## Keys

Existing keys stay: Ctrl (Cmd) copies, Ctrl + Shift copies mirrored, Alt + click cuts, Alt + Shift + click cuts without consolidating, Escape cancels. New, on keys that did nothing in a region drag:

- Shift without Ctrl moves without snapping. It also turns snapping off while resizing (start, end, loop, content start).
- Alt pressed during the drag keeps the region on its track. Pressed before it, Alt still cuts.

## Acceptance test

1. Drag a region: the original stays, a dimmed copy snaps to the grid, release moves it.
2. Hold Shift: it leaves the grid. Resize a region with Shift: the edge leaves the grid.
3. Start a drag, press Alt and move up and down: the region stays on its track.
4. Hold Ctrl (Cmd): plus badge, release copies. With Shift as well: the copy is mirrored and snapped.
5. Press Escape during a drag: nothing changes.
