# openDAW Plugins

Status: DRAFT 2026-12-02, analysis and plan, nothing implemented. Collects every earlier plan that touches the plugin
question and turns them into one interface.

## 1. Why

1. WebCLAP knows nothing about the host's own features: the device panel, grooves, samples, harmony, the editors.
   Our extensions (`opendaw.device-panel/1`, `opendaw.samples/1`) patch that one feature at a time.
2. Every stock instrument and effect should become an openDAW plugin, loaded at runtime when a project needs it.
   Utilities (the composites, the FX Bundler, Playfield) stay host code, making them dynamic is out of scope.
3. A plugin carries its own box schema. The host builds the box class on top of it at runtime and shares the schema
   with the engine and the Live Room before the first box of that type exists.
4. Vibe coders should build openDAW plugins that use every host feature, not only audio in and out.
5. A plugin may prepare work on other threads. It ships one or two editors (device panel, optional big view),
   a DSP wasm, and worker wasm modules the host runs for its async jobs.
6. The studio boots without any plugin. It loads a plugin only when a project or the user needs it.
7. Every step keeps the studio compilable and runnable, and the published SDK keeps working through a migration.

## 2. What exists (the plans this one builds on)

1. **Stock devices are already wasm plugins on the DSP side.**
   1. 53 Rust crates in `crates/stock-devices` build PIC side modules (`/wasm/plugins/device_*.wasm`, about 1.3 MB
      together, the engine itself 1.5 MB).
   2. `core-wasm/src/device-linker.ts` links each into the engine's memory at a host assigned base, with 30 host
      imports as the contract: events, parameters, broadcast, samples, soundfonts, fields, tables, sidechain,
      transport, bar, harmony, latency, grooves, loop area.
   3. `crates/abi` is the safe Rust shim around that boundary.
   4. Not dynamic: `engine-modules.ts` fetches and compiles all 53 at boot (`DEVICES`, `extraDevices` for host
      served ones), the box schemas live in `forge-boxes`, adapters in `studio-adapters`, editors in `app-studio`,
      the Rust registry in `crates/studio-boxes/src/registry.rs` is generated.
2. **The Rust box registry is data.** `Registry = BTreeMap<String, Schema>`: a new box type is one insert. The
   TypeScript side is not: `BoxIO.create` is a generated switch over generated classes.
3. **WebCLAP hosting** (`webclap.md`, `wclap-device-panel.md`, `wclap-midi-effect.md`, `wclap-state-bytes.md`,
   `wclap-versioning.md`, `wclap-grain-synth.md`, `webclap-ai-plugins.md`).
   1. A plugin runs in its own memory inside the worklet (`WclapBridges`), WASI shim, single threaded.
   2. Boxes: one generic device box per kind plus `WclapParameterBox` children, the plugin's state as `bytes`.
   3. Editors: the plugin's web page in a sandboxed frame on its own origin (`wclap-frame.html`, service worker),
      as device panel (`opendaw.device-panel/1`, 176 px tall) and optional big window.
   4. Distribution: OPFS, the openDAW cloud catalogue, peers in a Live Room. Versioning rules: a project pins its
      build, published builds stay resolvable, a newer build reads every older state.
   5. The AI skill (`opendaw-webclap`) lets anyone prompt a plugin, test it on open-webclap and share it.
4. **Script devices** (Werkstatt, Apparat, Spielwerk) run user code in the WASM engine. `script-views.md` (draft)
   designs their editor API: params, collections (custom data, undoable), streams (meters, scopes), note preview,
   transactions and gestures, windows, theme colours. `script-storage.md` (draft) adds a library per script.
5. **Wasm worker** (`worker.md`, phases 1 and 2 built): `@opendaw/lib-wasm-worker` runs compiled modules off the
   main thread with one call convention. Its audio side (a device asking the worker and taking the result at a
   block boundary) is designed but not built.
6. **`loading-devices-at-runtime.md`** (older): a device registry, manifests, `visitRuntimeDeviceBox`, a device
   forge. Written for TypeScript processors in the worklet, which no longer exist. Its registry and manifest ideas
   carry over, its processor part does not.

## 3. Gaps

