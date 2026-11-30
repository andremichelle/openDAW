# Default region and clip colour per track type

New regions and clips are coloured by the type of their track (audio blue, notes orange, automation green), so the colour tells the track types apart. With this change, the colour last picked for a region or clip becomes the default for its track type, so the next regions and clips of that type use it.

## Design

- `StudioSettings` gets a `region-colors` section with `audio`, `notes` and `automation` hues. Missing or invalid values fall back to `ColorCodes.forTrackType`, so older preferences keep today's colours.
- `RegionColorDefaults` in studio-core resolves a `TrackType` to its default hue. Every site that creates a region or clip without a source colour uses it: `ProjectApi` (draw, clip creation), `AudioContentFactory` (sample drops), audio/MIDI/automation recording, captured MIDI, MIDI file import, and the DAWproject importer fallback when a clip has no colour.
- Regions and clips that copy a colour from a source (duplicate, split, consolidate, convert clip to region, pad to unit) keep copying it. Existing regions never change.
- The scripting API keeps `ColorCodes.forTrackType`. It runs apart from the studio preferences and stays deterministic.

## UX

- Picking a colour in the region or clip context menu recolours the selection and remembers that colour for the track types of the selection. Other types keep their own default.
- Preferences > Studio UI > `Default Region & Clip Colors` shows the default per type and changes it back.

## Acceptance test

`packages/studio/core/src/RegionColorDefaults.test.ts` covers the fallback for older preferences, the factory colours on new regions and clips, a set default colouring only new regions of that type while existing ones stay as they were, a picked colour becoming the default of the picked regions' track types only, and an explicit hue winning over the default.

## Manual check

Right-click a note region and pick Purple. Draw a new note region and a note clip: both are purple. Audio and automation regions keep blue and green. Pick Red on the new region, draw another: it is red, and the purple ones stay purple. Reload the page, and the chosen defaults show in Preferences, where Orange sets notes back.
