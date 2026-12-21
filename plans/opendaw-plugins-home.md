# Bringing the plugins home

**Status (2026-12-11):** done in substance. The `plugins` branch merged into next-release (ed2ec4afc) and was deleted. The catalogue is served as `catalogue.json` by `@opendaw/stock-plugins`. The review loop and the local SDK repro ran (result in section 7). `stock-plugins` and `plugin-ui` are published (section 6.8 said plugin-ui stays private), `plugin-frame` stays private. Left: the reference bundle's rms variance in section 7 has no recorded cause.

The `plugins` branch (101 commits ahead of `next-release`) turns every stock device into a
plugin and runs plugin editors in sandboxed frames (plans/opendaw-plugins.md, plans/done/opendaw-plugin-ui.md). This plan
takes it to PROD quality and makes it work for SDK consumers, then it merges into `next-release`.

## 1. Goal

1. The branch passes a full code review at PROD quality: AGENTS.md, no dead code, no duplicated logic, the simplest
   abstraction that carries every caller.
2. The plugin catalogue comes from the plugins, not from `studio-adapters`.
3. An SDK consumer without Vite loads a project bundle with stock plugins and plays it back, using only published
   packages and served files.
4. The studio behaves exactly as before for the user.

## 2. Where it stands

1. The catalogue is compiled into `studio-adapters`: `StockPlugins.ts` is generated from
   `crates/stock-devices/*/plugin.json`, `PluginCatalogue` registers every box type when its module loads.
2. `EffectFactories` (core, 28 calls) and `InstrumentFactories` (adapters, 12 calls) read the catalogue at import
   time (`PluginCatalogue.factoryOf`), which is why it has to live in adapters.
3. The plugin files (`<id>/device_*.wasm`, `editor.js`, workers) are built by `@opendaw/stock-plugins` into
   `dist/plugins`. The studio serves them with a Vite plugin (`stock-plugin-assets`) and calls
   `PluginPackages.serveUnpacked(url)` at boot. Loading itself needs no bundler: the engine fetches the wasm,
   `PluginModules.load` fetches `editor.js` as text, points its shared imports at shims and imports a blob url.
4. `@opendaw/stock-plugins`, `@opendaw/plugin-ui` and `@opendaw/plugin-frame` are private. `core-wasm`'s
   `dist/wasm/plugins` holds only the three host devices (Apparat, Playfield sample, Spielwerk). An SDK consumer
   therefore finds no DSP module for a stock plugin.
5. The app imports `@opendaw/stock-plugins/src/SharedModules` (a deep import into a private package).

## 3. Phases

1. **Review to PROD quality.** A review loop over the whole branch until a pass finds nothing (section 4).
2. **SDK baseline.** A consumer repro with the published SDK, without Vite (section 5). It must play the reference
   bundle before anything of phase 3 changes, so later failures are ours.
3. **The catalogue comes home** (section 6).
4. **Local SDK.** Pack the branch's packages as tarballs, install them in the repro, the same bundle plays, and a
   bundle with stock plugin devices plays (section 7).
5. **Studio check.** The studio in Chrome: the "Editor DOM Compare" project, every editor in the page and in a
   frame, playback, undo, presets, an installed `.odplug`, the Live Room.

## 4. Review loop

1. Areas, one reviewer each, findings verified before a fix:
   1. `crates/` (abi, stock devices, engine linker).
   2. `packages/studio/core-wasm` (device linker, engine modules, workers, tests).
   3. `packages/studio/adapters` and `packages/lib/box` (plugin schemas, boxes, migrations, resolver, catalogue).
   4. `packages/studio/core` and `packages/studio/scripting` (PluginPackages, loader, factories, scripts).
   5. `packages/studio/plugin-ui`, `plugin-frame`, `stock-plugins` (editors, shared views, frame runtime).
   6. `packages/app/studio` (plugin host, frames, relays, dialogs, menus).
2. Each pass checks: correctness, AGENTS.md, sibling call sites, dead code and forwarders, duplicated patterns,
   names and locations, SDK compatibility (additive exports, unchanged defaults).
3. Fixes keep behaviour identical. Where a finding offers more than one design, agents argue the options and the
   simplest one that serves every caller wins. Product questions go to André.
4. After each pass: tsc for every touched package, the tests of every touched package, Rust tests after a change in
   `crates/`. The loop ends when a full pass finds nothing above a nit.