| Requirement | Covered by | Missing |
|---|---|---|
| Host features | 30 host imports (DSP), WebCLAP extensions, script view API | One editor API for every plugin. Host features for editors (grooves, harmony, samples browser drop, presets, undo) |
| Stock devices at runtime | Side module linking | Lazy fetch and link after boot. Schemas, adapters and editors out of the build |
| Dynamic boxes | Rust registry is data | TypeScript boxes from a schema at runtime. Schemas in the project and the Live Room |
| Vibe coders | WebCLAP AI skill | A kit and skill for openDAW plugins, a test page, a catalogue |
| Threads | lib-wasm-worker (main thread side) | Audio side jobs. Worker wasm modules per plugin |

## 4. The plugin package

One folder, published as one content addressed archive like a WebCLAP bundle.

```
fold/
  plugin.json        manifest: id, version, kind, name, vendor, icon, tags, license, entry files, panel width
  schema.json        the box types the plugin owns (section 5)
  dsp.wasm           a device side module, the same ABI as the stock devices today
  workers/*.wasm     optional, one or more workers for async jobs, listed in the manifest (section 8)
  panel.js           optional, the device panel editor (lib-jsx against the plugin framework), 176 px tall
  window.js          optional, the big view
  assets/            optional, files the editors or the workers read
  manual.md          optional
```

1. **Identity.** `id` is stable for life (`opendaw.fold`), `version` follows the WebCLAP rules: a project pins its
   build, a published build stays resolvable, a newer build reads every older box and state.
2. **Kinds.** Audio effect, MIDI effect, instrument. Nothing else: utilities (the composites, the FX Bundler,
   Playfield) stay host code with their static boxes.
3. **No editor.** A plugin without `panel.js` gets the generic editor from its parameters (house knobs, groups,
   stepped values as menus), as WebCLAP tier 2.

## 5. Boxes: the plugin's own box types

The plugin's `schema.json` declares its box types in the forge format: field keys, types, defaults, constraints,
units, pointer rules. The host creates them at runtime.

1. **TypeScript.** A generic `SchemaBox` class builds its fields from a schema in `initializeFields`. `BoxIO.create`
   falls back to a schema registry before failing. `accept` calls one visitor method (`visitPluginBox`), the
   registry dispatches by box name.
2. **Rust.** The engine inserts the schema into its `Registry` when the plugin links. Box names and keys of the stock
   devices stay exactly as today, so every saved project loads unchanged.
3. **Project.** The schema comes only with its plugin, a schema without its DSP, workers and editors is useless. The
   project lists the plugin builds it uses (a `PluginRefBox` per plugin: id and version), the box names map to them.
4. **Live Room.** The plugin id travels in the same transaction as the first device box of that plugin (section 6.3).
   Peers fetch the package through the existing chain: OPFS, cloud, peer.
5. **Rules the host enforces on a plugin schema.** Keys append only, never reused with another type (the rule we
   already follow in forge-boxes). Pointers only to the host's pointer types a device may use (host, parameter
   targets, samples, soundfonts, sidechain, grooves). A plugin cannot declare box types outside its own name space.
6. **Adapters.** Section 6.4.
7. **No static plugin box classes.** Every plugin box class is generated at runtime from its schema, the stock
   plugins included. `FoldDeviceBox` and its siblings leave `studio-boxes` when their device moves (section 13).

## 6. Loading at runtime

1. The studio reads a plugin catalogue at boot (the stock plugins and the cloud catalogue, like `wclaps/index.json`):
   names, icons, kinds, tags, no wasm.
2. Opening a project lists the plugin builds its boxes need. Those are fetched and compiled in parallel, then linked.
   A loaded plugin package is cached in OPFS like every other asset, the next load reads it from there.
3. A plugin that cannot be loaded is handled like a missing asset: the project opens, the device shows a placeholder
   that keeps its data (the boxes stay as records and are written back unchanged on save), the engine skips it.
4. The engine gains "link this device module now", so a module can join after boot: a device added from the browser
   loads its plugin first, the box is created when the link is done (a short loading state on the device, as WebCLAP
   shows today).
5. Effect: the boot no longer fetches and compiles 53 modules. Offline render and the perf worker use the same loader.

### 6.1 New async locations (code scan 2026-12-03)

