# Fold end to end: the reference plugin

**Status (2026-12-11):** done, all eight steps shipped. Installing from the studio's interface and keeping a plugin in OPFS are done too (plans/opendaw-plugins-open.md, phase 4). Sections 1 and 4 describe the state before the work.

Fold is the first stock device that became a plugin (commit 4b65ecb7b): its box comes from `schema.json`, the catalogue
carries a copy, old projects, presets, the Live Room and scripts are unchanged. It is not yet one self-contained plugin.
This plan finishes Fold as the reference every other device copies (plans/opendaw-plugins.md, steps 7 and 9).

## 1. Where Fold is today

| Part | Place |
|---|---|
| Manifest, schema | `crates/stock-devices/device-fold/plugin.json`, `schema.json` |
| DSP | the crate `device-fold`, built into `core-wasm/dist/wasm/plugins/device_fold.wasm` |
| Editor | `app/studio/src/ui/devices/audio-effects/FoldDeviceEditor.tsx`, a chunk of the app build |
| Catalogue copy | generated `studio/adapters/src/plugins/StockPlugins.ts` |
| Script declaration | generated `studio/scripting/src/PluginApi.ts` |

Missing: a version, the editor inside the plugin, `types.d.ts`, a packer, a loader for `.odplug` files.

## 2. The goal

1. **One folder holds Fold.** `crates/stock-devices/device-fold/`: manifest with a version, schema, DSP source, editor
   source, its styles.
2. **One build makes every artefact.** From that folder: `dsp.wasm`, `editor.js`, `types.d.ts` and
   `opendaw.fold-1.0.0.odplug` with all of them inside.
3. **One way to load a plugin.** The studio runs Fold from its unpacked files (stock) or from its `.odplug` (any
   plugin) through the same loader: schema checked against the catalogue copy, DSP linked, editor imported.
4. **Same behaviour.** Fold from the `.odplug` and Fold from the unpacked files render bit identical, save the same
   bytes, show the same editor.

## 3. The editor contract

1. **The host draws the device.** Header (icon, name, power, menu, preset button), the device menu, the peak meter
   and the frame stay host code, as for every device today. The plugin's editor draws only the controls area, like a
   WebCLAP panel. A trusted plugin's editor runs in the studio's page, without a frame.
2. **`editor.js` is an ES module** with one export:
   `export default (context: PluginEditorContext) => HTMLElement`.
3. **`PluginEditorContext`** is the plugin framework, the whole surface a plugin editor may use:
   1. `lifecycle`: owns everything the editor subscribes to.
   2. `parameters`: the knobs and switches from the schema, by field name (`SchemaParameters`).
   3. `fields`: the plugin box's plain fields by name, read and written through `edit(...)`, one undo step.
   4. `ui`: the house controls, `knob`, `toggle`, `radioGroup`, `canvas` (a painter with device pixel ratio and
      redraw on change), `meter`.
   5. `theme`: the house colours (`Colors`) and the display paint.
   6. `fields`, `edit` and `box` for what the parameters do not cover. Pure libraries an editor draws with (Fold uses
      `wavefold` and `dbToGain` of lib-dsp) are bundled into `editor.js`, they hold no studio state.
4. **Libraries.** `editor.js` is built against `@opendaw/lib-jsx`, `lib-std`, `lib-dom` and the framework types. It
   does not bundle them: at load the host hands the studio's own instances to the module (section 5).
5. **Styles** are compiled into `editor.js` and adopted on load, scoped by the editor's root class, as today.

## 4. The folder and the build

```
crates/stock-devices/device-fold/
  plugin.json        id opendaw.fold, version 1.0.0, kind, name, icon, tags, manual, entry files
  schema.json
  Cargo.toml, src/   the DSP crate, unchanged
  editor/
    FoldEditor.tsx   the controls area, against PluginEditorContext only
    FoldEditor.sass
```

1. **`dsp.wasm`:** built from the plugin's crate by the stock plugins package, no longer by `core-wasm`. The engine
   holds no plugin code, it gets `dsp.wasm` from the loaded plugin.
2. **`editor.js`:** an esbuild build per plugin with an editor. Imports of the shared libraries resolve to the
   instances the host hands over, nothing of them is bundled. Sass is compiled in.
