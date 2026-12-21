---
title: What an odPlug Is
group: Guide
order: 1
---

# What an odPlug Is

An odPlug is one device for openDAW: an instrument, an audio effect or a MIDI effect. Containers like the FX Bundler,
the composites or Playfield are part of openDAW itself and are no plugins.

## Why odPlug exists

openDAW started in 2025 with an audio engine written in TypeScript. In 2026 the engine moved to Rust, compiled to
WebAssembly, and every stock device became a module of its own: a Rust crate with a `plugin.json`, a `schema.json`
and an editor, loaded into the engine at runtime. Reverb, Delay, the Sampler and every other stock device are built
this way. odPlug is that format, opened to everyone. A plugin you write is built, loaded and drawn exactly like the
devices that ship with openDAW.

This is what makes an odPlug feel native:

1. **One engine, one memory.** The DSP module is linked into the audio engine and shares its memory. openDAW calls it
   directly, with no bridge, no copies of the audio and no extra latency. It renders in the same pass as the stock
   devices, in real time and when a project is exported.
2. **The project owns the state.** Every value of the device is a field of a box in the project. Saving, loading,
   undo, copy and paste and presets work without a line of plugin code, and a project opens with every
   later version of the plugin.
3. **Every parameter is a first class parameter.** Automation, modulation, MIDI learn and FX Bundler macros reach every
   parameter, sample accurate, and the plugin only receives the result.
4. **The device panel.** The editor sits in the device chain like a stock device, with the same knobs, switches and
   displays from the same factory, the same header, menu and meters. A plugin without an editor still gets controls.
   A bigger window can open from the device when the panel is too small.
5. **openDAW's musical context.** The DSP reads the tempo, the position in pulses, the loop, the bar and the key and
   chord from the harmony tracks. It follows any groove of the project, so its timing swings with the rest of the
   song, and the groove is chosen in its editor like in the stock devices. It can listen to a sidechain, play samples
   and soundfonts from the user's library, and hand heavy work to workers off the audio thread.
6. **Scripts and AI agents.** Every field is reachable from openDAW's scripting by its name, and these docs come as
   [llms.txt](/llms.txt) so an AI agent can build a plugin from a description.
7. **Safe to share.** A plugin installed from a file runs its editor and its scripts sandboxed, with no access to
   the internet or to other projects. The DSP is WebAssembly, so it runs on every system openDAW runs on, with
   nothing to install.

openDAW also hosts WebCLAP plugins, a format meant to run in many hosts. A WebCLAP runs in a WebAssembly instance of
its own, so its audio is copied in and out of its memory every block. CLAP knows nothing of the project key, the
chord track or grooves, so a WebCLAP cannot follow them. It keeps its state as one block of data of its own, which
scripts cannot read by name. Choose WebCLAP when one plugin should run everywhere. Choose odPlug when it should be
part of openDAW: stored in the project, drawn in the device panel and connected to everything above.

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