5. Structure findings already known:
   1. `PluginEditorContext` (the editor contract, 476 lines) lives in `studio-adapters`, the data layer.
   2. ~~`plugin-frame/scripts/build.ts` maps `studio-adapters` to four hand-listed exports, a new import only fails in
      the frame build.~~ The list is `adapters/src/frame.ts`, a module tsc checks, the build resolves the package to it.
   3. ~~24 `Plugin*` files of the plugin host lie flat in `app/studio/src/ui/devices`. The panel services of
      `ui.soundfont` and `ui.neuralAmpModel` sit in device folders (`instruments/Soundfont`, `NeuralAmp`).~~ Moved to
      `ui/plugins`, `ui/plugins/soundfont` and `ui/plugins/neural-amp`.
   4. ~~29 one-line forwarders in the studio re-export `plugin-ui`, a component has two import paths.~~ The 18 TS
      forwarders are gone, 136 files import `@opendaw/plugin-ui`. The sass forwarders stay (`@use` paths).
   5. ~~The three panel relays (`PluginFrameSoundfonts`, `PluginFrameNamModels`, `PluginFrameGrooveEditors`) repeat
      one pattern.~~ They share `PluginFramePanels` (limit, lifecycles, send on change).
   6. ~~`plugin-ui/GrooveEditor.tsx` uses `closest()` and `style.order` (moved code).~~ Left as on `main`: `closest`
      asks for any control under the pointer, `order` sorts the shown cards, a move changes no behaviour.
6. Pass 2 (2026-12-04, the catalogue change), fixed:
   1. The storage worker decodes projects without the catalogue, a stock plugin's own boxes (Euclid lanes) failed
      the Storage page and Delete Unused. `scan` sends `PluginCatalogue.json()`.
   2. A production build without the stock plugins only warned, it fails now.
   3. The plugin files carry no version: `.htaccess` revalidates `/plugins/`, `serve` fetches the catalogue with
      `no-cache`.
   4. Boot tells an unreachable catalogue (`Errors.Warning`) from one that cannot be read.
   5. A failed plugin migration said the box stays as it was, it may be migrated in part, the user is notified.
   6. A failed held YSync batch was only logged, it is rethrown after the rest applied (as `main` does).
   7. The Rust schema codec counts values like lib-box (`MAX_CELLS`).
   8. `stock-plugins/scripts/catalogue.ts` is a `Catalogue` namespace with lib-std checks, `QuantumStepper` shares one
      copy loop, the script worker gets the catalogue with its first script only, `serve` twice is a no-op or a panic.
   9. Found in the studio check: in a frame the Tuner collapsed to 160 px, `div.frame-root > *` outranked the
      editor's own width, and Zeitgeist (`width: auto`) took 8 px from the frame. The frame root now has the page's
      specificity and lays the editor out in a flex body as the device line does, every editor of the test project
      has the same size in a frame as on the page.
   10. Pass 3 (review of the pass 2 changes): editors in a frame do not shrink (`flex: none`), a failed plugin
       migration notifies once per box type instead of once per box, YSync logs every held batch that failed and
       rethrows the first, the Rust schema codec checks the depth where lib-box does (an empty object at depth 17
       is accepted by both), the storage scan reads the catalogue before it starts its worker, the script host
       sends the catalogue with every script (installing the same one again is a no-op).
7. To measure before changing: the Convolver submits its whole sample to the worker and takes the transformed IR
   (12.3 MB, `IR_FLOATS`) back inside one render block, and keeps that staging buffer per instance. Measure the
   block time of a load in the browser, then decide.

## 5. SDK baseline repro

