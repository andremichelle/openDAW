# openDAW Plugins

**Status (2026-12-11):** partly done. Steps 1 to 4, 6 and 7 shipped: every stock instrument and effect is a plugin, the script devices (Werkstatt, Apparat, Spielwerk), the WebCLAP hosts, Tape, MIDI Output, Playfield and the composites stay host code. Step 5 is done except the px sizing, step 9 has install, OPFS and sandboxed editors, scripts, migrations and imports (plans/opendaw-plugins-open.md). Left: the Live Room placeholder swap (step 9.6), the step 8 boot comparison, the watchdog and the cloud catalogue (step 9.1, the third party model decided 2026-12-05 is desktop style, no isolated DSP).

Collects every earlier plan that touches the plugin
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

A plugin is one file: `<id>-<version>.odplug`, a `.tar.gz` archive like a WebCLAP bundle (read with the browser's
`DecompressionStream`, as `WclapBundles.ts` does), content addressed. The tree below is what the archive holds, and
the source folder it is built from. Stock plugins ship unpacked with the studio (their files under
`wasm/plugins/`, their manifests in the catalogue, their editors as chunks of the app build), the archive is for
every other plugin.

```
opendaw.fold-1.0.0.odplug
  plugin.json        manifest: id, version, kind, name, vendor, icon, tags, license, entry files, panel width
  schema.json        the box types the plugin owns (section 5)
  types.d.ts         generated from the schema: typed field names, ranges, units and descriptions, for the SDK and
                     the script editor (section 13)
  dsp.wasm           a device side module, the same ABI as the stock devices today
  workers/*.wasm     optional, one or more workers for async jobs, listed in the manifest (section 8)
  editor.js          optional, the device editor in the device panel (lib-jsx against the plugin framework), 176 px tall
  editor-large.js    optional, the large editor in its own window
  assets/            optional, files the editors or the workers read
  manual.md          optional
```

1. **Identity.** `id` is stable for life (`opendaw.fold`). `version` names a build, a newer build reads every older
   box and state, so a project always opens with the newest build. Nothing in a project names a build.
2. **Kinds.** Audio effect, MIDI effect, instrument. Nothing else: utilities (the composites, the FX Bundler,
   Playfield) stay host code with their static boxes.
3. **No editor.** A plugin without `editor.js` gets the generic editor from its parameters (house knobs, groups,
   stepped values as menus), as WebCLAP tier 2.
4. **Complete on its own.** The file is the source of truth and needs nothing outside itself: an SDK host without
   scripting loads it and creates typed boxes from its schema and `types.d.ts`.
5. **Catalogues carry a copy of the schema.** The stock catalogue (generated from the plugin folders at build time)
   and the cloud catalogue hold each plugin's schema next to its manifest, so a box can be created, a script run and
   a preset decoded before the file is fetched. The file is fetched when the device has to play or show its editor.
   Loading the file compares its schema with the copy: on a difference the file wins and the difference is reported.
   A plugin without a catalogue entry (a file imported from disk) brings its schema only in the file, creating its
   boxes waits for the file (section 6.2).

## 5. Boxes: the plugin's own box types

The plugin's `schema.json` declares its box types in the forge format: field keys, types, defaults, constraints,
units, pointer rules. The host creates them at runtime.

1. **TypeScript.** A generic `SchemaBox` class builds its fields from a schema in `initializeFields`. `BoxIO.create`
   falls back to a schema registry before failing. `accept` calls one visitor method (`visitPluginBox`), the
   registry dispatches by box name.
2. **Rust.** The engine inserts the schema into its `Registry` when the plugin links. Box names and keys of the stock
   devices stay exactly as today, so every saved project loads unchanged.
3. **Project.** The schema is part of its plugin file, catalogues carry a copy (section 4). A project holds no
   record of its plugins: a box type name says which plugin it belongs to. A stock box type maps through the
   catalogue (its names stay as they are, old projects use them). Every other plugin's box types carry the plugin id
   in their name, `<plugin id>:<box name>` (`acme.chorus:ChorusDeviceBox`). The kind of a device whose plugin is
   missing comes from the slot its host pointer sits in.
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
   names, icons, kinds, tags and a copy of each schema (section 4), no wasm.
