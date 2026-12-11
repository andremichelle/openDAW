# Euclid as a plugin

**Status (2026-12-11):** done, all steps shipped (6d5081f24, c96855587, d6cdcab1c). Euclid is a plugin in `crates/stock-devices/device-euclid`.

The third stock device to become a plugin, after Fold and Waveshaper (packages/studio/stock-plugins/docs/
moving-a-stock-device.md). The first one with its own extra box type, the first MIDI effect and the first large
editor. Old projects, presets, scripts, Live Room peers on the previous build and renders stay identical.

## 1. Euclid today

1. **Boxes.** `EuclidDeviceBox` (pattern, length, rate, seed, the `lanes` collection, 8 patterns each with a groove
   pointer) and `EuclidLaneBox`, one per lane (note, velocity, chance, gate, 8 rhythms of 10 fields, mute and solo per
   pattern, two deprecated fields). Lanes attach through `Pointers.EuclidLane`.
2. **Adapter.** `EuclidDeviceBoxAdapter` with three parameters whose text is special: the pattern shows -1 as "Off" and
   the others from 1, the length shows 0 as "Off", the rate shows ÷4 to ×4. `state` is the address the engine
   broadcasts the active and the waiting pattern on.
3. **Shared code.** `Euclid` (adapters) holds the constants and the lane helpers (`rhythmOf`, `lanesOf`, `createLane`,
   `moveLane`, `removeLane`). The editor, the script facade and the project migration use it.
4. **Editor.** 540 lines and three helpers (rhythm, circle, notes). It uses: automation labels, value labels, menus
   (note, groove), context menus, the clipboard and the pattern clipboard, a shortcut context with a global shortcut,
   the pattern switch timing, the engine's broadcast, the transport (playing, position), the note names of the unit's
   input (Playfield), the box graph's updates, and the project's region API to export a pattern to a note region.
5. **Scripts.** Hand-written declarations (`EuclidEffect`, `EuclidLane`, `EuclidRhythm`) and facades: lanes as a
   list, each lane's rhythms per pattern as objects, `addLane` and `remove`.
6. **Migration.** `MigrateEuclidLaneBox` moves the deprecated lane mute and solo into every pattern.

## 2. What the framework gains

1. **A plugin owns several box types.** `schema.json` is a list of box schemas for every plugin, Fold and Waveshaper
   included, so every reader handles one shape. The manifest's `boxType` names the device box, the catalogue carries
   the device schema as today and the others as `boxes`. The catalogue, the `.odplug`, `types.d.ts`, the docs, the
   loader and the Rust fixtures read the list.
2. **The first MIDI effect.** The generic MIDI effect adapter, the factories and `PluginDevices` for a MIDI effect,
   `types.d.ts` for its box types.
3. **Parameter texts.** `parameter.labels` count from the field's minimum (Fold's start at 0, unchanged), a new
   `parameter.off` names the value shown and typed as "Off". Pattern, length and rate keep their texts.
4. **The editor context grows** by what Euclid needs, each built on the house component the studio already uses:
   1. `ui.parameterLabel` (automation, dragging, the framed label), `ui.valueLabel` and `ui.choiceLabel` for plain
      fields (the value labels of the Sampler).
   2. `ui.menuButton` and `ui.contextMenu` with a plain menu description (label, checked, separator, children,
      action), no studio types.
   3. `ui.grooveMenu` for a groove pointer field.
   4. `boxes`: create, list, move and delete the plugin's own boxes in a collection field, in the open edit.
   5. `clipboard` (copy, paste, the pattern clipboard's formats), `shortcuts` (a context on an element, shortcuts the
      plugin declares in plugin.json so they are listed and rebindable in `GlobalShortcuts`).
   6. `transport` (playing, position), `live` (integers broadcast on an address of the device), `noteName` (the unit's
      input), `patternSwitch` (the time a pattern change takes effect), `subscribeToUpdates`.
   7. `notes.export(name, duration, notes)`: a note region on the unit's notes track at the playhead.
5. **Shared helpers move.** `Euclid`'s constants and lane helpers move into the plugin (by field name, no classes),
   shared by its editor, its script module and its migration. `PatternClipboard` and `PatternSwitch` become
   framework services Cubed, Guitar and Surgeon use later.

