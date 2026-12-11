# openDAW plugin docs site

**Status (2026-12-11):** partly done: phases 1 to 3 shipped (`packages/studio/plugin-docs`, cc71e9a51, live on DEV). Phase 4 is left: no record of the fresh agent test that builds a plugin from the site alone.

Goal (André, 2026-12-08): a website like the scripting docs that explains the odPlug specification with every host
API function, so any human or AI can build a plugin and use every feature.

## 1. Shape

1. New private package `@opendaw/plugin-docs` (`packages/studio/plugin-docs`), built like the scripting docs:
   TypeDoc with the clean-jsdoc-theme, the scripting docs' post-processing, served at `/docs/plugins/`.
2. Guide pages (markdown, `docs/guide/`): what an odPlug is, getting started with the kit, plugin.json, schema.json,
   the DSP, instruments and MIDI effects, the editor, samples and soundfonts, workers, the import module, scripts,
   migrations, packing, installing, updating and the sandbox, a cookbook of the stock plugins as examples.
3. TypeScript reference generated from the real sources, nothing copied: `PluginEditorContext`, `DefaultFactory`,
   `PluginImport`, `PluginMigrationContext`, `PluginScriptContext`, `PluginManifest`, the schema format. Their
   one-line `//` comments become one-line `/** */` comments (still one line, AGENTS.md), TypeDoc's notDocumented
   check fails the build for an undocumented member.
4. Rust reference: `cargo doc` of the `abi`, `dsp` and `math` crates, copied to `/docs/plugins/rust/`, linked from
   the menu and the DSP guide.
5. For AI: `/docs/plugins/llms.txt`, one markdown file with the guide, the manifest and schema format, the common
   device fields per kind and the reference plugin, generated (replaces stock-plugins' `docs/plugins/index.md`).
6. The docs workflow builds the package. The old `packages/studio/stock-plugins/docs/guide.md` moves into the guide.

## 2. Phases

1. ~~Package, TypeDoc reference with every member documented, builds clean.~~
2. ~~Guide pages, written against the code (each API named in a page checked to exist).~~
3. ~~Rust reference, llms.txt, workflow, links between them.~~
4. Check in the browser (every page renders, links resolve), then a fresh agent builds a plugin outside the
   repository from the site alone and it installs and plays in the studio.
