# openDAW plugins: build integration, review, third-party plugins

**Status (2026-12-11):** done through section 7, merged into next-release (ed2ec4afc), DEV deployed, SDK published. Section 8: items 2 to 5 shipped, the SDK release (item 1) is out (SDK 0.1.4). Left: the check of item 6 (a plugin built only from the site and the skill) has no record.

Follows `plans/opendaw-plugins-home.md` and `plans/done/sdk-upgrade-plugins.md`. The finish line: a third-party openDAW
plugin, built outside this repository, runs in the studio and in an SDK consumer, after one large review of the
whole plugin system.

## 1. Goal

1. SDK consumers never copy the stock plugin files by hand. Their build tool does it, in the dev server and in the
   production build, always from the installed SDK version.
2. Every common build tool is tested with a real project.
3. The plugin system passes one large review at PROD quality.
4. openDAW plugins are open: anybody can build one, the studio loads it, an SDK consumer loads it.

## 2. Phase 1: build integration

1. One copy function in the SDK: it copies `@opendaw/stock-plugins/dist/plugins` of the installed version into a
   target folder, and only when the files changed.
2. A wrapper per tool:
   1. a Vite plugin (dev server and build)
   2. a webpack plugin, which also covers plain webpack setups
   3. a Next.js config wrapper `withOpenDAW(nextConfig)` for its webpack and its Turbopack builds
   4. a command `npx opendaw-plugins copy <folder>` for every other tool, used as a `prebuild` script
3. The wrappers pass the served url to the app, so `PluginPackages.serve(url)` and the copied folder cannot disagree.
4. The SDK README and `plans/done/sdk-upgrade-plugins.md` describe the wrapper instead of the manual copy.

### Result (2026-12-05)

1. `SdkAssets.install(base)` installs everything served under one folder: the workers, the engine, the stock
   plugins and the Neural Amp Modeler's `nam.wasm` (studio-core used a Vite-only `new URL("@opendaw/nam-wasm/...")`,
   now `NamWasm.install(url)`, the studio installs it from the same expression). A second call with the same folder
   waits for the first (React runs a setup twice in development).
2. `@opendaw/studio-sdk/vite` (`openDAW()`), `/webpack` (`OpenDAWWebpackPlugin`, also lets webpack resolve the
   packages' extensionless imports), `/next` (`withOpenDAW`), the command `opendaw-sdk copy <folder>`. All copy or
   serve the files of the installed version, the copy only when they changed, and refuse a folder they did not write.
3. The SDK README section "Runtime files" and the upgrade plan describe them.

## 3. Phase 2: bundler test repo

1. A repo `opendaw-sdk-bundlers` next to `opendaw-sdk-repro`, one folder per tool: Vite, Next.js with webpack,
   Next.js with Turbopack, plain webpack, esbuild, Parcel.
2. Every folder installs the local SDK packages with the repro's `scripts/pack-local.mjs`, nothing from npm.
3. Every folder runs its dev server and its production build, and an automatic browser check per build:
   1. `catalogue.json` loads from the copied folder
   2. a project with stock devices (an instrument, a MIDI effect, an audio effect, one with a worker) renders
   3. realtime playback starts
4. Done when all six folders pass both builds.

### Result (2026-12-05)

1. `../opendaw-sdk-bundlers` (private on GitHub, nothing pushed this weekend): the six folders plus `vite-plugin`,
   which installs a third-party `.odplug`. All seven pass in development and as a production build.
2. Fixes it found in the SDK: webpack needs extensionless imports allowed for the packages, Next.js in development
   runs a setup twice (`SdkAssets.install` waits for the first call), Parcel could not resolve the amp modeler's
   wasm (`NamWasm.install`), Parcel needs package exports on and an alias for zod 4 (README).

## 4. Phase 3: the large review

1. Scope: everything of the plugin system, studio, SDK packages, stock-plugins, plugin-ui, plugin-frame, the crates
   that load plugins, the wrappers of phase 1.
2. The review runs in a loop until a pass finds nothing above a nit: correctness, security of the frame boundary,
   AGENTS.md style, simplifications and abstractions, sibling call sites.
3. Every fix keeps existing behaviour identical, checked with the tests, the Rust suite, the repro and the bundler
   repo.

### Review pass 1 (2026-12-05)

Six reviewers: frame host, plugin-frame and plugin-ui, loaders, schemas and adapters, engine loading, stock-plugins
and editors. Fixed in this pass:

1. Loaders: the tar reader reads a header field within the field (a small file could hang the tab), refuses an
   archive with a path twice, a stock plugin cannot be replaced by an `.odplug` unless the caller asks for it
   (`install(archive, true)`), all schemas of a plugin are checked before any registers, a reinstall drops the old
   migrations, a load running while its plugin is installed again does not mark the new one loaded, module blob
   urls are revoked after import, a live room peer's unknown built-in box type becomes a placeholder instead of
   failing every other type of that sync, stock plugins take soundfont drops first, one lookup helper.
2. Frame host: open and save dialogs, dialogs, selects, menus and text inputs need a user gesture (one table), one
   modal at a time per frame, a view frame opens no dialog, at most 4 workers and 64 calls, a byte budget per edit,
   audio file boxes only for samples a pointer uses, caps on imported files and names, only the plugin's own
   shortcuts and play, stop, undo, redo pass, a third-party plugin sees only its own unit's selected notes (stock
   plugins as before), answers of a closed connection are dropped, a half gesture is sealed on reload, a frame that
   fails four times in 10 s stops with a message, dialog buttons replace the old ones.