6. **The other stock editors** (survey of all 57 device editors, 2026-12-03). The context is built now for what most
   editors share plus Euclid's own needs: the labels, value and choice labels, menus, number input, checkbox, tooltip,
   text input, live integers and floats, transport, the notes playing, theme fonts. Designed later, each when the first
   device needing it moves, against its real editor:
   1. **Samples:** choose, import, preview, read a sample's data (Playfield, Sampler, Nano, the Convolver's impulse
      response); soundfonts (Soundfont, the Sampler's import).
   2. **Sidechain** choice (Compressor, Gate).
   3. **Drag and drop** of samples and slots (Playfield, Sampler).
   4. **Dialogs** (Neural Amp models, Playfield chop, randomize, Tubular audition).
   5. **A value the engine overrides while playing** (Guitar's fret display).
   6. **Shared helpers** editors use from studio-core (the scales of Revamp, Vocoder and Frequency Split, the canvas
      painters) move into a library editors get.
   7. Not plugins: the FX Composites, WebCLAP, Modular and the Sink stay studio devices; the script devices (Werkstatt,
      Spielwerk, Apparat) are open in plans/opendaw-plugins.md.
## 3. Decisions (2026-12-03)

1. **Nothing of Euclid stays in the studio** (plans/opendaw-plugins.md, decisions 14 to 16):
   1. **Loading.** Whenever Euclid appears in an action (a project, a preset, a new device, a paste, a Live Room
      update), the host loads the plugin file and the action waits. Then it runs Euclid's migrations, sends the DSP
      module to the engine, registers its editor.
   2. **Script module.** Euclid ships its script API: the declarations of `EuclidEffect`, `EuclidLane` and
      `EuclidRhythm` (unchanged for scripts) and their facade.
   3. **Migration.** `MigrateEuclidLaneBox` moves into the plugin: the lane-wide mute and solo of the version saved
      between 2026-11-14 and 11-17 (fields 7 and 8) copied into all eight patterns. It already clears the old fields,
      so running it twice changes nothing, and every peer gets the same result.
2. **Side effects, the rules every plugin's migration follows:** opening a project waits for the plugin's code; a
   missing plugin migrates when it arrives; on a Live Room every peer gets the same result; a plugin from outside
   touches only its own boxes (the same protection as its editor and script code); old migrations stay for good; a
   migration is no undo step.

## 4. Steps

Each step keeps the studio working and ends with its tests.

1. ~~**Schema list.** `schema.json` becomes a list for Fold and Waveshaper, every reader takes the list, nothing else
   changes (catalogue, fixtures and `.odplug` bytes compared before and after).~~
2. ~~**Loading on appearance.** A plugin loads when it appears in an action and the action waits (decision 1.1), for
   Fold and Waveshaper first: the DSP and the editor are ready when the load ends.~~ Paste, DAWproject import and
   joining a Live Room load in the background so far.
   1. `PluginPackages.load` and `ensure` load a plugin once per session, the host's load steps run in order (DSP
      bytes kept for the engine, the editor module imported, later the migrations and the script module). The engine
      and the editor take them from there. A plugin box created anywhere without a loaded plugin starts its load.
   2. The byte flows wait: project open, presets, paste, DAWproject import, the script results (`BoxNames.scan` finds
      the plugins in bytes without a schema).
   3. Adding a device waits: the browser, menus, Spotlight, presets, the project API.
   4. A Live Room applies at once (plans/opendaw-plugins.md, decision 17): the device shows its loading state.
3. ~~**Script modules and migrations.**~~ A plugin's script module (declarations and facade, loaded before a script
   runs) and its migrations (run when it loads), the generated declarations as the fallback.
   1. ~~**Script module.** `script.js` (built like `editor.js` from the plugin's `script/`) exports the facade and works
      through a `PluginScriptContext` only (fields by name, edits, the plugin's own boxes, host objects). Its
      declarations `script.d.ts` join the script API's device maps; the catalogue carries a build-time copy, so the
      code editor completes every stock plugin without loading it.~~
   2. ~~**Which modules the worker loads.** Before a script runs: the plugins whose keys its text names and the
      plugins in the project. Another plugin named at runtime stops the script with an error naming it.~~
   3. ~~**Generic facade.** A plugin without a script module gets a facade from its schema (fields by name, as the
      generated declarations describe them). Fold's and Waveshaper's hand-written facades in the scripting package go.~~
   4. ~~**Migrations.** `migrate.js` exports a function per box type, it sees the boxes through fields by name. The
      loader registers it, it runs where old boxes enter: opening a project, loading a preset.~~
4. ~~**Euclid's boxes.** Fixtures written by the generated classes first (device and lane boxes, a project with lanes,
   automation on the pattern and grooves, a project with the old lane-wide mute and solo). `schema.json` with both box
   types, the static boxes, the adapter and the Rust registry entries go, the MIDI effect paths, the parameter texts,
   Euclid's script module and migration. Old projects read and write byte identical, Live Room peers converge.~~
   The studio draws Euclid with its own editor through a temporary entry in `PluginEditors` until step 6.
5. ~~**Editor context.** The additions of section 2.4, each with a test on the host side.~~
6. ~~**Editor.** Euclid's editor against the context alone, moved to `device-euclid/editor/`, same geometry and
   behaviour (Chrome against the previous build on dev.opendaw.studio).~~
   The editor added to the context: the fields of the plugin's own boxes (`fields.number(name, lane)`), a pointer by a
   path (`fields.pointer("patterns.3.groove")`), `ui.valueMenu`, a groove menu following a provider, an exclusive
   context menu, a paste target check, colours with opacity; the host styles its own value labels, a plugin MIDI
   effect shows the MIDI meter.
7. ~~**DSP and package.** `device-euclid` leaves core-wasm (byte identical module), done with step 4: a plugin with
   a schema is built by @opendaw/stock-plugins. The `.odplug` renders bit identical (core-wasm
   `plugin-package.test.ts`, three lanes into a script instrument).~~
8. ~~**Recipe.** What Euclid taught goes into moving-a-stock-device.md.~~

## 5. Checks

The checks of moving-a-stock-device.md, plus: a lane added, moved and deleted in the editor is one undo step each,
the pattern clipboard and the export to a note region behave as before, a script reading and writing lanes behaves
as before.
