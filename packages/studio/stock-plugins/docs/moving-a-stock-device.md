# Moving a stock device to a plugin

The recipe for turning a stock device into a stock plugin, written from Fold (`crates/stock-devices/device-fold`,
plans/done/opendaw-plugin-fold.md). One device per pull request. Old projects, presets, Live Room peers on the previous
build and renders must stay identical: every check at the end proves one of these.

## The finished folder

```
crates/stock-devices/device-<name>/
  plugin.json        id, key, version, kind, name, icon, brief, description, manual, tags, boxType, module, editor,
                     script, migrate, shortcuts
  schema.json        the device's box type and the plugin's other box types, pointer types by name
  Cargo.toml, src/   the DSP crate, unchanged
  editor/
    <Key>Editor.tsx  default export (context: PluginEditorContext) => HTMLElement, the controls area only
    <Key>Editor.sass
  script/            optional, <Key>Script.ts and script.d.ts: the script API when the schema cannot give it
  migrate/           optional, <Key>Migrate.ts: upgrades the plugin's older boxes
```

## Steps

1. **schema.json.** Write the box type exactly as the forge schema had it: the same class name, the same field keys,
   types, names, defaults and constraints, pointer types by name. Keys 1 to 5 are the common fields of the kind
   (effects: host, index, label, enabled, minimized; instruments: host, label, icon, enabled, minimized). Move the
   adapter's parameter facts into `parameter` (`name`, `curve`, `labels`, `fractionDigits`, `anchor`, `unit`,
   `description`). `version` in plugin.json is `1.0.0`.
