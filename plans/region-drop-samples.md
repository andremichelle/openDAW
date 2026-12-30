# Drop audio regions onto samplers

Requested by Igor, implemented with Claude Code. Last of three parts split from PR 660, builds on `region-drop-new-track.md`.

## Design

- An audio region dragged out of the timeline is a drag like any other in `DragAndDrop`. `beginPointer` sends the drag events the browser does not send for a pointer drag, so targets need no second registration.
- The data is an `audio-part`: the region's file with a start and end, from `AudioReversals.sourceRange`. Only targets that know it accept it.
- Nano and Playfield pads get start and end (`SampleSelectStrategy.trim`), a Nano playing backwards stays backwards. A sample loaded later keeps start and end, as before.
- Every other `SampleSelector` target and `sampleDrop` of plugin editors (Sampler) gets the part as a new sample, or the sample itself when the region plays all of it. Gain and fades are not rendered.
- The region stays where it was.
- Pressing the body of a region edits its track on release, not on press, so Devices keeps showing the slot while dragging. `RegionMoveDrag` alone decides between click and drag: a cancelled drag, or one that returned to its start, is no click.

Not covered: editors in frames (plugins from outside, WebCLAP).

## Acceptance test

1. Cut a long sample, open a Playfield on another track and drag the middle part onto a pad: Devices stays, the pad turns green, release plays only that part.
2. The same onto a Nano and the Sampler.
3. Release beside a pad: nothing changes.
4. Click a region: its track is selected and shown in Devices. Drag it and press Escape: the track does not change.
