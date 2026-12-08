---
title: Packing, Installing and the Sandbox
group: Guide
order: 15
---

# Packing, Installing and the Sandbox

## Building and packing

`npm run build` runs `opendaw-plugin build`. It checks plugin.json and builds every part it names:

1. The DSP module from `Cargo.toml` and `src/` with Rust nightly for `wasm32-unknown-unknown`, as a position
   independent side module with SIMD128, the way openDAW links device modules. `wasm-opt -O3` optimises it when
   binaryen is installed.
2. Every worker from its crate `workers/<crate>/`, a standalone module with SIMD128.
3. The editor and the import module with esbuild into one ES module each. `@opendaw/lib-std`, `@opendaw/lib-jsx`,
   `@opendaw/lib-dom` and `@opendaw/plugin-ui` stay out of the bundle: openDAW hands the frame its own copies.
   Everything else the code imports is bundled. Sass files imported with `?inline` are compiled into the bundle.
4. The script module, `@opendaw/lib-std` left out, everything else bundled.
5. The migration, everything bundled, it runs without any library of openDAW.

Then it packs `plugin.json`, `schema.json` and the built files into `dist/<id>-<version>.odplug`, a `.tar.gz` with
the files flat, by their names. The archive holds nothing else.

## Installing

In openDAW: the dashboard's odPlug tab, Install openDAW Plugin below the list. openDAW warns that the plugin's code
runs sandboxed and can change its own devices, then checks the file:

1. plugin.json and schema.json read, schema.json declares the box type plugin.json names.
2. The id is valid and no stock plugin's id.
3. Every box type name starts with `<id>:`.
4. The device box is tagged with its kind and holds fields 1 to 5 of its kind unchanged.
5. Every file plugin.json names is in the archive.
6. Every box schema is valid (field types, constraints, names, limits).

An installed plugin is kept in the browser's storage and loaded at every start. The tab lists it with name, kind, id
and version. A search filters the list.

An SDK app installs a plugin with `await PluginPackages.install(archive)` after `SdkAssets.install()` and creates its
device with `PluginFactories.effect(manifest)` or `PluginFactories.instrument(manifest)`.

## Updating

1. Raise `version` in plugin.json.
2. Add fields with new keys. Never reuse or retype a key, retire fields with `"deprecated": true`.
3. Ship a [migration](./14-migrations.md) when older boxes need new values.
4. Install the new file. It replaces the installed plugin with the same id.

When the new version changes the fields of a box type that is already loaded, openDAW refuses it until it is no
longer loaded: remove the plugin, reload openDAW, install the new file. Projects saved with the older version open
with the new one, migrated when the migration says so.

## Removing

Remove Plugin in a plugin's context menu in the odPlug tab deletes it from the browser's storage. It stays loaded
until openDAW reloads. After the reload, projects that use it show its devices as unavailable: they keep their data,
make no sound and come back when the plugin is installed again.

## The sandbox

A plugin's code runs with no access to the internet, to the user's other projects or to openDAW's storage. It reaches
the project only through the API the host hands it.

| Part | Runs in | It cannot |
|---|---|---|
| DSP module | openDAW's audio engine | call anything but the functions of the `abi` crate |
| worker modules | a worker of their own | import anything, they compute on the bytes they are sent |
| editor | a sandboxed frame per device | load from the network, use storage or cookies, evaluate strings as code |
| import module | a hidden sandboxed frame | the same as the editor |
| migration | a hidden sandboxed frame | the same, and it sees only a copy of the values of its own box |
| script module | a sandboxed script worker, per script run | load from the network, use openDAW's storage |

The editor's frame allows inline styles, images from `data:` and `blob:` urls, and scripts the host loads. It has no
origin of its own, so `localStorage`, IndexedDB and cookies are unavailable. Keep data in the plugin's boxes.

### User gestures

A frame may open a dialog, a window, a menu, a text input, a selection or a file picker only right after the user
operated it: while the frame holds the focus or the pointer, or within 5 seconds after the user chose one of the
frame's menu entries or dialog buttons. One modal at a time per frame. Call these from a click handler.

### Failures

1. An editor whose frame fails starts again. After more than three failures within ten seconds it stays stopped and
   the device shows "This editor stopped because it failed too often."
2. An import that waits 30 seconds for no dialog and no request is stopped, and so is one whose worker calls run five
   minutes without the user taking part. Its device is reverted and openDAW shows "Import Failed".
3. A failed migration leaves the box as it was and is reported. See [Migrations](./14-migrations.md).
4. A DSP module that fails to load or link leaves its device silent and shows a notice once.
