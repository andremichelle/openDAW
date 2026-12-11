# Boot size

**Status (2026-12-11):** partly done. Phases 1 to 5 shipped on next-release (bdca90d14, 95424765f, db6fff427, 7f66a3926, 66794c4a0). Phase 2 still has the live room and peer sample transfer checks open on DEV. Phase 6 (catalogue) is left on purpose.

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

1. ~~**Measure in the repo.** A script that builds the studio and prints the table above per release (sourcemap per
   package, engine per crate from `engine.symbols`), so every phase shows its effect. Record the numbers here.~~
   `npm run boot-size` (`-- --build` builds the studio first) prints the files at boot (the entry with its static
   imports, the fonts `FontLoader` loads, `engine.wasm` and `catalogue.json`), transferred as `public/.htaccess` sends
   them, `main.js` by package from its sourcemap and `engine.wasm` by crate from `engine.symbols`. Baseline below.
2. **Lazy features in `main.js`.** Each moves into its own chunk, loaded on first use, like `ExternalLib.JSZip`:
   1. the plugin frame runtime, fetched as a file when the first plugin editor opens (the dashboard no longer loads it);
   2. `jszip` in `p2p/AssetZip.ts`;
   3. `markdown-it` behind the manual pages;
   4. `yjs` behind live rooms and the chat;
   5. DAWproject import and export behind their menu entries.
   Check: every feature still works on first use from a cold start, and after a deploy while an older release is
   still open (its chunk names carry the release uuid).
3. ~~**The font.** `OpenSans-Regular.ttf` (128 KB, not compressed) becomes woff2, like Rubik.~~
   Removed instead: only the hidden tap button named it, and the VU meter imports its own Open Sans. Boot 1171.9 KB.
4. ~~**`zod`.** It is needed at boot, so it cannot be deferred. Measure `zod/mini`, which has the same schemas with
   functions instead of methods. The adapters export zod schemas to SDK consumers, so their exported types must stay
   identical, or this phase stops at the studio's own uses.~~
   Found first: 164 KB of the 349 were zod's error message locales. `import {z} from "zod"` and `UUID.zType(z)` use
   the namespace as a value, so Rollup kept all of it. With `import * as z from "zod"` and `UUID.zType({string:
   z.string})` zod is 86.8 KB in `main.js`, the types stay identical. `main.js` 711.3 KB transferred, boot 1120.2 KB.
5. ~~**Engine code size.** Move the per-sample code (render, region players, voice and parameter loops) out of the parts
   that only run when the project changes, and compile the latter for size (`opt-level = "s"` or `"z"`) while the hot
   crates keep `3`. Check with the core-wasm render tests: bit-identical output, and render CPU time measured before
   and after on the same projects.~~
   Measured first with the whole `engine` crate at `"s"`: the 12 fixture projects render bit-identical, CPU time of
   20000 quanta each, interleaved runs, median of three, on a quiet machine: total -1.0%, every project within 4%.
   `"z"` was 21 KB smaller transferred, but `tape-tempo` took 6.8% longer. So `engine` is `"s"` and no code moves.
   `engine.wasm` 1017.5 KB (was 1553.9), 276.9 KB transferred (was 340.1). Boot 1056.9 KB.
6. **Catalogue.** `catalogue.json` carries the 49 `schema.json` files (240 KB unpacked, 23 KB transferred). Leave it
   unless phase 1 shows its parse time matters.

## Acceptance

1. The dashboard and an opened demo project transfer less, with the numbers from phase 1 before and after each phase.
2. Every lazy feature works on first use, also with an older release still open after a deploy.
3. Engine output is bit-identical, render CPU time is not higher.

## Baseline (`npm run boot-size`, next-release 677872c96, 2026-12-09)

| File | Transferred KB | Unpacked KB |
|---|---|---|
| `main.js` | 915.5 | 4278.5 |
| `engine.wasm` | 340.1 | 1553.9 |
| `fonts/OpenSans-Regular.ttf` | 127.8 | 127.8 |
| `plugins/catalogue.json` | 22.5 | 267.9 |
| `fonts/rubik-400.woff2` | 18.5 | 18.5 |
| `fonts/rubik-300.woff2` | 17.1 | 17.1 |
| `VideoOverlay.js` | 9.9 | 29.0 |
| `main.css` | 0.9 | 2.8 |
| **sum** | **1452.3** | **6295.5** |

1. `VideoOverlay.js` is the chunk of `lib-std`, `lib-dom` and `lib-jsx` that `main.js` shares with
   `overlay-preview.html`. Rollup names it after one of its modules, it is needed at boot.
2. The server sends a `.br` file only for js, css, html, json, svg, xml and wasm. `OpenSans-Regular.ttf` goes out
   uncompressed.

`main.js` by package, the largest (minified KB): `studio/core` 484.1, `studio/adapters` 404.8, `zod` 349.9, the timeline
348.5, `studio/plugin-frame` 280.0, the pages 189.9, the device editors 189.2, `studio/boxes` 165.1, `studio/icons`
123.0, `jszip` 95.9, `studio/scripting` 88.9, `markdown-it` 71.1, `yjs` 58.9.

`engine.wasm` by crate (code KB, 1513.2 in all): `engine` 671.1, `core` 316.5, `alloc` 250.8, unmangled exports and
`memcpy` 122.4, `engine_env` 42.7, `boxgraph` 40.8, `signalsmith` 26.7, `bindings` 19.2, `libm` 11.9. The largest
function is `reconcile_units` with 116.9.

## Phase 2 (checked in the browser, deployed to DEV)

`main.js` 762.8 KB transferred (was 915.5), 3581.5 KB unpacked (was 4278.5). Boot 1299.5 KB (was 1452.3).

| Feature | Chunk | How |
|---|---|---|
| plugin frame runtime | `frame-runtime.js`, 76 KB transferred | `PluginFrames` imports the source with the first editor, the frame enters the page with its srcdoc |
| `jszip` | its own chunk | `AssetZip` imports it in each function, they were async already |
| `markdown-it` | its own chunk | `MarkdownLoader` for the note pad, changelog and manifesto, `isManualsPath` from `@opendaw/studio-markdown/links` |
| live rooms, `yjs` | `StudioLiveRoomConnect.js`, 36 KB | `LiveRooms.connect` from the menu, the dashboard, the spotlight and `/join` |
| DAWproject | `DawProjects.js`, 21 KB | `StudioService` imports it in its import and export |

`studio-core` re-exports `ysync` and `dawproject` for the SDK, so Rollup kept their modules. The studio's
`vite.config.ts` marks these modules as free of side effects at load (they only declare namespaces), Rollup then
keeps them where they are used. Every SDK export stays.

Check in the browser, from a cold start and after a deploy with an older release open: a plugin editor, a peer
sample transfer in a live room, the note pad, the changelog, the manifesto, a live room from each entry, DAWproject
import and export.

Checked on the preview build, 2026-12-09: nothing of the above loads at boot. A plugin editor loads
`frame-runtime.js` with the first editor and works, the note pad, changelog and manifesto render Markdown, a DAWproject
export loads `DawProjects.js` and `jszip` and saves a zip, `StudioLiveRoomConnect.js` loads. Open on DEV: a live room
from each entry and a peer sample transfer.
