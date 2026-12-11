# Sampler as a plugin

**Status (2026-12-11):** done, all parts shipped. The plugin lives in `crates/stock-devices/device-sampler` (editor, import, script).

The last stock instrument with its own boxes, its own window and studio features that create it. Goal as for every
move: nothing of the Sampler compiled into the studio, the plugin self-contained, every behaviour identical.

## Decided

1. The soundfont conversion lives in the plugin (asked 2026-12-04). The plugin ships an import module, the studio hands
   it a soundfont dropped on the timeline, picked in the device list or dropped on the Sampler itself.

## Parts

1. ~~Schema: the device box and its zone, group and modulation boxes in schema.json (the move script carries a device's
   own boxes).~~
2. ~~Manifest `createBoxes`: own boxes a new device starts with (Group 1, the velocity to gain modulation).~~
3. ~~Manifest `accepts: ["soundfont"]` and `import: "import.js"` (built from `import/<Key>Import.ts`): `soundfont.prepare`
   chooses the preset and stores the samples once, `soundfont.apply` writes the zones into a device. The device catalogue
   and the timeline find the plugin that accepts soundfonts instead of naming the Sampler.~~
4. ~~Editor context, all additive:
   - `ui.window` (one floating window per device, closed with the device or the project)
   - `ui.header` (an element in the device header, the Sampler's Editor button)
   - `ui.sampleDrop` (samples, audio files and soundfonts dropped on an element)
   - `ui.select` (a choice dialog, the soundfont preset)
   - `samples`: import a file into the library, file samples into a library folder, use a sample in the project
     (its audio file box), read a sample's frames, read a soundfont file, load a library soundfont~~
5. ~~The editor, the zone window (map, table, zone editor), the modulation list, import and export move to
   `crates/stock-devices/device-sampler/editor`, with SamplerZones, SamplerImport, SamplerSoundfont, SamplerSfz,
   SamplerSoundfontExport and SamplerModulation and their tests.~~
6. ~~The script API (zones, groups, modulations) becomes the plugin's script module.~~
7. ~~Tests: the engine tests build the plugin box, the studio's tests no longer know Sampler classes.~~

## Acceptance

A Sampler copied from the previous build pastes with the same geometry in the device panel and the zone window. A
soundfont dropped on the timeline, picked in the device list and dropped on a Sampler imports as before. SFZ and
soundfont files import from the window, a Sampler exports as .sf2. Old projects load unchanged (fixtures).

## Done 2026-12-04

Compared in Chrome against dev.opendaw.studio: the device panel (199 elements) and the zone window (317 elements) of a
Sampler preset, the same Sampler copied from dev and pasted, a soundfont dropped on the timeline (preset dialog, zone
values) and one dropped on an existing Sampler are identical. SFZ and soundfont files picked from disk and the .sf2
export open file dialogs, they are covered by the plugin's tests.