2. Opening a project finds the plugins its boxes need from their box type names. Those are fetched and compiled in parallel, then linked.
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

`editing.modify` stays synchronous, one user action stays one undo step. A plugin with a catalogue entry has its
schema registered from the catalogue's copy (section 4), so its boxes are created and decoded synchronously as today:
for the stock plugins none of the places above changes. The rule below is for a plugin known only by its file (an
import from disk) or whose catalogue entry is not loaded. Every place above then becomes two parts:

1. **Resolve.** Find the plugin ids the operation needs and `await plugins.ensure(ids)`.
2. **Apply.** The unchanged synchronous code, now with every schema registered.

How each place finds its ids without a schema:

1. **Creating:** the caller names the plugin (device browser, menu, script).
2. **Decoding bytes:** a box record starts with its length, creation index, name and uuid, before any field
   (`graph.fromArrayBuffer`). A name scan reads every box name without a schema. Unknown names map to plugin ids
   through the catalogue or the plugin id in the name (section 5). One helper, `BoxNames.scan(bytes)`, serves
   project open, presets, clipboard, DAWproject, storage scan.
3. **Migration** runs after resolve, so it sees real boxes. Migrations of a plugin's own boxes move into the plugin
   (a newer build reads every older state).
4. **Live Room:** section 6.3.

Each of these flows already awaits something (a file, a fetch, a dialog), so the extra await adds no new kind of
waiting in the UI.

**Scripts** keep their synchronous API, `addAudioEffect("Fold", {drive: 12})`, for every plugin with a catalogue
entry. A plugin ships its script API as a script module (decision 15), without one the declarations are generated
from the schemas: each plugin adds its entry to the `AudioEffects`,
`Instruments` or `MidiEffects` map, its fields, ranges, units and option labels from the schema's parameter entries,
its doc text from an optional `description` in them. Autocompletion and type checking stay as they are, a value is
checked against the schema when a script sets it. A plugin without a catalogue entry needs
`await openDAW.plugins.load(id)` first, its declarations reach the editor once it is installed.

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

| Tier | DSP | Editors |
|---|---|---|
| Stock | linked into the engine's memory, as today | in the studio's DOM |
| Reviewed (opendaw-commons) | linked into the engine's memory | sandboxed |
| Untrusted (local import) | own memory, the WebCLAP bridge pattern | sandboxed |

1. The same `dsp.wasm` runs in either placement. The linker decides by tier, the plugin does not know.
2. Own memory costs a copy of the audio in and out per block, which WebCLAP already pays.
3. A hanging plugin freezes the audio thread (WebCLAP blocker 2). Needs a watchdog before untrusted plugins ship.

Editors are lib-jsx for every tier. A plugin factory framework (to be built) provides the libraries and interfaces:
lib-jsx, the house components (knobs, labels, meters, menus), the `host` API of section 7.

1. **Stock editors** live in the studio's DOM. They are built against the framework with the libraries as externals
   and loaded with `import()`, sharing the studio's instances.
2. **All other editors are sandboxed**, reviewed ones included: a frame on the plugin's own origin, as WebCLAP pages
   today (`wclap-frame.html`). The framework runs inside the frame, the `host` API reaches the studio through
   messages. The same editor source builds for both, only the `host` transport differs.
3. Moving the stock editors onto the framework is a bigger refactoring, done device by device in the stock
   migration.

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

### ~~Step 1: DSP on demand (engine only)~~

Done 2026-12-03 (branch `plugins`, not committed yet).

1. Measured in node (`core-wasm/test/boot-cost-bench.test.ts`): engine 1525 KB, 53 device modules 1185 KB. Linking a
   device costs at most 0.37 ms (NeuralAmp), a render block is 2.67 ms, so linking between blocks needs no budget.
2. The engine asks for a module the first time its wiring meets a box type without one (`device_take_request`, once
   per type, in `device_for_type`, the one lookup every device position goes through). `devices_linked` rewires every
   unit. Until then an instrument is silent and an effect is left out of its chain.