2. **Remove the static box.** Delete the forge schema (`forge-boxes/src/schema/devices`), run `npm run build` (it
   regenerates studio-boxes and `crates/studio-boxes/src/registry.rs`), delete the device's `*BoxAdapter` and its entry
   in `BoxAdapters`, its entry in `DeviceManualUrls` (the manifest's `manual` replaces it). The generic adapters
   (`PluginAudioEffectAdapter`, `PluginInstrumentAdapter`, `PluginMidiEffectAdapter`) take over.
3. **Create through the schema.** Every place that created the box creates it with `PluginDevices.createEffect` or
   `createInstrument` and sets fields by name (`box.field("drive")`): the device factory (`core/src/EffectFactories`,
   `adapters/src/factories/InstrumentFactories`, `PluginCatalogue.factoryOf(key)` for the menu facts), the scripting
   `DeviceBoxes`, `DeviceBenchmark`, the core-wasm test helper. Code that tested `instanceof <Name>DeviceBox` tests
   the schema box class and its `name`.
4. **Script facade.** The script declaration is generated from the schema (`scripting/scripts/plugin-api.ts` into
   `PluginApi.ts`), the facade in `scripting/src/impl/devices` implements it on the schema box. The generator knows
   audio and MIDI effects, an instrument adds its kind to `KINDS` first. A plugin with a script module
   (`script/<Key>Script.ts`) extends the generated facade, its `script.d.ts` replaces the generated declaration. A string field with `values`
   becomes a union of them, a `unipolar` number `unitValue`, so the declaration stays the hand-written one.
5. **Editor.** Rewrite the editor against `PluginEditorContext` alone: parameters and fields by name, `ui.knob`,
   `ui.toggle`, `ui.radioGroup`, `ui.dropDown`, `ui.canvas`, `theme`, `edit`. A control the context lacks is added
   to it (Waveshaper added `ui.dropDown`), never imported from the studio. No studio imports beyond lib-std, lib-jsx
   and lib-dom (the shared libraries), pure helpers are bundled. Move it to `editor/`, name it in plugin.json
   (`"editor": "editor.js"`), delete the studio's editor and its `DeviceEditorFactory` entry. Same geometry as before.
6. **DSP.** Remove the crate from `DEVICE_CRATES` in `core-wasm/build-wasm.sh`. `@opendaw/stock-plugins` builds every
   stock device with a `schema.json` (`scripts/dsp.ts`, the engine's flags), the engine fetches it through
   `PluginPackages`. A worker the device uses is listed in `workers` and built the same way.
7. **Build.** `npm run build -w @opendaw/stock-plugins` writes `dist/plugins/<id>/` (module, editor.js, types.d.ts)
   and `dist/odplug/<id>-<version>.odplug`. Nothing else is registered by hand: the catalogue
   (`dist/plugins/catalogue.json`, which the studio serves), the docs, the types and the package come from the folder.

## A device with its own boxes (Euclid)

1. `schema.json` lists every box type the device owns (Euclid: the device and `EuclidLaneBox`). Convert the forge
   schemas to JSON with pointer names instead of typing them, a hundred fields leave no room for slips.
2. Code that created or read the extra boxes works on them by field name. The script API moves into the plugin's
   script module (`script/<Key>Script.ts`, `script/script.d.ts`), its migrations into `migrate/<Key>Migrate.ts`.
3. A migration fixture of a deprecated field must hold the field as the old build stored it: the current build reads
   a deprecated field but never writes it, so write the fixture with the schema without the `deprecated` mark.
4. The all-boxes fixture and the Rust schema fixture carry the plugin's other box types too.
5. The editor reaches the other boxes through the context only: `boxes` (collect, append, move, remove in a
   collection field), `fields.number(name, box)` for their fields, `fields.pointer("patterns.3.groove")` for a pointer
   inside an array. Never import a class from lib-box: the editor bundles its own copy, `instanceof` fails across it.
   `import type` is fine.

## A MIDI effect (Euclid)

1. The kind is `midi-effect`. The generic adapter (`PluginMidiEffectAdapter`), the factories and the script facade
   handle it, the host draws the MIDI meter.
2. Keys of the editor go into plugin.json (`"shortcuts": {"delete-lane": {"code": "DeleteAction", "description": …}}`)
   and are bound with `shortcuts.on(element, id, action)`. They are listed under the plugin's key in lower case, the
   key the studio stored rebound keys under before, so a user's rebinding survives.
3. Clipboard entries keep their type names (`euclid-lane`, `euclid-pattern`), so what was copied with the previous
   build still pastes.

## The editor

1. Only lib-std, lib-jsx and lib-dom are shared, everything else the editor imports is bundled (lib-dsp helpers are
   fine). The built `editor.js` imports nothing else: check its `from` lines.
2. No studio sass. The host styles the controls it hands out (value labels, menus), the editor's sass lays out its own
   elements, grid placement by classes, never inline styles. Copy a mixin's few lines when a list or frame needs it.
3. Colours and fonts come from `theme` (`theme.color("shadow", 0.6)`, `theme.font(size)`), also for a canvas.
4. Pure helpers move into `editor/`, their tests into `stock-plugins/src/test/`.
5. A control the context lacks is added to the context and its host, with a test where it is not a DOM wrapper.

## Checks

1. Type-check and tests of every touched package, 100 percent coverage of new and rewritten files.
2. **Old projects:** write the fixtures with the generated class before deleting it. A project saved by the previous
   build (like `adapters/src/plugins/fixtures/WaveshaperProject.od` with its checksum) opens and saves byte identical.
   Regenerate the Rust fixtures (`UPDATE_FIXTURES=1` on `SchemaEncoding.test.ts`) and `test-files/all-boxes.od`
   (`npm run generate-all-boxes -w @opendaw/studio-adapters`): every box keeps its fields, only the ids of the boxes
   after the moved one shift, and the Rust tests pass.
3. **Renders:** the core-wasm render and parameter parity tests of the device pass unchanged, the module built by
   `@opendaw/stock-plugins` is byte identical to the one core-wasm built (`shasum` both before removing the crate).
4. **Live Room:** a peer on the previous build and a peer on this build edit the device together (like
   `core/src/ysync/WaveshaperPluginRoom.test.ts`).
5. **Presets and scripts:** the device's presets load, a script creates and edits it (scripting tests).
6. **Package:** the `.odplug` unpacks to the built files (`stock-plugins` tests), the device runs from it bit identical
   (like `core-wasm/test/plugin-package.test.ts`). A MIDI effect plays into a script instrument whose level tells
   which notes sound, check the peak catches silence.
7. **Chrome:** the editor looks and behaves as before, against the previous build on dev.opendaw.studio: compare
   every element's position, size, font and colours (a script over both editors), then edits, menus, clipboard,
   shortcuts, playback and undo. Its module and editor load from `/plugins/<id>/`, no console errors.
