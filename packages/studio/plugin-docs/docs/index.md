# openDAW Plugins

The current guide is [Create a plugin](https://opendaw.community/manuals/create-a-plugin) on the openDAW Community. The reference
on the left stays here.

## Build instruments and effects for openDAW

An openDAW plugin is one device: an instrument, an audio effect or a MIDI effect. It appears in openDAW's device
browser next to the stock devices, with its own editor, automation, modulation, presets and script access. Its sound
is computed in Rust compiled to WebAssembly, its editor is written in TypeScript. A plugin ships as one `.odplug` file
that anybody installs in the dashboard's odPlug tab. Every stock device of openDAW is built the same way.

```
npx -p @opendaw/plugin-kit opendaw-plugin init my-gain com.example.gain "My Gain"
cd my-gain
npm install
npm run build
```

Coming from VST3 or CLAP? [For VST and CLAP Developers](./guide/02-for-vst-and-clap-developers.md) maps every
concept you know to its counterpart here.

Start with the guide on the left: [What an odPlug Is](./guide/01-what-is-an-odplug.md), then
[Getting Started](./guide/03-getting-started.md). [plugin.json](./guide/04-plugin-json.md) and
[schema.json](./guide/05-schema-json.md) describe the two files every plugin has. The DSP pages explain the audio
side, the editor pages the controls, then scripts, migrations and packing.

The reference on the left lists every function the host offers a plugin's TypeScript: `PluginEditorContext` for the
editor, `DefaultFactory` for the house controls, `PluginImport`, `PluginScriptContext` and `PluginSandboxMigrations`.
The [Rust reference](/rust/abi/index.html) lists every function the host offers the DSP, in the crates
`abi`, `dsp` and `math`.

For AI agents the whole guide and the formats are one file: [llms.txt](/llms.txt).

An AI agent that supports skills (Claude Code, Codex, Cursor and others) installs the openDAW plugin skill with one
line, then builds a plugin from a description:

```
npx skills add andremichelle/open-odplugs -g
```