Today every box type is known when the code loads, so creating and decoding boxes is synchronous everywhere. With
plugins a box can only be built after its schema is registered. The scan found these places:

| Where | Code | Today |
|---|---|---|
| User adds a device | `EffectFactories`, `InstrumentFactories`, `SpotlightCreate`, device browser drop, `MasteringPanel`, `AutoEqAction` | create inside one `editing.modify` |
| Script and SDK API | `scripting` `DeviceBoxes`, `AudioEffects`, `Instruments`, `MIDIEffects`, `StudioScriptHost` | create synchronously in a script |
| Project open | `Project.ts` (`fromArrayBuffer`), `ProjectSkeleton`, `ProjectProfileService` | decode in one pass |
| Migration | `ProjectMigration`, `adapters/migration/DeviceMigration` | visits typed device boxes after decoding |
| Presets | `PresetDecoder` (3 graphs), `PresetStorage`, `PresetInspector` | decode into a scratch graph, copy |
| Clipboard and copy | `BoxGraphCopy`, `TransferRegions` | decode into a scratch graph, copy |
| DAWproject | `DawProjectImporter`, `DeviceState`, `BuiltinDevices` | decode and map device names |
| Storage | `StorageScan`, `WclapUpdates` | decode stored projects |
| Live Room | `YSync.#createBox` | builds a remote box inside the Yjs observer |
| Engine | `WasmEngine.sendUpdates`, `offline-worker` | box bytes to the worklet, decoded with the Rust registry |
| Typed checks | `Mixer`, `OfflineEngineRenderer`, `AudioUnitCapture`, `WclapBoxes`, `DeviceEditorFactory` | `instanceof` or a typed visitor on a device box |

163 call sites create a device box through a static class.

Unchanged: undo and redo (the schema of a box that existed stays registered for the session), copies of grooves and
modulators (host boxes), the utilities.

### 6.2 The rule: load, then a synchronous transaction

`editing.modify` stays synchronous, one user action stays one undo step. Every place above becomes two parts:

1. **Resolve.** Find the plugin ids the operation needs and `await plugins.ensure(ids)`.
2. **Apply.** The unchanged synchronous code, now with every schema registered.

How each place finds its ids without a schema:

1. **Creating:** the caller names the plugin (device browser, menu, script).
2. **Decoding bytes:** a box record starts with its length, creation index, name and uuid, before any field
   (`graph.fromArrayBuffer`). A name scan reads every box name without a schema. Unknown names map to plugin ids
   through the catalogue or the project's plugin list (section 5). One helper, `BoxNames.scan(bytes)`, serves
   project open, presets, clipboard, DAWproject, storage scan.
3. **Migration** runs after resolve, so it sees real boxes. Migrations of a plugin's own boxes move into the plugin
   (a newer build reads every older state).
4. **Live Room:** section 6.3.

Each of these flows already awaits something (a file, a fetch, a dialog), so the extra await adds no new kind of
waiting in the UI. Only the synchronous script API needs a change: `await openDAW.plugins.load(id)` before the
create, or a script runner that resolves the ids of a script before running it.

### 6.3 Announcement

One `PluginRegistry` per JavaScript realm. `ensure(id)` fetches the package once (one promise per id), then
announces its schemas, there can be several per plugin (the device box and boxes for its inner data):

1. **lib-box.** The schemas go into one schema registry that every `BoxGraph` factory asks (the generic `BoxIO.create`
   fallback). All scratch graphs (presets, clipboard, import) see them at once.
2. **Engine.** One message `registerPlugin {schemas, deviceBoxTypes, module}` on the same port as `sendUpdates`. The
   port keeps order, so the engine inserts the schemas into its Rust `Registry` and maps the device box type to the
   module (`set_device_box_type`) before the first box bytes arrive. No round trip.
3. **Other workers** (offline renderer, perf worker, script host) receive project bytes, not single updates. They
   use the resolve step themselves with their own registry.
4. **Live Room.** The Yjs document gets a `plugins` map (id to version), written in the same Yjs transaction as the
   first box of that plugin. A peer whose `YSync` meets an unknown box name stops mirroring the document into its
   box graph, keeps the remote updates in order, loads the plugins, then mirrors everything. The Yjs document stays
   the truth, only the mirroring waits. Local editing pauses for that moment (a short loading state).
