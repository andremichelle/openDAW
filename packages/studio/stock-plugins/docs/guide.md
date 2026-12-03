# openDAW plugins

How an openDAW plugin is built: an instrument, an audio effect or a MIDI effect that the studio loads at runtime. This
page is written for AI agents and developers. The reference at the end is generated from the openDAW source, so it is
always the current format. Fold, a wavefolder, is the reference plugin, its files are at the end.

Status: the format is being built step by step. Parts marked **not available yet** are planned but do not work.

## What a plugin is

1. A plugin is one device: an instrument, an audio effect or a MIDI effect. Utilities (composites, the FX Bundler,
   Playfield) are host code, not plugins.
2. The studio compiles no plugin. It knows every plugin from its manifest and loads its parts when a project or the
   user needs them: the DSP module when the device has to play, the editor when the device is shown.
3. A plugin is complete in itself. Its box schema, its DSP, its editor and its workers belong to it.
4. As one file a plugin is `<id>-<version>.odplug`, a `.tar.gz` of `plugin.json`, `schema.json`, its DSP module, its
   editor, `types.d.ts` and its workers, flat, by the names its manifest gives them. The stock plugins ship unpacked
   with the studio. The studio runs a plugin from either the same way (`PluginPackages` of `@opendaw/studio-core`):
   `install(bytes)` reads an `.odplug`, refuses it when a file its manifest names is missing or when a stock plugin's
   schema differs from the studio's copy, and runs the plugin from its files. **Installing from the studio's interface
   and keeping an installed plugin across reloads are not available yet.**

## The folder

```
<plugin>/
  plugin.json        the manifest
  schema.json        the plugin's box types: the device's and its own others
  Cargo.toml, src/   the DSP, a Rust crate built to a WebAssembly device module
  editor/
    <Key>Editor.tsx  the editor of the device's controls area (optional)
    <Key>Editor.sass its styles
```

The stock plugins live in `crates/stock-devices/<crate>/` of the openDAW repository.

## plugin.json

| Field | Meaning |
|---|---|
| `id` | stable for life, `<vendor>.<name>`, for example `opendaw.fold` |
| `key` | the name scripts and presets use, for example `Fold` |
| `version` | `major.minor.patch`. A newer build reads every older box and state, a project opens with the newest build |
| `kind` | `instrument`, `audio-effect` or `midi-effect` |
| `name`, `brief`, `description` | shown in the device browser |
| `icon` | an openDAW icon name |
| `tags` | words the device browser filters by |
| `manual` | the manual page |
| `boxType` | the name of the device's box type (see naming) |
| `module` | the DSP module file |
| `editor` | the built editor file, `editor.js`. Without it the device gets generic controls |
| `workers` | optional worker modules the DSP hands jobs to |

## schema.json

A list of the plugin's box types. One of them is the device's box, the one plugin.json names in `boxType`. A plugin
can own further box types, for example one box per lane that the device's box collects. Each box type is one record
of fields, each with a numeric key, a name, a type, a default and constraints.

1. **The common device fields** come first and are the same for every plugin of a kind, keys 1 to 5. An effect has
   `host` (a pointer to the slot it sits in), `index`, `label`, `enabled`, `minimized`. An instrument has `host`,
   `label`, `icon`, `enabled`, `minimized`. The reference lists them per kind, copy them exactly.
2. **The plugin's own fields** start at key 10.
3. **Keys are forever.** A key is never reused with another type and never renumbered: old projects store fields by
   key. Add new fields with new keys.
4. **Pointer types are written by name** (`"Automation"`, `"AudioEffectHost"`). The reference lists the names a
   device uses.
5. **A field becomes a parameter** (automatable, shown as a knob or a switch) when its pointer rules accept
   `Automation`. Its range comes from its constraints, its unit from `unit`.
