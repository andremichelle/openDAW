# Default region and clip colour per track type

**Status (2026-12-11):** done on next-release (11cc8c310, 88da83176, 88f9aa5fa). Choosing a type colour in Preferences also clears the picked colour of that type's tracks, DEFAULT sets every type back to the factory colour.

New regions and clips are coloured by the type of their track (audio blue, notes orange, automation green), so the colour tells the track types apart. With this change, the colour last picked for a region or clip becomes the default for its track type, and the track itself keeps it too. New regions and clips on that track use the track's colour until another colour is picked there. Tracks of that type that never had a colour picked use the type default.

## Design

- `StudioSettings` gets a `region-colors` section with `audio`, `notes` and `automation` hues. Missing or invalid values fall back to `ColorCodes.forTrackType`, so older preferences keep today's colours.
- `TrackBox` gets a `region-hue` field (-1 when no colour was picked on the track). It is saved with the project.
- `RegionColorDefaults.forTrack` returns the track's `region-hue` when set, else the type default from `forTrackType`. Every site that creates a region or clip on an existing track without a source colour uses `forTrack`: `ProjectApi` (draw, clip creation), `AudioContentFactory` (sample drops), audio/MIDI/automation recording, captured MIDI, and MIDI file import (which can reuse an existing track). The DAWproject importer fallback creates new tracks and uses the type default.
- Regions and clips that copy a colour from a source (duplicate, split, consolidate, convert clip to region, pad to unit) keep copying it. Existing regions never change.
- The scripting API keeps `ColorCodes.forTrackType`. It runs apart from the studio preferences and stays deterministic.

## UX

- Picking a colour in the region or clip context menu recolours the selection and, in the same undo step, stores the colour on the selection's tracks and as the default of their track types. Other types keep their own default.
- Preferences > Studio UI > `Default Region & Clip Colors` shows the default per type and changes it back.

## Acceptance test

`packages/studio/core/src/RegionColorDefaults.test.ts` covers the fallback for older preferences, the factory colours on new regions and clips, a set default colouring only new regions of that type while existing ones stay as they were, a picked colour becoming the default of the picked regions' track types only, a track keeping its own picked colour while other and new tracks of the type take the last picked one, and an explicit hue winning over the default.

## Manual check

Right-click a note region and pick Purple. Draw a new note region and a note clip: both are purple. Audio and automation regions keep blue and green. Add a second instrument and pick Red on a region there: its next region is red, a third instrument's first region is red, and the first instrument's next region is still purple. Reload the page, and the chosen defaults show in Preferences, where Orange sets notes back.