1. A new folder `../opendaw-sdk-repro` (its own repository, outside the workspace, so nothing resolves through the
   monorepo's `node_modules`).
2. No Vite: esbuild bundles `src/main.ts`, a small node server serves the page with COOP and COEP and the copied
   package files (`studio-core` workers, `core-wasm`'s `dist`, later the plugin files).
3. The page boots the engine, loads a project bundle (`.odb`) with `Project.loadAnyVersion`, decodes its samples
   and soundfonts from the bundle, and plays it. A headless check renders a few seconds offline and compares the
   peak with an expected range, so the run can be repeated without listening.
4. Reference bundles: one from PROD with devices of every kind (instrument, audio effect, MIDI effect), a sample and
   a soundfont. `opendaw-headless` (Vite) is the template for the playback code.
5. Acceptance: the published SDK (0.0.192) plays the bundle and the offline render passes.

## 6. The catalogue comes home

Decided 2026-12-04: the catalogue arrives at runtime as `catalogue.json`, written by the same build as the plugin
files and served from the same folder, so the two cannot drift. A module export and keeping it in `studio-adapters`
were argued and rejected.

1. The stock-plugins build writes `dist/plugins/catalogue.json`: every manifest of `crates/stock-devices` with its
   schemas, pointer types by name (as in an `.odplug`). The generator moves from `studio-adapters/scripts` into
   `stock-plugins/scripts/catalogue.ts`, the generated `StockPlugins.ts` goes.
2. `PluginCatalogue` (adapters) starts empty. `install(manifests)` checks every schema (`SchemaValidation`, the device
   base of its kind), registers them and fills `stock`, `byKey` and `byBoxType`. A second install with the same
   catalogue is a no-op, another catalogue panics. `factoryOf` before install panics "no plugin catalogue is served".
3. `await PluginPackages.serve(url)` (core) fetches `catalogue.json`, installs it and sets the file base. It replaces
   `serveUnpacked` (new on this branch, nothing to deprecate). The studio awaits it in `boot.ts` before anything
   decodes a project, an SDK consumer makes the same call.
4. Nothing reads the catalogue while a module loads:
   1. `InstrumentFactories` (12) and `EffectFactories` (28) take `PluginCatalogue.stockFactory(key, rest)`, whose
      display facts (name, icon, descriptions, manual) are getters.
   2. `PluginShortcuts.Contexts` is built on first use.
   3. `core-wasm/engine-modules.ts`: the three stock plugins without a schema (Apparat, Spielwerk, Werkstatt), whose
      modules core-wasm builds, are a constant list beside `HOST_DEVICES`, a test checks it against the catalogue.
      `PLUGIN_DEVICES` becomes a lookup.
   4. `job-workers.ts` loses its fallback beside the engine, a worker's url comes from the served plugins only.
5. Other global scopes: the worklet and the offline worker already receive the schemas by message. The script worker
   gets the manifests in its execution context and installs them once.
6. Tests: a vitest setup file in adapters, core, scripting, core-wasm and app/studio installs the catalogue read
   from the crates with the generator's own reader. `generate-all-boxes.ts` reads the crates the same way.
7. `SharedModules` moves into `plugin-ui`, which is what an editor gets its shared libraries from.
8. `stock-plugins` is published: `dist/plugins` (with `catalogue.json`) and the `.odplug` files, all its
   dependencies are build dependencies. `@opendaw/studio-sdk` depends on it, so the files match the SDK version.
   `plugin-ui` stays private: it ships sources and sass, a host needs it only to show editors, which is a later step.
   `plugin-frame` stays private, the studio inlines its runtime.
9. Breaking for SDK users: `StockPlugins` is no export, `InstrumentFactories.Sorted` is `sorted()`,
   `PLUGIN_DEVICES` is `pluginDevices()`, a host must await `PluginPackages.serve(url)`. studio-adapters goes to
   0.6.0, studio-core to 0.5.0, studio-core-wasm to 0.3.0 (lerna adds its patch on publish).

## 7. Local SDK

1. A script packs every published package of the branch with `npm pack` into the repro's `tarballs/`, the repro
   installs them as file dependencies (`@opendaw/studio-sdk` pulls the rest).
2. The repro copies `@opendaw/stock-plugins/dist/plugins` next to `core-wasm`'s files and calls
   `PluginPackages.serve(url)`.
3. Acceptance: the PROD bundle of section 5 plays and renders as before, a bundle saved on the branch with plugin
   devices (Fold, Delay, Soundfont, Zeitgeist with a groove) plays and renders.
4. The README of `@opendaw/studio-sdk` documents the files to serve and the one call.

Result (2026-12-04, after pass 2): `scripts/pack-local.mjs` in the repro packs 18 packages, nothing comes from the
registry. The reference bundle (20 device types) loads and renders 658286 frames with the same peak. Its rms varies
from run to run with the published SDK too (0.123 to 0.136 left over four runs), the local SDK gave 0.127 to 0.145 over
seven. A project built through the SDK's factories (Neon, Euclid with its lane from `createBoxes`, Zeitgeist, Fold,
Delay) renders bit identical on every run. Realtime playback starts. Open: where the reference bundle's variance comes
from, a bit-exact comparison of the two SDKs needs it gone.

## 8. Not in this plan

1. Loading third-party plugins from a catalogue server (plans/opendaw-plugins.md).
2. Making the composites, the FX Bundler and Playfield plugins.