3. The worklet gets the bytes from the main thread over a core-wasm channel (`WASM_DEVICE_CHANNEL`), compiles and
   links them itself, as the NAM and WebCLAP bridges already do in every browser. The offline worker fetches itself.
   The engine protocol in `studio-adapters` is unchanged.
4. A failed fetch leaves the device silent and is logged, a failed link is an engine error.
5. Play waits for device loads in flight (a stop cancels it), samples still load while playing. Offline render,
   freeze, export and the device benchmark wait for every load, including loads that start while waiting.
6. No stock device module is fetched at boot. Devices a host serves itself (`extraDevices`) still link at boot.
7. Tests: Rust `a_unit_waits_for_its_devices_and_rewires_when_they_are_linked`, node `device-on-demand.test.ts` (a
   late linked Fold renders bit identical to one linked at boot), core-wasm suite green. Chrome: a project fetches
   exactly the modules it uses, a device added while open is fetched and plays, play right at open plays, a freeze
   renders at full level.

### ~~Step 2: the catalogue (data only)~~

Done 2026-12-03 (branch `plugins`). Decided: the manifests are the source, not the factories.

1. One `plugin.json` per stock instrument and effect (49) in its crate, `crates/stock-devices/device-*/plugin.json`:
   id (`opendaw.fold`), key (the name scripts, presets and factories use), kind, name, icon, brief, description,
   manual, tags, box type, module. The WebCLAP hosts and the utilities have none, they stay host code.
2. `npm run generate-stock-plugins -w @opendaw/studio-adapters` writes `studio-adapters/src/plugins/StockPlugins.ts`,
   read through `PluginCatalogue`. A test fails when it is stale and checks every icon name.
3. Each fact lives once: the 49 factories take name, icon, brief, description and manual from the catalogue
   (`PluginCatalogue.factoryOf`), `DeviceTags` keeps only the utilities' tags, the engine's `DEVICES` is the catalogue
   plus the four host modules (WebCLAP hosts, Playfield slot). Factories still create the boxes.
4. Checked: every device key has the same tags as before (a one-off comparison against the last commit), the dialogs
   show the same entries, a device added from a tag filter loads and plays. Korpus and Tuner got their first tags.
5. Left: `DeviceManualUrls` still holds the plugins' manual pages for the editors' help links, it goes when the
   editors move (step 5).

### ~~Step 3: boxes from a schema~~

Done 2026-12-03 (branch `plugins`).

1. The schema data types moved from `lib-box-forge` into `lib-box` (`schema.ts`), the forge re-exports them and
   generates byte identical output. `SchemaBox` (and `SchemaObjectField` for objects inside) extends `Box` and makes
   the same field factory calls the generated classes make, `field(name)` finds a field, `accept` calls
   `visitSchemaBox` (lib-box knows no plugins, so not `visitPluginBox`).
2. `SchemaRegistry` (lib-box, one per realm, never unregistered, refuses another schema under a known name). The
   generated `BoxIO.create` asks it before it fails, so `BoxIO.deserialize`, `fromArrayBuffer` and every scratch graph
   build plugin boxes.
3. The engine reads a schema from bytes (`SchemaEncoding` in lib-box, `schema_codec` in boxgraph) through the export
   `box_schema_register`, `registerBoxSchema` in the device linker writes it.
4. Proof: every one of the 149 forge schemas builds a `SchemaBox` equal to its generated class in fields, defaults,
   bytes and checksum (`SchemaBoxParity.test.ts`). Their encodings, kept as a fixture, decode in Rust to exactly the
   generated `registry.rs`. The test gain (`crates/test-plugins/test-gain`, built by `build-wasm.sh` but never
   copied into dist) is created through `BoxIO`, saved and loaded, linked on demand, and its gain field reaches the
   dsp exactly (`plugin-schema-box.test.ts`).
5. Open: a runtime box name is no key of `BoxIO.TypeMap`, the tests cast it. Widening the name type comes with the
   first host code that creates plugin boxes (step 6).