6. **`parameter`** refines how a parameter shows: `name`, `curve` (`power` with an `exponent`, or `center` with a
   `center` value), `labels` for stepped values, `off` (the integer shown and typed as "Off"), `offset` (added to an
   integer to show it, 1 shows 0 as "1"), `range` (the knob's `min` and `max` of an integer that takes any value),
   `fractionDigits`, `anchor` (where a bipolar knob grows from), `unit` (the unit shown, when it differs from the
   field's) and `description` (the documentation of the field for scripts and the SDK).
7. **A string field chosen from a list** names its choices in `values` and documents itself in `description`. Scripts
   accept only those values, the editor offers them with `ui.dropDown`.

## Naming

A box type name says which plugin the box belongs to. Stock plugins keep their historic names (`FoldDeviceBox`), every
other plugin names its box type `<plugin id>:<box name>`, for example `acme.chorus:ChorusDeviceBox`. A project records
nothing else about its plugins.

## The editor

1. The host draws the device: header, menu, meter and the frame. The plugin's editor draws only the controls area,
   192 px tall, its width as it needs.
2. The editor is an ES module whose default export gets the `PluginEditorContext` and returns the controls area:
   `export default (context: PluginEditorContext): HTMLElement`.
3. Everything the editor uses from the studio comes through the context: parameters and plain fields by name, edits
   as one undo step, the house controls (knob, toggle, radio group, drop-down, canvas), the theme colours. The
   reference has the whole context.
4. The editor is written in TypeScript with lib-jsx (`createElement`). lib-std, lib-jsx and lib-dom are not bundled,
   the host hands the editor the studio's own instances. Pure helpers (the math of lib-dsp, for example) are bundled
   into `editor.js`.
5. Styles go into the editor's `.sass` file, imported as `import css from "./<Key>Editor.sass?inline"` and adopted
   with `Html.adoptStyleSheet(css, "<Key>Editor")`. The host frames the editor's root element.
6. Trusted plugins (the stock ones) run their editor in the studio's page. **Sandboxed editors for other plugins are
   not available yet.**

## The script API

Scripts reach a plugin's device by its key, `unit.addAudioEffect("Fold")`. Without anything else the plugin's script
API is its schema: every own field by its name, numbers in their range, a string field only to its `values`, with
declarations generated from the schema.

A plugin whose script API needs more (a list of its own boxes, methods) ships a script module:

1. `script/<Key>Script.ts`, built into `script.js` (named in plugin.json as `"script": "script.js"`). Its default export
   gets a `PluginScriptContext` and the host's facade of the device and adds to it:
   `export default (context: PluginScriptContext, facade: object): void`. The host keeps the common parts (label,
   enabled, minimized, index, move, remove, the unit) and the fields of the schema.
2. The context: fields by name with the usual checks (`bind`, `field`), edits, the plugin's own boxes in a collection
   field (`collect`, `append`, `move`, `remove`) and one object per box (`cached`). lib-std is the only library shared
   with the host, everything else is bundled.
3. `script/script.d.ts` declares what the module adds, the interface `<Key>Effect` (or `<Key>Instrument`) replacing the
   generated one, so the code editor completes and checks it.
4. A script runs with the script modules of the plugins it names by key and of the plugins in the project. A plugin
   named in another way (a key built at runtime) stops the script with its name.

## Migrations

A new version of a plugin may change its boxes. The same version brings the code that upgrades the older ones:

1. `migrate/<Key>Migrate.ts`, built into `migrate.js` (named in plugin.json as `"migrate": "migrate.js"`). Its default
   export is called for every box of the plugin's types when a project opens or a preset loads:
   `export default (context: PluginMigrationContext, box: SchemaBox): void`. The context gives the fields of the box
   by name, deprecated ones included, which the migration reads and clears with `writeDeprecated`.
2. A migration touches only its plugin's boxes, gives the same result on every Live Room peer and is safe to run
   twice. It writes only fields the plugin's older versions already know, and it is no undo step.
3. A plugin keeps the migrations of all its older versions: a project can skip versions.

## The DSP

The DSP is a Rust crate built to a WebAssembly device module that runs in the audio engine, the same interface the
stock devices use (crate `abi`). It reads its parameters and fields by key, renders blocks and can hand long work to
its workers and take the result at a block boundary. The stock plugins' crates are built with the same flags the
engine uses for device modules (position independent side modules with SIMD128). **Building the DSP outside the
openDAW repository and its documentation here are not available yet.**

## Types

`types.d.ts` is generated from `schema.json`, never written by hand. It types the plugin's boxes for SDK users:
`<Box>Fields` maps each own field to its class with the field's description as documentation, and `<Box>` extends
the box class of its kind so `box.field("drive")` is a `Float32Field`. The common fields are on the box class. The
plugin's other box types extend `SchemaBox`.

## Building

The package `@opendaw/stock-plugins` builds the stock plugins into `dist/plugins/<id>/`: the DSP module, `editor.js`
and `types.d.ts`. The studio serves them under `/plugins/` and the engine loads a plugin's DSP module from there. It
packs each plugin into `dist/odplug/<id>-<version>.odplug`, the same files to the same bytes.
