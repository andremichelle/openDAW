# Boot size

The dashboard of dev.opendaw.studio (release b6bb5262, 2026-12-09) loads 61 files, 1.5 MB transferred and 6.6 MB
unpacked. No stock device is loaded except `device_mastering` (22 KB). Goal: load at boot only what the dashboard and
an opened project need, with nothing changed in sound or behaviour.

## Measured

| File | Transferred | Unpacked |
|---|---|---|
| `main.js` | 914 KB | 4.3 MB |
| `engine.wasm` | 346 KB | 1.6 MB |
| `OpenSans-Regular.ttf` | 128 KB | 128 KB |
| `plugins/catalogue.json` | 23 KB | 268 KB |
| `device_mastering` | 22 KB | 58 KB |

`main.js` by source (minified bytes, from its sourcemap):

1. `zod` 350 KB. Used at boot by the preferences (`lib/fusion` Preferences), sample and soundfont metadata, and the
   server indexes (`opendaw-api/*`).
2. The plugin frame runtime 280 KB. `PluginFrames.tsx` imports `@opendaw/plugin-frame/runtime?raw` statically, so it
   is in `main.js` even on the dashboard. Every device editor of a stock plugin needs it once a project is open.
3. `jszip` 96 KB. `ExternalLib.JSZip` loads it lazily, but `p2p/AssetZip.ts` imports it statically.
4. `markdown-it` 71 KB, only for the manuals (`studio/markdown`).
5. `yjs` and `lib0` 80 KB, only for live collaboration (`core/ysync`, `ChatService`).
6. DAWproject import and export about 60 KB.
7. The studio itself: `studio/core` 484 KB, `studio/adapters` 405 KB, `studio/boxes` 165 KB, the timeline 348 KB, the
   pages 190 KB, the device editors 189 KB, the icons 123 KB.

`engine.wasm` by crate (1.5 MB of code, from `engine.symbols`):

1. `engine` 671 KB, compiled with `opt-level = 3`. `reconcile_units` alone is 116 KB, the audio unit module 274 KB.
   Most of it runs when the project changes, not per sample.
2. `core` and `alloc` 566 KB, generic code instantiated per type (`Vec`, maps, sorting, formatting).
3. The rest about 280 KB (box graph, bindings, Signalsmith, render).

## Phases

1. **Measure in the repo.** A script that builds the studio and prints the table above per release (sourcemap per
   package, engine per crate from `engine.symbols`), so every phase shows its effect. Record the numbers here.
2. **Lazy features in `main.js`.** Each moves into its own chunk, loaded on first use, like `ExternalLib.JSZip`:
   1. the plugin frame runtime, fetched as a file when the first plugin editor opens (the dashboard no longer loads it);
   2. `jszip` in `p2p/AssetZip.ts`;
   3. `markdown-it` behind the manual pages;
   4. `yjs` behind live rooms and the chat;
   5. DAWproject import and export behind their menu entries.
   Check: every feature still works on first use from a cold start, and after a deploy while an older release is
   still open (its chunk names carry the release uuid).
3. **The font.** `OpenSans-Regular.ttf` (128 KB, not compressed) becomes woff2, like Rubik.
4. **`zod`.** It is needed at boot, so it cannot be deferred. Measure `zod/mini`, which has the same schemas with
   functions instead of methods. The adapters export zod schemas to SDK consumers, so their exported types must stay
   identical, or this phase stops at the studio's own uses.
5. **Engine code size.** Move the per-sample code (render, region players, voice and parameter loops) out of the parts
   that only run when the project changes, and compile the latter for size (`opt-level = "s"` or `"z"`) while the hot
   crates keep `3`. Check with the core-wasm render tests: bit-identical output, and render CPU time measured before
   and after on the same projects.
6. **Catalogue.** `catalogue.json` carries the 49 `schema.json` files (240 KB unpacked, 23 KB transferred). Leave it
   unless phase 1 shows its parse time matters.

## Acceptance

1. The dashboard and an opened demo project transfer less, with the numbers from phase 1 before and after each phase.
2. Every lazy feature works on first use, also with an older release still open after a deploy.
3. Engine output is bit-identical, render CPU time is not higher.
