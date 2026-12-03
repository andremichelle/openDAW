# Moving a stock device to a plugin

The recipe for turning a stock device into a stock plugin, written from Fold (`crates/stock-devices/device-fold`,
plans/opendaw-plugin-fold.md). One device per pull request. Old projects, presets, Live Room peers on the previous
build and renders must stay identical: every check at the end proves one of these.

## The finished folder

```
crates/stock-devices/device-<name>/
  plugin.json        id, key, version, kind, name, icon, brief, description, manual, tags, boxType, module, editor
  schema.json        the device's box type, pointer types by name
  Cargo.toml, src/   the DSP crate, unchanged
  editor/
    <Key>Editor.tsx  default export (context: PluginEditorContext) => HTMLElement, the controls area only
    <Key>Editor.sass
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
   audio effects only, an instrument or a MIDI effect adds its kind to `KINDS` first. A string field with `values`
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
   and `dist/odplug/<id>-<version>.odplug`. Nothing else is registered by hand: the catalogue (`StockPlugins.ts`), the
   docs, the types and the package come from the folder.

## A device with its own boxes (Euclid)

1. `schema.json` lists every box type the device owns (Euclid: the device and `EuclidLaneBox`). Convert the forge
   schemas to JSON with pointer names instead of typing them, a hundred fields leave no room for slips.
2. Code that created or read the extra boxes works on them by field name. The script API moves into the plugin's
   script module (`script/<Key>Script.ts`, `script/script.d.ts`), its migrations into `migrate/<Key>Migrate.ts`.
3. A migration fixture of a deprecated field must hold the field as the old build stored it: the current build reads
   a deprecated field but never writes it, so write the fixture with the schema without the `deprecated` mark.
4. The all-boxes fixture and the Rust schema fixture carry the plugin's other box types too.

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
   (like `core-wasm/test/plugin-package.test.ts`).
7. **Chrome:** the editor looks and behaves as before (compare screenshots, edits, undo), the device sounds as before,
   its module and editor load from `/plugins/<id>/`, no console errors.
