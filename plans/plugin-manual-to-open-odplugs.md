# Move the plugin manual to open-odplugs

**Status (2026-12-23):** phases 1, 2 and 4 done. Left: 3 (formats travel with the kit) and 5 (take the guide out of openDAW).

## Goal

One manual and one skill for making odPlugs, both in [open-odplugs](https://github.com/andremichelle/open-odplugs).
openDAW keeps only what is generated from its source: the TypeScript and Rust reference and the formats.

| | Today | After |
|---|---|---|
| Guide | `packages/studio/plugin-docs/docs/guide` 01 to 17 | `open-odplugs/skills/opendaw-odplug/manual`, 01 to 21 |
| Formats (18) | generated into the guide | generated in openDAW, shipped with `@opendaw/plugin-kit`, copied into the manual |
| Skill | `opendaw-plugin`, from dev.opendaw.studio | `opendaw-odplug`, `npx skills add andremichelle/open-odplugs -g` |
| Reference | `/docs/plugins/` | unchanged |
| Pages to read | `/docs/plugins/guide/...` | opendaw.community/manuals/create-a-plugin/... |

## Order

Each phase leaves every link working. The old pages go last.

### ~~1. Publish the manual~~

1. Compare chapters 01 to 17 with openDAW once more, so that no later change there is lost.
2. Commit and push open-odplugs: manual, skill, `AGENTS.md`.
3. Install the skill from GitHub into an empty folder and check that all chapters come along.

### ~~2. Show the manual on the Community~~

1. opendaw.community/manuals/create-a-plugin takes the place of "Share a plugin": how to start, the list of chapters, how
   to share. Each chapter has its page below that address. The old address forwards.
2. `npm run odplug-manual` in opendaw-community brings the chapters over from open-odplugs. It runs after every change of
   the manual, followed by a deploy.

### 3. Formats travel with the kit

1. `plugin-docs/scripts/formats.ts` also writes `formats.md` into `@opendaw/plugin-kit`, which publishes it.
2. `npm run formats` in open-odplugs copies it from the installed kit over chapter 18, so its version is the kit's.
3. Needs a release of the kit. Until then the copy for 0.0.10 stays.

### ~~4. openDAW links to the new place~~

1. "Plugin Docs" in the odPlug tab (`PluginBrowser.tsx`) and the entry in `HelpFeedback.tsx`.
2. The manual page `packages/app/manual/public/opendaw-plugins.md`: link and skill command.
3. `packages/studio/plugin-kit/README.md`: link and skill command.
4. `packages/studio/sdk/MIGRATION.md`. The README of opendaw-sdk-bundlers follows with phase 5.
5. The first lines of `crates/abi/src/lib.rs`.

### 5. Take the guide out of openDAW

1. Delete `docs/guide` 01 to 17 and `skill/SKILL.md`. `docs/index.md` becomes a short page: what the reference covers and
   a link to the manual.
2. `scripts/build.ts`: no skill any more, `llms.txt` holds the reference and the formats and names the manual's address.
3. Every old address `/docs/plugins/guide/<chapter>/` stays as a page that forwards to the same chapter on the Community.
4. `npx skills add https://dev.opendaw.studio/docs/plugins` ends. Whoever installed the old skill keeps an old copy, the
   changelog names the new command.
5. `AGENTS.md`: a change to what a plugin can call also changes the manual in open-odplugs.

`packages/studio/stock-plugins/docs/moving-a-stock-device.md` stays, it is about openDAW's own devices.

## Checks

1. The docs build passes and every link in both places leads somewhere, headings included.
2. Every old guide address forwards to its chapter.
3. Phone and desktop width of the manual pages.
4. A fresh agent with only the new skill builds an effect, an instrument and a MIDI effect from one sentence each. What
   it stumbles over goes into chapter 21. This also closes phase 4 of `plans/opendaw-plugin-docs.md`.

## Risk

The guide and the API live in two repositories, so a change to the API can leave the manual behind. The reference stays
next to the source and is always current, the agent rule in phase 5 covers the guide.