5. **Never unregistered** during a session: undo, redo and late remote updates rely on it.

### 6.4 Adapters

1. **Rust has no adapters.** The engine reads every box generically through the `Registry` (name to schema) and finds
   a device's module by box name. A plugin is two inserts for Rust, its schemas and its box type to module mapping.
   The only box types the engine names in code are host devices (tape, MIDI output, sink), which stay.
2. **TypeScript adapters are mostly parameter tables.** A stock effect adapter (Delay: 126 lines) holds the standard
   device fields (label, enabled, minimized, host, index) and one `createParameter` per field: value mapping,
   string mapping, display name, anchor. The schema today only has `constraints` and `unit`.
3. **So the schema grows a parameter description:** mapping kind and arguments (`linear`, `exponential`,
   `powerByCenter`, `decibel`, `indices`), display format (unit, digits, a list of labels), display name, anchor.
   A generic `PluginDeviceBoxAdapter` builds the parameters from it and finds the standard device fields by the keys
   every device schema shares.
4. **Everything the host needs without an editor is data.** Automation, modulation, MIDI learn, macros, the FX
   Bundler, scripting and DAWproject export all read parameters through the adapter, so they work before any plugin
   TypeScript is loaded. Plugin TypeScript is editor code only.
5. **Extra adapter logic** (values derived for an editor, such as EQ curves) moves into the plugin's editor module.
6. **Typed checks** (`instanceof DelayDeviceBox`, `visitDelayDeviceBox`) in host code become checks on the plugin id.

## 7. Host features for plugins

The DSP side keeps the 30 host imports and grows them only by decision (memory rule: new host imports are proposed,
never added on the way). The editor side gets one API, the `host` object from `script-views.md`, used by script
views, openDAW plugin editors and, mapped onto `opendaw.device-panel/1`, WebCLAP pages.

| Feature | DSP (host import) | Editor (`host`) |
|---|---|---|
| Parameters, automation, modulation, MIDI learn, macros | exists | `params`, right click menus through hovered param |
| Custom data (patterns, partials, tables) | `observe_field`, `observe_table` | `data` collections, undoable |
| Meters, scopes, spectra | broadcast | `streams` |
| Samples and soundfonts | exists | pick, drop from the browser, waveform peaks |
| Grooves, harmony, bar, loop area | exists | read the project's grooves, key and chords |
| Sidechain inputs | exists | pick a source |
| Notes in and out (MIDI effects) | exists | preview notes |
| Latency (PDC) | exists | none |
| Presets | host side | list, save, load |
| Undo | host side | `edit`, `gesture` |
| Theme, font, panel size | host side | `color`, font bytes, width from the manifest |
| Async jobs | new (section 8) | `jobs.call` |
| Storage library | none | from `script-storage.md` |

## 8. Threads and the workers

Today a device that must do heavy preparation spreads it over many render blocks, a budget per block, so the audio
never spikes. The Convolver transforms a new impulse response a few partitions per block (about 24 blocks for 8 s),
the engine converts sample data to floats in slices per block. Worker jobs replace that workaround: the work runs
on a worker at full speed and the device takes the finished result.

1. `dsp.wasm` runs in the audio worklet, never blocks, never allocates in `process`.
2. Each worker wasm runs in a worker of its own through lib-wasm-worker, with its call convention
   (`(input, inputLength, output, outputCapacity) -> length`).
3. Editors call it directly (`host.jobs.call(name, bytes)`).
4. `dsp.wasm` talks to its workers through two new host imports, the only additions to the DSP contract in v1
   (designed in `worker.md` "Audio side"): one hands a job to a worker, one collects the result at a block
   boundary. Both name the worker, by its index in the manifest's worker list, so a plugin with two workers reaches
   either. The protocol is the plugin's own: the host passes the bytes through and never reads or changes them. Until the result is there the device stays in a defined "not ready" state (the old impulse response
   keeps playing, say). Results land in memory the plugin reserved beforehand, nothing allocates in the audio
   callback.
5. Typical jobs: impulse responses, wavetables, sample analysis, resampling, NAM model preparation.
6. Wasm threads (shared memory, pthreads) stay out of v1, as for WebCLAP. Revisit when a plugin proves the need.

