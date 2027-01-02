# Drop regions below the last track

Requested by Igor, implemented with Claude Code. Second of three parts split from PR 660, builds on `region-drag-preview.md`.

## Design

- Dragging below the last track shows a dashed "New track" lane with the dimmed regions. The track is created on release, in the same undo step as the move or copy.
- The new track is a copy of the region's instrument. `AudioUnitGrouping.duplicate` takes `excludeTimeline`, so tracks, regions and clips are never copied.
- The copy goes to the end of the track list. From a track in a group it goes to the end of that group, so it keeps the group's effects, and the lane reads "New track in <group>".
- The new track is selected and shown in Devices, like every created track.
- Only a selection from one notes or audio track that plays the whole instrument can create a track.
- Outside the timeline (other panels, the space beside the lanes below the last track) the preview goes away, the cursor reads "not allowed" and a release changes nothing. Before, such a release moved the region to the last track.

## Acceptance test

1. Drag a region below the last track: the lane appears. Release: a copy of the instrument holds only that region. One undo removes it.
2. The same from a track in a group: the new track is in the group.
3. Drag on over the device panel or the mixer: the lane disappears and a release changes nothing.
4. Press Escape over the lane: nothing is created.