### ~~Step 4: plugin boxes in the project and the Live Room~~

1. ~~`PluginRefBox` (plugin id, version), written with the first box of that plugin.~~ Removed again (decision 13):
   the box type name maps to its plugin, the kind comes from the host slot.
2. ~~Loading a project resolves its plugins (section 6.2) before it decodes the device boxes.~~ `PluginLoader`
   (decision 14): opening a project, a preset, a script result and adding a device wait for the plugin.
3. ~~Live Room: the plugin id travels in the same transaction as the device box (section 6.3).~~ Superseded by
   decisions 13 and 17: the box type names the plugin, a remote box is applied at once and starts the load. Tested
   with a peer on the previous build (core `FoldPluginRoom`, `WaveshaperPluginRoom`, `EuclidPluginRoom` tests).
4. Left: pasting, DAWproject import and joining a Live Room start the load in the background instead of waiting.

### Step 5: the plugin factory framework, editors on demand

1. ~~The framework: lib-jsx, the house components, the `host` API of section 7, and a generic adapter built from the
   schema's constraints. Published as a package, the studio provides the same instances at runtime.~~
   `PluginEditorContext` (studio-adapters, in the SDK) with the house components, the generic adapters per kind,
   lib-std, lib-jsx and lib-dom shared through `PluginModules` (plans/done/opendaw-plugin-fold.md,
   plans/done/opendaw-plugin-euclid.md section 2.4).
2. ~~An editor or adapter module is loaded with `import()` when a device is first shown.~~ `PluginEditors`, Fold,
   Waveshaper and Euclid.
3. ~~A plugin without its own editor gets the generic editor from its parameters.~~
4. ~~Left: the parts of section 7 no moved device needed yet are designed with the device that needs them (samples
   and soundfonts, sidechain, drag and drop, dialogs, presets in the editor, `jobs.call`, storage), the survey is
   plans/done/opendaw-plugin-euclid.md section 2.6.~~ Designed with the devices that moved (Sampler, Soundfont, Convolver, Compressor, Cubed, Tubular and others) and in plans/done/opendaw-plugin-ui.md.
5. Later: the editors size in `px` instead of `em` (their sass and the controls the context hands out). The knobs
   size in `em` today, they are refactored with that change.

### ~~Step 6: worker jobs~~

1. The two host imports from section 8, the plugin's workers through lib-wasm-worker, selected by index, opaque
   bytes.
2. First user: the Convolver loads its impulse response on a worker instead of a budget per block.
3. Done: `host_job_submit` and `host_job_poll`, the manifest's `workers`, the Convolver on its worker, offline renders
   wait for jobs.

### ~~Step 7: move the stock instruments and effects, one per change~~

Fold goes first and is finished end to end as the reference before the next device moves: plans/done/opendaw-plugin-fold.md.
Moved: Fold, Waveshaper, Euclid (plans/done/opendaw-plugin-euclid.md), Velocity, Pitch, Crusher, Tuner, Corrode, Reverb, Stereo Tool, Maximizer, Tidal, Dattorro Reverb, Note Filter, Autotune, Compressor, Gate, Vocoder, Chord Keys, Scale Matrix, Convolver, Revamp, Zeitgeist, Delay, Arpeggio, NeuralAmp, Korpus (the first instrument), Nano, Soundfont, Vaporisateur, Neon, the ten openDrum instruments, Surgeon, Cubed, Guitar, Tubular. The recipe is
packages/studio/stock-plugins/docs/moving-a-stock-device.md.

For each device, simple effects first, instruments last (the utilities stay):

1. Its schema moves from `forge-boxes` into its plugin package, box name and field keys unchanged. Its static box
   class is deleted, the box class is generated at runtime from the schema.
2. Its adapter and editor move into the package as framework modules (or it uses the generic ones).
3. Its entries leave `BoxVisitor`, `BoxAdapters`, `DeviceEditorFactory`, `EffectFactories` and the Rust registry.
4. Checked per device: create it, play it, automate it, open an old project with it, render it bit identical, open
   it in a Live Room with a peer on the previous build.

