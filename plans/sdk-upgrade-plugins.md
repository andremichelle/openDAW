# Upgrading an SDK consumer to the plugin release

For apps built on `@opendaw/studio-sdk` 0.0.192 or older. The stock devices are plugins now: their box classes,
adapters and DSP modules leave the SDK packages and arrive at runtime from `@opendaw/stock-plugins`.

## 1. What changes

1. Package versions: `studio-adapters` 0.6.0, `studio-core` 0.5.0, `studio-core-wasm` 0.3.0, new
   `@opendaw/stock-plugins`, which the SDK depends on.
2. The host serves the stock plugins and awaits one call before anything creates or loads a project.
3. The stock device box classes (`DelayDeviceBox`, `NeonDeviceBox`, `SamplerZoneBox`, `EuclidLaneBox` and the other
   46) are no longer in `@opendaw/studio-boxes`. A stock device is a `SchemaBox` whose `name` is the old class name.
4. Their adapters (`DelayDeviceBoxAdapter` and so on) are gone. Every stock device has one of
   `PluginAudioEffectAdapter`, `PluginMidiEffectAdapter`, `PluginInstrumentAdapter`, with its parameters read from its
   schema.
5. Renamed: `InstrumentFactories.Sorted` is `InstrumentFactories.sorted()`, `PLUGIN_DEVICES` (core-wasm) is
   `pluginDevices()`. `StockPlugins` is no export any more.
6. Unchanged: project files. The box names and fields are the same, projects saved with an older SDK load and sound
   the same. `InstrumentFactories.Neon`,
   `EffectFactories.AudioNamed.Fold`, `project.api.createInstrument` and `insertEffect` work as before.

## 2. Steps

1. Update `@opendaw/studio-sdk` and run `npm install`. `@opendaw/stock-plugins` comes with it.
2. Serve `node_modules/@opendaw/stock-plugins/dist/plugins` as a whole folder from your own origin, for example
   `/opendaw-plugins`. Copy it in your build step, so the files always match the installed SDK, never by hand. It holds
   `catalogue.json` and one folder per plugin (DSP module, editor, workers).
3. Before the engine starts and before any project is created or loaded:
   ```ts
   import {PluginPackages} from "@opendaw/studio-core"

   await PluginPackages.serve("/opendaw-plugins")
   ```
   A second call with the same url does nothing, another url panics. An unreachable folder raises an
   `Errors.Warning` (show "network issue, reload"), anything else is a bug to report.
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
4. The served folder is copied by the build, not committed, so the next SDK update brings its files along.

## 4. Verified on our side

The repro in `../opendaw-sdk-repro` runs both cases against the packed packages of this branch (`scripts/pack-local.mjs`):
a PROD project bundle with 20 device types loads, plays and renders, and a project built through the factories
(Neon, Euclid, Zeitgeist, Fold, Delay) renders the same on every run.