3. Frame runtime and plugin-ui: a failed replica update aborts and the frame asks for a restart (`restart`
   message), an edit inside a studio update is sent after it, a cancelled text input is an abort, the sidechain
   button and tooltips release on close, init is guarded, `catchupAndSubscribe` gives the controlled value, frame and
   page agree on shortcuts and audio file pointers, no inline styles in plugin-ui, a typed request helper, the device
   menu syncs on changes instead of every frame, first tests for the replica.
4. Schemas: canonical field keys, names checked as the built identifier (reserved, unique), pointer rules, defaults
   and element types checked, tags policy in one place (other boxes carry no tags), ambiguous parameter names panic,
   arrays of automatable values get parameters, `SchemaValidation.check` is a type guard. box-forge shares the
   reserved names (generated boxes unchanged).
5. Engine: each bridge only for the box types that use it, module and state sizes capped, exports checked before
   linking, a failed link leaves the device silent with a notice ("could not be loaded and stays silent") instead of
   an engine restart, the request is cleared so a later install retries, a placeholder schema is replaced by the real
   one, plugin worker instances are released, a dead worker fails its jobs, offline jobs time out after 60 s, one
   module lookup order for realtime and offline, compiled modules are cached.
6. Stock plugins and editors: the catalogue is validated first, dist is cleaned, a missing wasm-opt stops a release
   build (`OPENDAW_ALLOW_UNOPTIMISED=1` for docs), device-type tag equals kind, one `Catalogue.entries()`, AGENTS.md
   style across all editors (casts, checks, function types, lets, comments, constructors, namespaces), Neon and
   Tubular tell the user about a wrong file, Cubed and Tubular tags swapped, texts fixed.

Left for pass 2: a plugin's `parameter` settings are checked when the parameters are built, not at validation; the
`notify` origin of a frame; a few hand-built clickables in editors stay because the house components would change
their DOM.

Open decision for André: a plugin's DSP module links into the engine's memory, as a native plugin does in a desktop
DAW, and its `migrate.js` runs in the studio's page. Isolating third-party DSP (its own instance behind a bridge, as
WCLAP does) is new infrastructure. Phase 4 goes ahead with the desktop model: a third-party plugin is installed by an
explicit user action with a warning that it runs with full access, and every import it gets is limited to its kind.

## 5. Phase 4: open openDAW plugins

1. `@opendaw/plugin-ui` is published: the controls an editor is built from.
2. `PluginEditorContext` moves into a published package, so a plugin author types against it.
3. The studio loads a plugin file (`.odplug`), the loading code exists (`PluginPackages.install`), the studio gets
   the way to use it and keeps the plugin for the next session.
4. An SDK consumer loads a plugin file with the same call.
5. A plugin from outside always shows its editor in a sandboxed frame.
6. A plugin author gets a template and a short manual: schema, DSP module, editor, packing into an `.odplug`.

### Result (2026-12-05)

1. `@opendaw/plugin-ui` builds a `dist` (bundle with its css, declarations, the three sass partials) and is
   publishable, the private studio-icons and studio-scrollbars are bundled in.
2. `PluginEditorContext` is already in the published `@opendaw/studio-adapters`.
3. The dashboard's odPlug tab has Install openDAW Plugin below its list (moved there from the studio menu 2026-12-08) (a warning that the plugin's code runs sandboxed, then
   `PluginStorage.install`, kept in OPFS `plugins/<id>.odplug`). The tab lists the kept plugins,
   Remove Plugin in their context menu (gone at the next start, moved there from the studio menu 2026-12-08). Boot installs the kept ones again and lists the ones that fail. Added plugins are in
   `PluginCatalogue.added`, the device browser lists them for their kind (`PluginFactories.effect/instrument` from
   the manifest), the script and storage workers get their schemas (`addedJson`, `installAdded`).