### Step 8: the studio without plugins

1. With the last device moved, the main bundle holds no device code and boot fetches no device wasm. The catalogue
   is the only thing the studio knows about devices until a project or the device browser asks for one.
2. Boot time compared with the one before step 1.

### Step 9: third party

1. Own memory placement for untrusted plugins, the watchdog, the cloud catalogue for plugins, versioning, the skill
   and kit, the manual.
2. ~~**Installing an `.odplug` from the studio.** Today `PluginPackages.install(bytes)` is only called from code. The
   user picks an `.odplug` from disk or drops it on the device browser, the studio installs it and says clearly why a
   file is refused (a missing file, a stock plugin's schema that differs from the studio's copy).~~ The dashboard's odPlug tab installs and removes (plans/opendaw-plugins-open.md).
3. ~~**The device browser lists installed plugins**, not only the stock catalogue, so an installed device is added like
   a stock one.~~
4. ~~**An installed plugin stays across reloads:** its files are kept in OPFS like every other asset and installed
   again at boot, so a project using it opens.~~
5. ~~**Its editor is sandboxed** (section 9) before an installed plugin can show one. Until then only stock editors run
   in the studio's page.~~
6. **A Live Room with a plugin without a catalogue entry** (decision 17): until its file is loaded its boxes are
   placeholders that know only the common device fields. Open: build the real box from the room's document when the
   plugin loads, so remote edits made in between are kept; let the box graph and the room sync accept a pointer to a
   field that exists only after the swap (an automation of a plugin field, a lane in its device); ignore a remote edit
   of a placeholder's unknown field safely. Each with a test.

## 13. SDK migration

SDK users create devices through static classes (`DelayDeviceBox.create`), visit them (`visitDelayDeviceBox`), read
them through typed adapters, and run an engine that loads every device at boot. Plugin box classes are generated at
runtime, so those static classes go away. The migration lets SDK users switch before anything is removed.

1. **Steps 1 to 4 change nothing for SDK users.** The engine loads device wasm on demand on its own. One addition:
   an awaitable "everything this project needs is loaded" call, which the offline renderer uses anyway.
2. **The plugin API ships before any device moves (end of step 5).** Load a plugin by id, create its box, set and
   read fields by their schema names, visit plugin boxes through `visitPluginBox`, read parameters through the
   generic adapter. It works for the stock devices while they are still static, so SDK users can switch at once.
   With it the static classes, the typed visitor methods and `EffectFactories` entries of instruments and effects are
   marked deprecated, and a migration guide in the manual maps each old call to the new one.
3. **Types without classes.** Each plugin file carries a `types.d.ts` generated from its schema (section 4), so SDK
   users keep typed field names. These are types only, nothing static enters the bundle. The stock plugins ship as
   their own package for SDK users (for example `@opendaw/stock-plugins`): each one's manifest, schema and types.
4. **Step 7 removes the static class of each moved device**, listed in the changelog of the release that moves it.
   Utilities keep their static classes.
5. **Projects.** Box names and field keys never change, so every saved project loads in the SDK as in the studio.
   The SDK gets a plugin source: by default the openDAW cloud, configurable to a local folder for offline and
   headless use (node renders, tests).
6. **Published packages affected:** `studio-boxes`, `studio-adapters`, `studio-core`, `studio-core-wasm`, `studio-sdk`.
   `studio-scripting` addresses devices by key and keeps its API, its device declarations come from each plugin's
   script module or are generated from its schema (section 6.2, decision 15).

## 14. Decisions (2026-12-02)

1. The plugin provides its box schema, the host builds the box class on top of it (section 5).
2. Trusted plugins (stock and reviewed) link into the engine's memory like the stock devices today.
3. Editors are lib-jsx for every plugin, the plugin factory framework provides the libraries and interfaces. Stock
   editors run in the studio's DOM, every other plugin editor is sandboxed.
4. The plugin package may contain worker wasm modules. The host registers them, `dsp.wasm` sends them jobs and takes
   the results, which replaces spreading work over render blocks (section 8). The host call selects the worker, the
   messages are opaque bytes in the plugin's own protocol.
