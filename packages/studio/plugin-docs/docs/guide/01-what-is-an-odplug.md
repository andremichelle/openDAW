---
title: What an odPlug Is
group: Guide
order: 1
---

# What an odPlug Is

An odPlug is one device for openDAW: an instrument, an audio effect or a MIDI effect. Containers like the FX Bundler,
the composites or Playfield are part of openDAW itself and are no plugins.

## The parts

| Part | File | Written in | Required |
|---|---|---|---|
| The manifest | `plugin.json` | JSON | yes |
| The data a project stores | `schema.json` | JSON | yes |
| The sound | the DSP module, `<name>.wasm` | Rust | yes |
| The controls | `editor.js` | TypeScript (TSX) | no, the device gets generic controls without it |
| Upgrades of older projects | `migrate.js` | TypeScript | no |
| A soundfont dropped on the device | `import.js` | TypeScript | no |
| More script access | `script.js` | TypeScript | no |
| Heavy work off the audio thread | worker modules, `<name>.wasm` | Rust | no |

The plugin kit builds all of them from one folder and packs them into `<id>-<version>.odplug`, a `.tar.gz` of the
files, flat, by the names plugin.json gives them.

## How openDAW runs a plugin

1. openDAW knows a plugin from its manifest. It loads the parts only when they are needed: the DSP module when the
   device has to play, the editor when the device is shown, the migration when a project with an older version opens.
2. A project stores the device as a box: the fields that schema.json declares, by their numeric keys. A project records
   nothing else about the plugin, so the same project opens with every later version of it.
3. The DSP module is linked into openDAW's audio engine. It renders blocks of audio and reads its parameters, which
   openDAW already has automated and modulated.
4. For a plugin installed from a file, the editor, the import module and the migration run in sandboxed frames, the
   script module in a sandboxed script worker.
   They reach the project only through the API the host hands them. See
   [Packing, Installing and the Sandbox](./16-packing-installing-sandbox.md).

## What a plugin gets for free

1. Every parameter can be automated, modulated, mapped to a MIDI controller and to an FX Bundler macro.
2. Undo and redo, copy and paste of the device and presets work, because they work on the boxes, not on the plugin.
3. Scripts reach every field by its name, see [Scripts](./14-scripts.md).
4. The host draws the device's header, menu, meters and frame. The editor draws only the controls area.

## Names

| Name | Example | Rule |
|---|---|---|
| id | `com.example.gain` | a letter, then lower case letters, digits, `.`, `_`, `-`. Never changes. |
| key | `MyGain` | the name scripts and presets use |
| box type | `com.example.gain:MyGainDeviceBox` | every box type starts with the id and a colon |
| version | `1.2.0` | major.minor.patch |

Continue with [For VST and CLAP Developers](./02-for-vst-and-clap-developers.md) if you know those formats, or
with [Getting Started](./03-getting-started.md).