4. An SDK app calls `PluginPackages.install(archive)` and inserts with `PluginFactories.effect(manifest)`.
5. An added plugin's editor always runs in the sandboxed frame, the page never imports it (no preload either).
6. New package `@opendaw/plugin-kit`: the Rust crates `abi`, `math`, `dsp`, the command `opendaw-plugin init` (a
   template audio effect) and `opendaw-plugin build` (DSP with the engine's link flags, editor with the shared
   modules external, the `.odplug`), and its README as the manual. Not decided with André yet: whether this package is
   the way, see the final report.

## 6. Finish line

1. A third-party openDAW plugin, built in its own repository from the template with the published packages only.
2. It loads in the studio from its `.odplug`, its editor runs in a frame, a project with it saves, reloads, plays
   and renders.
3. The same plugin loads in a project of the bundler repo.
4. The review of phase 3 found nothing open above a nit.

### Result (2026-12-05)

1. `../opendaw-plugin-tremolo` (local): `opendaw-plugin init`, a sine tremolo with rate and depth, a canvas curve and
   two knobs, built from the packed packages only (`scripts/pack-local.mjs`), `dist/acme.tremolo-1.0.0.odplug`.
2. In the studio: installed through Plugins, restored at the next start, added from the device browser after Neon,
   its editor in the sandboxed frame, depth dragged to 96 % in the frame, saved, reopened after a restart with 96 %,
   played without errors (`screenshots/` in the plugin repo).
3. `vite-plugin` in the bundler repo renders it, full depth is quieter than none.
4. Review pass 2 (two reviewers over the new code): fixed are the soundfont plugin order, the device browser keys
   of added plugins (`plugin:<id>`), OPFS failures, a plugin installed but not kept, a stored file holding another
   id, the boot dialog that held the start, the upgrade message, the dead `added`/`subscribe`, the Vite middleware
   (only its folder, cached list), a broken-off copy, webpack headers without a dev server section or as a list or
   function, a base with a trailing slash, the kit refusing manifest files it cannot build, a relative cargo target,
   ids starting with a digit, plugin-ui's lib-dsp dependency. Open, decision for André: a third-party plugin's
   `migrate.js` and `import.js` run in the studio page (the install warning says the plugin has openDAW's access).
   Left as nits: a failed `SdkAssets.install` cannot be retried (the workers stay installed), the kit copies
   `SharedModules` by hand, Next.js lets its own isolation headers win over the app's.

## 7. Sandboxed plugin code (2026-12-07, André: keep plugin-kit, run the scripts sandboxed too)

1. ~~A plugin from a file runs its `migrate.js` in a hidden frame without the studio's origin (`PluginSandbox`, the
   CSP of the editor frames), one per plugin. A migration runs while a graph is decoded, which is synchronous, so the
   frame is asked first: `PluginMigrations.prepare(graph)` in the project migration and in
   `PluginLoader.ensureForGraph` (presets, scripts, the clipboard), on a copy of each box's values, its automation
   values and its modulation depths (`PluginSandboxMigrations.of`). The answer is kept by the box's state and written
   back in the synchronous pass (`apply`), a state that was migrated counts as answered. No answer, a wrong value
   type, an error or 5 s without answer is reported like a failed migration and leaves the box as it was.~~
2. ~~The migration gets `context.field(box, path)` with `getValue` and `setValue`, `remapAutomation` and
   `remapModulations` with a value map (`PluginSandboxMigrations.Migrate`). Stock plugins keep their migrations in
   the page.~~
3. ~~`opendaw-plugin build` bundles `migrate/index.ts` with everything it imports, the kit README documents it.~~
4. ~~A plugin from a file with `workers`, `script`, `accepts` or `import` is refused at install: that code has no
   sandbox yet. No code of a plugin from a file runs outside a sandbox.~~
5. ~~The import module of a plugin from a file runs in a hidden editor frame (view kind "import"): the studio sends
   the soundfont's bank, the frame runs `soundfont(services, bank, name, existing)` and sends its edits as one
   transaction, the studio marks it as one undo step. A device created for the import is pending until then, a
   cancelled or failed import reverts it. A soundfont dropped on a device goes to that device's own plugin when it
   accepts soundfonts (before, always to the stock Soundfont). The kit builds `import/index.ts`, the README documents
   it. `accepts` and `import` install again, `workers` and `script` stay refused.~~
6. ~~Checked: acme.sfnames (`../opendaw-plugin-sfnames`, a silent instrument with an import that writes the soundfont's
   name and preset count) installed, HS TB-303 dropped on it shows "HS TB-303, 18 presets", one undo restores the
   empty device (`screenshots/` in the plugin repo).~~