5. Plugin box classes are generated at runtime from the schema, stock plugins included. No static classes remain.
6. Only instruments and effects become plugins. Utilities (composites, FX Bundler, Playfield) stay host code.
7. A schema is part of its plugin file, the file is complete on its own. Catalogues carry a build-time copy of each
   schema, so a box can be created before the plugin file loads, the file is fetched to play or edit. Loading the file
   checks the copy. Only a plugin without a catalogue entry waits for its file before a box is built (section 6.2).
   (amended 2026-12-03)
8. Loaded plugins are cached in OPFS like all other assets. A missing plugin is handled like a missing asset: the
   project opens with a placeholder, the engine skips the device.
9. No precaching. Plugin loading is part of project loading, a placeholder only for a plugin that is actually missing.
10. Stock plugins always load their newest build, only third party plugins pin a build.
11. The offline renderer starts only when every plugin of the project reports ready to play as intended.
12. A plugin is one file, `.odplug`, a `.tar.gz` archive (section 4). Stock plugins ship unpacked with the studio.
    (2026-12-03)
13. A project records nothing about its plugins, `PluginRefBox` is removed. A box type name maps to its plugin: stock
    names through the catalogue, every other plugin's names carry its id (`<plugin id>:<box name>`). A project opens
    with the newest build, a newer build reads every older box and state. The kind of a missing device comes from its
    host slot. (2026-12-03)
14. **A plugin loads when it appears.** Whenever a plugin shows up in any action (opening a project, loading a preset,
    adding a device, pasting, a Live Room update), the host loads the plugin file and the action waits for it. Once
    loaded, the host runs the plugin's migrations (if any), then goes on: the DSP module to the engine, the workers
    registered, the editor registered. Supersedes the on demand parts of decision 7 and section 6.2: the DSP no
    longer waits until the device plays, the editor no longer until it is shown. (2026-12-03)
15. **A plugin ships its own script API.** Not every plugin's script API can be derived from its schema (Euclid's
    lanes with rhythms per pattern, `addLane`). A plugin ships a script module: its declarations for the script
    editor (completion, type checks) and its facade, loaded before a script runs. A plugin without one gets
    declarations generated from its schema, as Fold and Waveshaper today. A script runs in the script worker on a copy
    of the project and calls the facades synchronously, so the plugins it needs load before it starts: the plugins
    whose keys the script text names (`addMIDIEffect("Euclid")`) and the plugins already in the project. A device name
    the script builds at runtime for a plugin not loaded stops the script with an error naming the plugin.
    (2026-12-03)
16. **A plugin ships its own migrations.** A new version of a plugin changes its boxes, so the same version brings the
    code that upgrades the older ones, the studio holds none. A plugin keeps the migrations of all its older versions
    (a project can skip versions). A migration runs when the plugin loads (decision 14), touches only the plugin's own
    boxes, gives the same result on every peer and is safe to run twice (a plugin that is missing migrates when it
    arrives). It is no undo step. It writes only fields the plugin's older versions already know, so a Live Room peer
    on an older build reads the result unchanged. (2026-12-03)
17. **A Live Room applies at once.** A remote update with a plugin's box is applied when it arrives, the plugin loads
    in the background and the device shows a loading state until its DSP and editor are ready. Edits arriving in the
    meantime (values, automation, a Euclid lane) are ordinary edits of real boxes for a plugin with a catalogue entry,
    the engine keeps the device silent until its DSP is linked and then reads the current state. (2026-12-03)

## 15. Open questions

None.

## 16. Review: forecast issues (2026-12-03)

Each issue names the step it hits, what will go wrong, and the small step that takes it out. Facts checked in code
are marked as such.

### Found in code, good news

1. **The engine already tolerates a device without a module.** `wiring.rs` turns an instrument whose box type has no
   device into a silent unit, `fx_bundler.rs` and the composites skip such children. Step 1 builds on that.
2. **Late linking is possible.** `linkDevice` takes its memory from the engine allocator (`device_alloc`) and grows the
   function table (`table.grow`), both work after boot as well as at boot.
