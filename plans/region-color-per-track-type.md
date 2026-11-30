# Default region and clip colour per track type

New regions and clips are coloured by the type of their track (audio blue, notes orange, automation green), so the colour tells the track types apart. This lets the user pick that default colour per type instead of hard-coding it.

## Design

- `StudioSettings` gets a `region-colors` section with `audio`, `notes` and `automation` hues. Missing or invalid values fall back to `ColorCodes.forTrackType`, so older preferences keep today's colours.
- `RegionColorDefaults` in studio-core resolves a `TrackType` to its default hue. Every site that creates a region or clip without a source colour uses it: `ProjectApi` (draw, clip creation), `AudioContentFactory` (sample drops), audio/MIDI/automation recording, captured MIDI, MIDI file import, and the DAWproject importer fallback when a clip has no colour.
- Regions and clips that copy a colour from a source (duplicate, split, consolidate, convert clip to region, pad to unit) keep copying it. Existing regions never change.
- The scripting API keeps `ColorCodes.forTrackType`. It runs apart from the studio preferences and stays deterministic.

## UX

- Region and clip context menu: `Default Color` > `Set as Default for <Type> Tracks` uses the clicked region's colour, and `Reset Defaults` restores the factory colours.
- Preferences > Studio UI > `Default Region & Clip Colors`: one palette choice per track type.

## Acceptance test

`packages/studio/core/src/RegionColorDefaults.test.ts` covers the fallback for older preferences, the factory colours on new regions and clips, a set default colouring only new regions of that type while existing ones stay as they were, and an explicit hue winning over the default.

## Manual check

Right-click a note region, pick Purple, then choose `Default Color` > `Set as Default for Note Tracks`. Draw a new note region and a note clip: both are purple. Audio and automation regions keep blue and green, and the earlier regions keep their colour. `Reset Defaults` restores orange for new note regions. Reload the page, and the chosen defaults show in Preferences.