3. **`types.d.ts`:** generated from the schema, a typed view of the box for SDK users (field names to field
   classes, ranges and descriptions as doc comments), next to the script declarations.
4. **The packer:** `opendaw.fold-1.0.0.odplug`, a `.tar.gz` of `plugin.json`, `schema.json` (pointer types by name),
   `dsp.wasm`, `editor.js`, `types.d.ts`. Its content hash names it in the cache.
5. **Output:** a package of its own, `@opendaw/stock-plugins`, builds every stock plugin: the unpacked files the
   studio serves and loads, and the `.odplug` files for SDK users (plans/opendaw-plugins.md, section 13). Nothing of a
   plugin is in `core-wasm` or in the studio's build.

## 5. The loader

1. **`PluginPackages.install(bytes)`** reads an `.odplug`: unpacks with the tar reader of `WclapBundles`, reads the
   manifest, converts the schema's pointer names, compares it with the catalogue copy (a difference is reported, the
   file wins, decision 7), registers the schema, keeps the files in OPFS like every other asset.
2. **Unpacked stock plugins** go through the same path, their files fetched one by one instead of from the archive.
3. **DSP:** the engine's device request (`fetchDevice`) is answered from the loaded plugin's `dsp.wasm`, workers from
   its `workers/`.
4. **Editor:** `editor.js` is imported from a blob URL. The host gives the module the shared libraries through the
   framework object before the first import (an import map is fixed once the page has loaded modules, so the module
   reads them from the framework instead).
5. **`PluginEditors`** asks the loader for a plugin's editor, so Fold's editor no longer has an entry in the studio.

## 6. Steps

Each step keeps the studio working and ends with its tests.

1. ~~**Version.** `plugin.json` gets `version`, the catalogue carries it.~~ Stock plugins keep loading their newest
   build (decision 10). The project records nothing (decision 13).
2. ~~**Framework.** `PluginEditorContext` with the parts of section 3.3, implemented by the host on the existing
   components. Fold's current editor rewritten against it, still inside the studio, to prove the surface is enough:
   the editor looks and behaves as before (Chrome check against screenshots of today).~~
3. ~~**Editor in the plugin.** The editor moves to `device-fold/editor/`, the esbuild build makes `editor.js`, the
   studio loads it at runtime (section 5.4). The studio compiles nothing of Fold anymore.~~
4. ~~**The stock plugins package.** `@opendaw/stock-plugins` builds Fold's `dsp.wasm` and `editor.js` and serves them,
   `core-wasm` stops building `device-fold`.~~
5. ~~**Types.** `types.d.ts` generated from the schema, checked like the generated catalogue.~~
6. ~~**Packer.** `opendaw.fold-1.0.0.odplug` from the folder. A test unpacks it and compares every file with the
   unpacked build.~~
7. ~~**Loader.** `PluginPackages.install` and the unpacked path behind one interface. Fold runs from the `.odplug` in
   a test and in Chrome, bit identical to the unpacked Fold: render, saved bytes, editor.~~ Installing from the
   studio's interface and keeping an installed plugin in OPFS across reloads shipped later (plans/opendaw-plugins-open.md, phase 4).
8. ~~**Template.** The folder layout, the build entries and the checks written down as the recipe for the next device.~~
   `packages/studio/stock-plugins/docs/moving-a-stock-device.md`.

## 7. Checks for every step

1. Type check and tests of every touched package, coverage 100 percent for new and rewritten files.
2. Fold renders bit identical before and after (core-wasm render tests).
3. Old projects with Fold, presets, a Live Room with a peer on the previous build: as in commit 4b65ecb7b.
4. Chrome: open an old project, play, edit, undo, add Fold, add a preset.

## 8. Decisions (2026-12-03)

1. A plugin's editor draws only its controls area, like a WebCLAP panel. Trusted plugins run without a frame.
2. When the migration is done the studio compiles no plugin: every editor, every DSP module, every worker is loaded.
   Stock editors load as `editor.js` like any other plugin's.
3. The stock plugins are built by their own package, `@opendaw/stock-plugins`. Nothing of a plugin stays in
   `core-wasm` or in the studio's build.
4. Fold's first version is `1.0.0`.
