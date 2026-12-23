# openDAW Plugins

## The reference for odPlugs

An openDAW plugin is one device: an instrument, an audio effect or a MIDI effect. Its sound is computed in Rust compiled
to WebAssembly, its editor is written in TypeScript, and it ships as one `.odplug` file.

**The manual is on the openDAW Community: [Create a plugin](https://opendaw.community/manuals/create-a-plugin).** It
explains every part, from the first build to testing and sharing. This site is the reference next to it, generated from
the source of openDAW:

1. The TypeScript API on the left: `PluginEditorContext` for the editor, `DefaultFactory` for the house controls,
   `PluginImport`, `PluginScriptContext` and `PluginSandboxMigrations`.
2. The [Rust API](/rust/abi/index.html): every function the host offers the DSP, in the crates `abi`, `dsp` and `math`.
3. [Formats](./guide/18-formats.md): the fields of every kind of device, the schema format, pointer types, icon and
   colour names.

For AI agents the whole reference is one file: [llms.txt](/llms.txt). An agent that supports skills (Claude Code, Codex,
Cursor and others) installs the manual with one line, then builds a plugin from a description:

```
npx skills add andremichelle/open-odplugs -g
```
