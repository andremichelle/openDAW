# Region drag preview

Requested by Igor, implemented with Claude Code.

## Design

- Dragging a region leaves the original where it is and draws a dimmed copy (50% opacity) where it will land. The copy jumps with the current snapping. Nothing is written until the pointer is released.
- A drag starts after the pointer moved 4 pixels, so a click never moves a region.
- Shift drags without snapping, like in the note and automation editors. Ctrl (Cmd) keeps the region on its own track. Shift also turns snapping off while resizing a region (start, end, loop, content start).
- The cursor shows an arrow with a move badge, or with a plus badge when the drop copies.
- Alt (Option) copies. It can be held before the drag starts or pressed during it. Alt + Ctrl (Cmd) makes a mirrored copy (then Ctrl does not lock the track).
- Alt + click without moving still cuts the region, as before. The cut now happens on release instead of press.
- Dragging below the last track shows a dashed orange "New track" lane, starting where regions can begin, with the dimmed regions in it. Releasing there duplicates the region's instrument like Duplicate AudioUnit (Ctrl+D), without its regions and clips, places the copy at the end of the track list where the placeholder was, and moves (or copies) the regions onto the matching track of the copy, in one undo step. Automation regions cannot leave their parameter. Only a selection from one track can create a track.
- Over anything but the timeline (device panel, mixer, browser, the space beside the lanes below the last track) the preview and the placeholder go away, the cursor says "not allowed" and a release changes nothing.
- Escape cancels the drag. Since the track is only created on release, a cancelled drag leaves nothing behind.

## Changed behaviour

- Ctrl used to copy and Ctrl + Shift to mirror (issue 514). Now Alt copies, Alt + Ctrl mirrors, Shift bypasses snapping and Ctrl locks the track.
- Alt + press used to cut immediately. Now Alt + drag copies and Alt + click cuts on release.

## Acceptance test

1. Drag a note region along its track: the original stays, a dimmed copy snaps to the grid, release moves it.
2. Hold Ctrl (Cmd) and move the pointer up and down: the copy stays on the track. Hold Shift: it moves freely, off the grid.
3. Hold Alt before pressing, drag: the cursor shows the plus badge, release leaves the original and adds a copy.
4. Drag below the last track: a dashed "New track" lane appears. Release creates the track with the region. Undo removes both.
5. Do the same and press Escape before releasing: nothing changes, no track is created.
6. Alt + click on a region without moving: the region is cut at the pointer.

## Track selection from lane clicks

Reimplemented from andremichelle/openDAW#541 on the current pointer tool. A click (no movement, no Alt) on a region or its lane selects that region's track on release with the same rules as the track headers: plain click selects, Shift selects a range from the edited track, Ctrl/Cmd toggles. A drag, an Alt edit or a cancelled gesture leaves the track selection alone.

## Remember the last track height

Reimplemented from andremichelle/openDAW#545 on the current code. The last finished track resize is remembered (`timeline.default-track-height`, no Preferences control) and new tracks, lanes, buses, groups, recorded takes, automation lanes and MIDI imports start at that height as the local user's view state. A double-click reset remembers 0, the theme default, which writes no view state. Duplicated, pasted, preset and dropped-below-the-last-track instruments start at it too, not at their source height. Existing tracks keep their heights. Check: resize a track, duplicate it, add an instrument and an automation lane, reload, the new ones use the remembered height.

## Switch the track on click release

Pressing a region used to switch the device panel (and the content editor) to its track at once, so a device on another track vanished before a region could be dragged onto it. The switch now happens on pointerup when the pointer moved less than the 4 px drag threshold. Non-primary buttons still switch on press. Check: open a Playfield on track A, drag a region from track B onto it, the panel stays on A; a plain click on the region switches to B.

## Drop audio regions onto Playfield pads and samplers

While dragging an audio region, hovering a sample drop zone (Playfield pad, Nano, any `SampleSelector` target) highlights it with the same green as a dragged sample, the ghost snaps back and the cursor shows copy. Releasing there cancels the move and loads the region's audio into the target. Only the visible part of a cut region lands: `AudioRegionWindow.of` maps the region (tempo map or warp markers plus waveform offset) to a start and end in the file, which become the sampler's start and end. Targets register in `AudioRegionDrop` and are found with `elementFromPoint`. Check: cut a long sample, drag the middle part onto an empty Playfield pad on another track, the panel stays put and the pad plays only that part.

A device with a trim (`SampleSelectStrategy.trim`: Nano, Playfield pads) gets the cut as its start and end, playing direction kept, and a sample dropped later plays whole again. Every other target gets the cut as a new sample of its own (`AudioRegionCut`), so a new device needs nothing for it: `sampleTarget`, `sampleDropZone`, `sampleDrop` (Sampler) and script devices all take region drops. A region that plays its whole file hands over the file itself. The first loop pass of the grabbed region counts, gain and fades are not rendered.

Not covered: editors in frames (plugins from outside, WebCLAP). The region drag is a pointer drag and does not reach into a frame, it would need a message in the frame protocol.