## 9. Trust: stock, reviewed and untrusted

| Tier | DSP |
|---|---|
| Trusted: stock and reviewed (opendaw-commons) | linked into the engine's memory, as the stock devices today |
| Untrusted (local import) | own memory, the WebCLAP bridge pattern |

1. The same `dsp.wasm` runs in either placement. The linker decides by tier, the plugin does not know.
2. Own memory costs a copy of the audio in and out per block, which WebCLAP already pays.
3. A hanging plugin freezes the audio thread (WebCLAP blocker 2). Needs a watchdog before untrusted plugins ship.

Editors are lib-jsx for every tier. A plugin factory framework (to be built) provides the libraries and interfaces:
lib-jsx, the house components (knobs, labels, meters, menus), the `host` API of section 7. A plugin's editor is
built against the framework with those as externals and loaded with `import()`. Moving the stock editors onto the
framework is a bigger refactoring, done device by device in the stock migration.

## 10. Vibe coders

1. A Rust template and a C template for `dsp.wasm` against the device ABI, a panel template, the kit.
2. A skill like `opendaw-webclap` (`opendaw-plugin`): describe, build, check, preview, share. A check script enforces
   the schema rules, the manifest, the panel size and the absence of blocking calls.
3. A preview page that hosts one plugin with every host feature live (the open-webclap preview, extended).
4. Publishing through opendaw-commons PRs into the cloud catalogue.

## 11. WebCLAP stays

WebCLAP remains the way to run existing CLAP plugins. Its device panel and samples extensions become a mapping onto
the editor API of section 7, so a WebCLAP page and an openDAW plugin page talk the same protocol.

## 12. Implementation path

The least intrusive order: first make the existing devices load on demand without changing what they are, then
open the same path to new plugins, then move the stock devices over one at a time. After every step the studio
compiles, runs and passes its tests, every saved project opens and renders bit identical, and the published SDK
keeps working (section 13).

The key that keeps every step small: a box needs only its schema to exist, its DSP only when it plays, its adapter
and editor only when it is shown. The three load independently.

### Step 1: measure

1. Boot time, main bundle size, wasm fetched at boot, memory after boot, for an empty project and a large one.
2. These numbers are the baseline every later step is checked against.

### Step 2: DSP on demand (engine only)

1. The engine links a device module after boot (a new message, the linker code already exists).
2. A device box whose module is not linked yet is bypassed (effect) or silent (instrument). When its module arrives
   the unit rebinds, as it does on any chain edit.
3. The main thread watches the box graph for device box types, fetches and compiles each module once, and sends it
   to the engine. The offline renderer awaits every module a project needs before it renders.
4. `DEVICES` in `engine-modules.ts` stays as the table from box type to module url, it is just no longer fetched
   at boot.
5. Result: no device wasm at boot. Nothing else changes, no schema, adapter or editor moves.

### Step 3: the catalogue (data only)

1. A catalogue per stock device, generated from `forge-boxes` and `EffectFactories` at build time: id, kind, name,
   icon, tags, box types, the package url. No schemas, they come with the package.
2. Generated, so nothing is maintained twice. The device browser and menus read their entries from it, the
   factories still create the boxes as before.
3. Result: everything the studio knows about a device is in one data file. Still nothing moved.

### Step 4: boxes from a schema

1. `lib-box`: a generic `SchemaBox` that builds its fields from a schema, and a schema registry that `BoxIO.create`
   asks before it fails. `accept` of a schema box calls one visitor method, `visitPluginBox`.
2. The engine: a schema arrives with its module and goes into the Rust `Registry`.
3. Proven with one new test plugin (a gain, built in this repo, never shown in the device list): schema, box,
   engine, save, load. The stock devices still use their generated classes.

### Step 5: plugin boxes in the project and the Live Room

1. `PluginRefBox` (plugin id, version), written with the first box of that plugin.
2. Loading a project resolves its plugins (section 6.2) before it decodes the device boxes.
3. Live Room: the plugin id travels in the same transaction as the device box (section 6.3). Tested between two
   browsers with the test plugin.

### Step 6: the plugin factory framework, editors on demand

