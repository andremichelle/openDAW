# Upgrading an SDK consumer to the plugin release

**Status (2026-12-11):** done: a guide, published with the plugin release (SDK 0.1.x on npm 2026-12-09, now 0.1.4). `packages/studio/sdk/MIGRATION.md` is the copy shipped with the SDK.

For apps built on `@opendaw/studio-sdk` 0.0.192 or older. The stock devices are plugins now: their box classes,
adapters and DSP modules leave the SDK packages and arrive at runtime from `@opendaw/stock-plugins`.

## 1. What changes

1. Package versions, at least: `studio-adapters` 0.6.0, `studio-core` 0.5.0, `studio-core-wasm` 0.3.0, new
   `@opendaw/stock-plugins`, which the SDK depends on.
2. The host's build tool serves the runtime files through the SDK's wrapper, and the app awaits one call before it
   creates or loads a project.
3. The stock device box classes (`DelayDeviceBox`, `NeonDeviceBox`, `SamplerZoneBox`, `EuclidLaneBox` and the other
   46) are no longer in `@opendaw/studio-boxes`. A stock device is a `SchemaBox` whose `name` is the old class name.
4. Their adapters (`DelayDeviceBoxAdapter` and so on) are gone. Every stock device has one of
   `PluginAudioEffectAdapter`, `PluginMidiEffectAdapter`, `PluginInstrumentAdapter`, with its parameters read from its
   schema.
5. Renamed: `InstrumentFactories.Sorted` is `InstrumentFactories.sorted()`, `PLUGIN_DEVICES` (core-wasm) is
   `pluginDevices()`. `StockPlugins` is no export any more.
6. Plugin workers (heavy work a device hands off the audio thread, the stock Convolver's impulse response) need
   the worker script `engine/wasm-job-worker.js`. The SDK serves it and `SdkAssets.install` passes it on, an app
   that installs the engine itself passes it as `jobWorkerUrl`.
7. New, optional: plugins from an `.odplug` file (built with `@opendaw/plugin-kit`) install with
   `await PluginPackages.install(archive)` after `SdkAssets.install()`, their devices are created with
   `PluginFactories.effect(manifest)` or `PluginFactories.instrument(manifest)`.
8. Unchanged: project files. The box names and fields are the same, projects saved with an older SDK load and sound
   the same. `InstrumentFactories.Neon`,
   `EffectFactories.AudioNamed.Fold`, `project.api.createInstrument` and `insertEffect` work as before.

## 2. Steps

1. Update `@opendaw/studio-sdk` and run `npm install`. `@opendaw/stock-plugins` comes with it. The wrappers of step 2
   find the runtime files through the SDK's own dependencies, so npm, pnpm and Yarn work without the app listing
   `studio-core`, `studio-core-wasm` or `stock-plugins` itself. An app that lists `studio-core` or `studio-core-wasm` itself keeps
   them at the versions the SDK depends on: the runtime files come from the SDK's copies, the app's own code from its.
2. Add the SDK's wrapper to your build tool, it serves the runtime files (workers, engine, stock plugins) under
   `/opendaw` from the installed SDK version: `openDAW()` from `@opendaw/studio-sdk/vite`, `OpenDAWWebpackPlugin` from
   `@opendaw/studio-sdk/webpack`, `withOpenDAW(config)` from `@opendaw/studio-sdk/next`, or
   `npx opendaw-sdk copy <folder>` before the build of any other tool. Remove your own copies of the core-wasm and
   core files.
3. Replace your `Workers.install`, `WasmEngine.install` and plugin setup with one call, before the engine starts and
   before any project is created or loaded:
   ```ts
   import {SdkAssets} from "@opendaw/studio-sdk"

   await SdkAssets.install()
   ```
   An unreachable plugin folder raises an `Errors.Warning` (show "network issue, reload"), anything else is a bug.
   An app that installs the engine itself instead calls `NamWasm.install(url)` with the url of
   `@opendaw/nam-wasm/nam.wasm`, studio-core no longer resolves it from its own location, and passes
   `jobWorkerUrl` (the url of `@opendaw/lib-wasm-worker/worker.js`) to `WasmEngine.install`. Without it every
   plugin worker is refused: the Convolver computes its impulse response on the audio thread, a third-party device
   that needs its worker stays silent.
4. A worker of your own that decodes projects installs the catalogue too: send it `PluginCatalogue.json()` from the
   main thread and call `PluginCatalogue.install(JSON.parse(json))` in the worker before it decodes. The engine
   worklet, the offline renderer and the script worker need nothing, the SDK sends it to them.
5. Replace the device classes in your code:
   1. `box instanceof DelayDeviceBox` becomes `box.name === "DelayDeviceBox"`.
   2. A parameter is read from the adapter's schema parameters:
      `SchemaParameters.knob(adapter.parameters, "feedback")` for a number, `SchemaParameters.toggle(...)` for a
      boolean. Both return the same `AutomatableParameterFieldAdapter` as before.
   3. A plain field (not automatable) is `PluginBoxes.fieldAt(box, "path.to.field")`.
   4. Creating a device stays `project.api.insertEffect(host, EffectFactories.AudioNamed.Delay)` or
      `createInstrument(InstrumentFactories.Neon)`. Do not stage the boxes yourself.
6. Apply the two renames of 1.5.
7. Run your app with a project from the old version and one you create new, play both and render both.

## 3. Checks before you ship

1. `catalogue.json` loads from the served folder (network tab, status 200, no cache issue after an update).
2. A project with stock devices plays in realtime and renders offline.
3. The app's type check passes with no import from `@opendaw/studio-boxes` that names a removed device box.
4. The runtime files come from the wrapper, not from a committed copy, so the next SDK update brings its files along.
   A committed copy misses files added later, `engine/wasm-job-worker.js` is one.
5. The console shows no line "worker ... is not available" while a project with a Convolver plays and renders.

## 4. Verified on our side

The repro in `../opendaw-sdk-repro` runs both cases against the packed packages of this branch (`scripts/pack-local.mjs`):
a PROD project bundle with 20 device types loads, plays and renders, and a project built through the factories
(Neon, Euclid, Zeitgeist, Fold, Delay) renders the same on every run.

The checks in `../opendaw-sdk-bundlers` build one app with vite, webpack, Next.js (webpack and turbopack), esbuild
and parcel, each in development and as a production build, render it offline and play it in realtime. The vite
setup also installs two plugins from `.odplug` files: a tremolo whose depth changes the level, and an effect whose
DSP gets its gain from its own worker, checked offline and in realtime. Copies of the vite setup are installed with
pnpm and with Yarn Plug'n'Play, without listing `@opendaw/stock-plugins` (2026-12-08, all 18 runs pass).