7. ~~Worker modules (`workers`, `editorWorkers`) of a plugin from a file install: a worker module is instantiated with
   no imports, it only computes on the bytes it is sent, so it needs no frame. The kit builds `workers/<crate>/`.
   Checked: acme.sfnames 1.1.0 with an editor worker that writes the name in capitals ("XYLOPHONE").~~
8. ~~A script that runs with the script module of a plugin from a file runs in a script worker started from a hidden
   sandboxed frame (opaque origin, cross-origin isolated, no network, no storage). The worker is studio-scripting's
   `ScriptWorker.bundle.js`, one file, the frame relays its messages and copies shared memory at the border.
   ScriptHost takes an optional sandbox and sends the modules' code along. Every other script runs as before.
   Scripts had no facade for a plugin from a file (listing the units of such a project failed), now its device is
   there with its key, its schema fields and its script module. Decided 2026-12-08: it stays untyped in the script
   API, typing it would cost existing typed scripts their `instrument.key` narrowing. The kit builds
   `script/index.ts`. Checked: acme.sfnames 1.3.0, a script reads key, field and module (origin null, no storage)
   and writes the field back into the studio. No code of a plugin from a file is refused any more.~~
9. ~~Checked: tremolo 1.1.0 with a migration that lowers depth above 90 %, installed after 1.0.0 was removed, opens
   the project saved with 96 % at 90 % (`screenshots/studio-tremolo-migrated.png` in the plugin repo).~~


## 8. Documentation, entry site and AI skill (2026-12-08, open)

Goal: anybody can build an openDAW plugin from one entry site, by reading it or by prompting an AI agent with its
skill, as the WebCLAP site does for WebCLAPs.

1. ~~Prerequisite, André: an SDK release. npm has `@opendaw/studio-adapters` 0.5.1, the plugin editor API is in 0.6.0.
   `@opendaw/plugin-ui` and `@opendaw/plugin-kit` (both 0.0.1) were never published, the kit's template and the
   README's `npx -p @opendaw/plugin-kit` need them. The other dependencies (`lib-std`, `lib-jsx`, `lib-dom`,
   `lib-dsp`, `studio-enums`) are on npm in the versions the kit asks for. The docs and the skill are written for
   the npm install and work once the release is out.~~ Released 2026-12-09 (studio-sdk 0.1.x, plugin-ui and plugin-kit published).
2. ~~Update the existing docs:
   1. `packages/studio/stock-plugins/docs/guide.md`: drop the "not available yet" notes (installing in the studio,
      sandboxed editors, building outside the repository), describe the sandbox of a plugin from a file.
   2. `packages/studio/plugin-kit/README.md`: the `record` element of `sampleTarget` and `ui.recordSample()`.~~
   Done in another form: the guide became the plugin docs site, which covers `record` and `recordSample()`. The kit
   README links the site, llms.txt and the skill.
3. ~~Entry site at opendaw.studio/docs/plugins/, deployed with the docs folder (no new hosting). Human readable HTML
   pages: what an odPlug is, getting started, plugin.json, schema.json, the editor, the DSP, workers, scripts,
   migrations, packing and installing, and the reference generated from the source (common device fields, schema
   format, editor context, plugin-ui factory, the reference plugin Fold), so the specification cannot drift from the
   code. Built by the stock plugin build, which writes `docs/plugins/index.md` today.~~ Done (2026-12-09): built by
   `@opendaw/plugin-docs`, live on DEV, linked from the dashboard.
4. ~~AI skill assembled from the same pages (SKILL.md plus references), served from the site and installed with one
   `npx skills add` line, as the WebCLAP skill. It tells the agent to start with `opendaw-plugin init`, keep field
   keys forever, build with `npm run build` and install the `.odplug` in the dashboard's odPlug tab.~~ Done
   (2026-12-09): `plugin-docs/skill/SKILL.md`, the docs build writes it with llms.txt and the cookbook as references to
   `docs/plugins/.well-known/agent-skills/`, `npx skills add https://opendaw.studio/docs/plugins -g` (verified
   against a local server).
5. ~~Manual page "openDAW Plugins" in the manual app: install and remove in the dashboard's odPlug tab, what an
   unavailable device means, a link to the entry site.~~ Done (2026-12-09): `manuals/opendaw-plugins`.
6. Check: a new plugin built only from the site and the skill, outside this repository, installs and plays in the
   studio. After the SDK release, the same from the published packages.
7. SDK release prerequisites (2026-12-09): `packages/studio/sdk/MIGRATION.md` lists every export removed after
   0.0.192 and its replacement (3599fd5bf). `npm run build-sdk` publishes from clean dist folders. Checked with
   `opendaw-sdk-repro` (`?created&assets`) against the locally packed packages.
