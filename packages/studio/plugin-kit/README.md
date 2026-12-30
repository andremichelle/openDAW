# @opendaw/plugin-kit

Build openDAW plugins: devices that appear in openDAW's device browser next to the stock devices, with their DSP
in Rust (compiled to WebAssembly) and an optional editor in TypeScript. A plugin ships as one `.odplug` file.

The full guide is [Create a plugin](https://opendaw.community/manuals/create-a-plugin) on the openDAW Community, the TypeScript and Rust
reference are the [plugin docs](https://dev.opendaw.studio/docs/plugins/). An AI agent that supports skills installs the
guide with `npx skills add andremichelle/open-odplugs -g`.

## Requirements

1. Node 20 or newer.
2. Rust nightly with the standard library sources: `rustup toolchain install nightly --component rust-src`. A plugin
   with workers also needs `rustup target add wasm32-unknown-unknown`.
3. Optional: `wasm-opt` from binaryen (`brew install binaryen`), it makes the module smaller and faster. Without it
   the build warns and packs the module unoptimised.

## Start

```
npx -p @opendaw/plugin-kit opendaw-plugin init my-gain com.example.gain "My Gain"
cd my-gain
npm install
npm run build
```

`init` writes an audio effect with one parameter. `npm run build` writes `dist/<id>-<version>.odplug`.
`npm run check` type-checks the editor.

## The files of a plugin

1. `plugin.json`: the manifest. `id` is yours (a letter, then lower case, digits, `.`, `_`, `-`), it never changes. `version` is
   `major.minor.patch`. `kind` is `audio-effect`, `midi-effect` or `instrument`. `boxType` is `<id>:<Name>DeviceBox`.
   `module` names the DSP file, `editor` the editor file (leave it out for the generic controls). `name`, `brief`,
   `description`, `icon` (an openDAW icon name) and `tags` show in the device browser.
2. `schema.json`: the device's box, the data a project stores. Fields 1 to 5 are the same for every device of a kind,
   keep them. Your fields start at 10. A `float32` field with `pointerRules` accepting `Automation` is a parameter:
   it can be automated and modulated, `constraints` gives its range and `parameter` its display. Every box name
   starts with your id. Field keys and types never change once a version is out, add new keys instead.
3. `src/lib.rs`: the DSP. `bind_parameter(&[key])` in `init` binds a field, `parameter_changed` receives its value,
   `process_audio` writes the output for the samples `block.s0` to `block.s1`. The crates `abi`, `dsp` and `math`
   come with this package. The module is linked into openDAW's audio engine, keep it free of allocation in `process`.
4. `editor/index.tsx`: a function from the editor context to an element. `context.parameters.number("name")` gives a
   parameter, `DefaultFactory.of(context)` builds knobs, labels, buttons and canvases from `@opendaw/plugin-ui`.
   Styles go in `editor/Editor.sass`, imported with `?inline`. The editor runs in a sandboxed frame.
5. `migrate/index.ts` (optional, `"migrate": "migrate.js"` in plugin.json): upgrades boxes saved by an older version.
   Its default export gets a context and the box, typed `PluginSandboxMigrations.Migrate` from
   `@opendaw/studio-adapters`: `context.field(box, "path")` reads and writes a value (`getValue`, `setValue`),
   `context.remapAutomation(field, unit => ...)` maps the automation of a parameter, `context.remapModulations(field,
   depth => ...)` the modulation depths aimed at it. It runs in a sandbox on a copy of the values when a project or
   preset opens, openDAW writes back what it changed. It must give the same answer for the same values and change
   nothing the second time, keep a `version` field for that.
6. `import/index.ts` (optional, an instrument with `"accepts": ["soundfont"]` and `"import": "import.js"`): a soundfont
   dropped on the device. Its default export is a `PluginImport` from `@opendaw/studio-adapters`: `soundfont(services,
   bank, name, existing)` resolves with what writes the soundfont into the device (`Option.wrap(context => ...)`), or
   `Option.None` when the user cancelled. It runs in a hidden frame with the editor's context and services, its edits
   and the new device are one undo step.
7. `workers/<name>/` (optional, `"workers"` or `"editorWorkers"` in plugin.json): heavy work off the audio thread and
   off the page. `"editorWorkers": ["my_worker.wasm"]` is built from the crate `workers/my-worker` (its own Cargo.toml
   with an empty `[workspace]`). A worker exports `memory`, `alloc(length) -> pointer` and its methods
   `method(input, length, output, capacity) -> written`, a negative result is an error. It gets no imports, it only
   computes on what it is sent. The editor calls it with `context.wasmWorker("my_worker.wasm").call("method", bytes,
   {maxResultBytes})`, the DSP module through `"workers"` and the job functions of the abi crate.
8. `presets.json` (optional, `"presets": "presets.json"` in plugin.json): the presets the plugin brings along, listed by group in
   the preset menu of its device. The build checks them against `schema.json`, the
   [guide](https://opendaw.community/manuals/create-a-plugin/presets) describes the format.
9. `script/index.ts` (optional, `"script": "script.js"` in plugin.json): the device in openDAW's scripts. Scripts see
   every field by its schema name without it, a script module adds more (`export default (context: PluginScriptContext,
   facade) => ...`, `context.bind`, `context.collect`, getters on `facade`), it must not bind a field the schema
   already shows. A script that uses a plugin from a file runs in a sandbox: no network, no storage of the studio.
   Scripts reach the device as `unit.instrument` (or an effect) with `key` from plugin.json and add one with
   `project.addInstrumentUnit(key)`, `unit.addAudioEffect(key)` or `unit.addMIDIEffect(key)`. openDAW's script types
   do not list plugins from a file, put `// @ts-expect-error` above such a call.

## Install

In openDAW: the dashboard's odPlug tab, Install openDAW Plugin below the list. openDAW warns that a plugin's code runs sandboxed and
can change its own devices, keeps it for the next start and lists it in the device browser. The tab lists the installed plugins, Remove Plugin in a plugin's context menu takes it out at the next start, projects that use it show its devices as unavailable.

An app built on `@opendaw/studio-sdk` installs one with `await PluginPackages.install(archive)` after
`SdkAssets.install()`, and creates its device with `PluginFactories.effect(plugin.manifest)` or
`PluginFactories.instrument(plugin.manifest)`.

## Updating a plugin

Raise `version`. Add fields with new keys, never reuse or retype a key. In openDAW a project keeps the version it was
saved with until its user updates the device, which reads the older version's fields with the new one. An app built on
`@opendaw/studio-sdk` that installs only the new version opens projects of the older one with it.