3. **A placeholder can keep a box without its schema.** Every field is written as key, byte length, payload
   (`Serializer.writeFields`, the same layout Rust reads), and a box record starts with name and uuid. A placeholder
   keeps the raw fields and still reads the keys every device shares (host pointer, index, label, enabled), so a
   missing device stays in its chain, keeps its place and is saved back byte identical.
4. **Unknown field keys are skipped on read** (`readFields`), missing keys keep their defaults. A newer schema reads
   an older box and the other way round, which the versioning rules need.

### ~~Step 1: DSP on demand~~

Resolved: modules are compiled inside the worklet (point 1), linking measured well below a block (point 2), points 3
to 6 are covered by the implementation.

1. **Moving a compiled module into the worklet after boot.** At boot the modules go in through `processorOptions`.
   Late modules go through the port. `WorkletProbe` exists because browsers differ here. Verify Chrome, Firefox and
   Safari first, with one module, before anything else. If a browser refuses, the worklet compiles the bytes itself.
2. **Instantiating on the audio thread.** `linkDevice` instantiates synchronously inside the worklet, between two
   render blocks. A big module may cost more than a block. Measure the worst module (instruments with tables). If
   needed, link at most one module per block.
3. **Playing while modules load.** A project starts playing before its devices are linked, the first notes are
   missing. Start of playback waits until the project's modules are linked (only the first play after open).
4. **Offline render, bounce, freeze, export, perf worker.** They boot their own engines (`offline-worker`,
   `DeviceBenchmark`). Each has to await its modules, or it renders silence. Bit identical renders prove it.
5. **Modules a device needs indirectly.** Composites, the FX Bundler and Playfield hold devices, MIDI effects sit in
   front of instruments. The resolve step must walk the whole graph, not only the audio unit inputs.
6. **Script devices and WebCLAP hosts** (`device_werkstatt`, `device_apparat`, `device_spielwerk`, `device_wclap*`)
   are in the same table and load the same way, their bridges must not assume the module was linked at boot.
7. **Small steps:**
   1. Boot time measured.
   2. A "link module" message in the engine, not used yet, with a Rust and a node test.
   3. One device (Fold) loaded on demand, all others still at boot.
   4. Playback start, offline render and freeze wait for pending modules.
   5. All devices on demand.

### ~~Step 2: the catalogue~~

Resolved: the manifests hold the facts, menus and tags read them.

1. **Device facts live in several places:** `EffectFactories`, `InstrumentFactories`, device browser tags, manual
   links, icons, the scripting API docs and the MCP `get_api` text. The generator has to collect all of them, or the
   catalogue and the menus disagree. Small steps: generate, compare with the menus in a test, then switch one menu.

### ~~Step 3: boxes from a schema~~

Resolved: points 1 and 2 are proven by the parity and fixture tests. Point 3 is open (see step 3 above), point 4
waits for the stock migration.

1. **The schema format must cover every field type** forge-boxes uses: objects inside boxes, arrays, pointer rules,
   mandatory pointers, deprecated keys, constraints. Prove it by building every existing device box once as a
   `SchemaBox` from its forge schema and comparing the bytes and the graph checksum with the static class.
2. **The graph checksum** is compared between TypeScript and Rust (`verifyChecksum`). A `SchemaBox` must serialize
   byte identically to the static class it replaces, or the checksum fails at once.
3. **Types.** Host code uses `keyof BoxIO.TypeMap` and casts like `name as keyof BoxIO.TypeMap` in about 20 places.
   A runtime box name is a plain string. The graph's name type has to widen without `as` casts (AGENTS.md).
4. **Field access by name** replaces typed properties. Slower and untyped. Keep the generated type declarations for
   stock plugins (section 13) so host code stays checked.

### Step 4: project and Live Room

1. **Pausing the Live Room mirror.** `YSync` builds boxes inside the Yjs observer. Pausing means: keep the document,
   stop mirroring, load, then mirror from the document state (not from the queued events). Local edits must wait,
   or they write against a graph that is behind. Needs a short "loading plugin" state that blocks editing.