1. The framework: lib-jsx, the house components, the `host` API of section 7, and a generic adapter built from the
   schema's constraints. Published as a package, the studio provides the same instances at runtime.
2. An editor or adapter module is loaded with `import()` when a device is first shown. The test plugin gets a panel.
3. A plugin without its own editor gets the generic editor from its parameters.

### Step 7: worker jobs

1. The two host imports from section 8, the plugin's workers through lib-wasm-worker, selected by index, opaque
   bytes.
2. First user: the Convolver loads its impulse response on a worker instead of a budget per block.

### Step 8: move the stock instruments and effects, one per change

For each device, simple effects first, instruments last (the utilities stay):

1. Its schema moves from `forge-boxes` into its plugin package, box name and field keys unchanged. Its static box
   class is deleted, the box class is generated at runtime from the schema.
2. Its adapter and editor move into the package as framework modules (or it uses the generic ones).
3. Its entries leave `BoxVisitor`, `BoxAdapters`, `DeviceEditorFactory`, `EffectFactories` and the Rust registry.
4. Checked per device: create it, play it, automate it, open an old project with it, render it bit identical, open
   it in a Live Room with a peer on the previous build.

### Step 9: the studio without plugins

1. With the last device moved, the main bundle holds no device code and boot fetches no device wasm. The catalogue
   is the only thing the studio knows about devices until a project or the device browser asks for one.
2. Compare against the baseline of step 1.

### Step 10: third party

1. Own memory placement for untrusted plugins, the watchdog, the cloud catalogue for plugins, versioning, the skill
   and kit, the manual.

## 13. SDK migration

SDK users create devices through static classes (`DelayDeviceBox.create`), visit them (`visitDelayDeviceBox`), read
them through typed adapters, and run an engine that loads every device at boot. Plugin box classes are generated at
runtime, so those static classes go away. The migration lets SDK users switch before anything is removed.

1. **Steps 2 to 5 change nothing for SDK users.** The engine loads device wasm on demand on its own. One addition:
   an awaitable "everything this project needs is loaded" call, which the offline renderer uses anyway.
2. **The plugin API ships before any device moves (end of step 6).** Load a plugin by id, create its box, set and
   read fields by their schema names, visit plugin boxes through `visitPluginBox`, read parameters through the
   generic adapter. It works for the stock devices while they are still static, so SDK users can switch at once.
   With it the static classes, the typed visitor methods and `EffectFactories` entries of instruments and effects are
   marked deprecated, and a migration guide in the manual maps each old call to the new one.
3. **Types without classes.** The build can emit a type declaration from each stock plugin's schema, so SDK users
   keep typed field names. These are types only, nothing static enters the bundle.
4. **Step 8 removes the static class of each moved device**, listed in the changelog of the release that moves it.
   Utilities keep their static classes.
5. **Projects.** Box names and field keys never change, so every saved project loads in the SDK as in the studio.
   The SDK gets a plugin source: by default the openDAW cloud, configurable to a local folder for offline and
   headless use (node renders, tests).
6. **Published packages affected:** `studio-boxes`, `studio-adapters`, `studio-core`, `studio-core-wasm`, `studio-sdk`.
   `studio-scripting` addresses devices by key and keeps its API.

## 14. Decisions (2026-12-02)

1. The plugin provides its box schema, the host builds the box class on top of it (section 5).
2. Trusted plugins (stock and reviewed) link into the engine's memory like the stock devices today.
3. Editors are lib-jsx for every plugin, the plugin factory framework provides the libraries and interfaces.
4. The plugin package may contain worker wasm modules. The host registers them, `dsp.wasm` sends them jobs and takes
   the results, which replaces spreading work over render blocks (section 8). The host call selects the worker, the
   messages are opaque bytes in the plugin's own protocol.
5. Plugin box classes are generated at runtime from the schema, stock plugins included. No static classes remain.
6. Only instruments and effects become plugins. Utilities (composites, FX Bundler, Playfield) stay host code.
7. Schemas come only with their plugin package, never as separate data. Building a plugin box always waits for its
   plugin (section 6.2).
8. Loaded plugins are cached in OPFS like all other assets. A missing plugin is handled like a missing asset: the
   project opens with a placeholder, the engine skips the device.

## 15. Open questions

None.