2. **Joining a room** reads the whole document: resolve every box name first, then build.
3. **A peer that cannot load a plugin** keeps those boxes only in the Yjs document, its graph gets placeholders.
   Pointers from its boxes into a placeholder (automation, modulation, MIDI learn) must not fail validation.
4. **Peers on different builds of a plugin.** One peer has a newer stock build with an added field. The older peer
   skips the unknown key on read, but writes the box back without it? The Yjs document holds fields per key, an
   untouched key stays. Test it, it is the riskiest part of the room.
5. **Small steps:** placeholder box first (useful alone for missing plugins), then the mirror pause, then two
   browsers with the test plugin, then two browsers on different builds.

### Step 5: framework and editors

1. **Editors use the studio's internals.** Device editors import `@/ui/...` (knobs, menus, surfaces, DnD,
   `DeviceEditor`, `ControlBuilder`). These must move into a published framework package first. This is the largest
   refactoring of the plan, do it while everything is still static: move the components, the editors keep working.
2. **One instance of every library** for stock editors in the studio's DOM: they share lib-jsx, lib-std, lib-box with
   the studio (observers, `instanceof`, terminators), built with these as externals. Vite dev mode and HMR need the
   same. Sandboxed editors bring their own copy of the framework.
3. **The `host` API over messages** for sandboxed editors: every call the in-DOM API makes synchronously (reading a
   parameter, a gesture) must also work asynchronously through the frame. Design the API async from the start.
4. **Adapters that are not tables.** Some adapters create parameters for nested objects (EQ bands), for child boxes
   (script parameters), or with mappings that depend on other fields. The parameter description must cover nested
   objects and child boxes, or those devices keep a small adapter module.
5. **Host code that names stock devices:** `AutoEqAction` creates a Revamp, `MasteringPanel` its devices,
   `DawProjectImporter`/`BuiltinDevices` map names to stock devices, `Mixer`, `AudioUnitCapture`,
   `OfflineEngineRenderer` test for device types. Each becomes "by plugin id" and, where it creates, async.
6. **Scripting and AI docs** list devices and their parameters statically. They must come from the catalogue.

### Step 6: worker jobs

1. **Ready to play.** A plugin reports when it plays as intended (its worker preparation done, an impulse response
   loaded). The offline renderer starts only when every plugin of the project reports ready. The changed start of
   the Convolver (sooner than the 24 blocks of today) does not matter.
2. **Worker lifetime:** one worker per plugin, not per device instance, jobs carry the device instance.
3. **Memory:** the result lands in memory the device reserved. The size must be known before the job starts.

### Step 7: moving the devices

1. **Migrations.** `ProjectMigration` and `DeviceMigration` upgrade old device boxes through typed classes. A moved
   device's migrations move into its plugin, they run after the plugin loads.
2. **Presets** in OPFS and opendaw-commons contain device boxes. They decode through the resolve step, nothing to
   convert, but the preset browser must not decode every preset just to list them (it reads meta).
3. **Tests.** core-wasm render tests and harnesses create typed device boxes (`effect-harness`,
   `compensation-harness`, `render-od`). They need the loader in node, from local files.
4. **Default project and templates** (`ProjectSkeleton`) create devices, they become async.
5. **SDK removal** is a breaking release. Ship the plugin API (step 5) at least one release before the first device
   moves.

### Across all steps

1. **No precaching.** Plugin loading is part of project loading. A placeholder appears only when a plugin is
   actually missing (also offline, when it was never loaded before).
2. **Cache invalidation.** Stock plugin urls carry a content hash, so a new release never reads an old package from
   OPFS by accident.
3. **No unlinking.** A linked module stays in the engine's memory for the session. Fine for stock plugins, watch it
   for many third party plugins.
4. **Version pinning.** Stock plugins always load their newest build (newer reads older), only third party plugins
   pin a build.
5. **Load errors** are reported to the error log, a missing plugin is not silent.
6. **Every step on its own release to DEV**, with a bit identical render of the test projects before and after.
