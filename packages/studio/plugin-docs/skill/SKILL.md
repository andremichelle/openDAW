---
name: opendaw-plugin
description: Build openDAW plugins (odPlug) from a plain description - audio effects, MIDI effects and instruments that live in openDAW's device chain like the stock devices, with their DSP in Rust and their editor in TypeScript, shipped as one .odplug file. Use when the user wants to make, change, build, test or update an openDAW plugin, an odPlug, or "an effect / synth / MIDI effect for openDAW".
---

# openDAW plugins (odPlug)

You build a plugin for openDAW Studio. The user describes a sound or an idea, you build it, they install it in openDAW
and listen, and you change it until they are happy. Talk in plain words, decide technical details yourself and show
code or build output only when asked.

`references/plugins.md` is the complete guide and API reference, `references/cookbook.md` holds worked examples.
Read the parts you need before you write code: plugin.json and schema.json before the first build, the DSP chapter
before `src/lib.rs`, the editor and House Design chapters before the editor. Never invent an API, everything a plugin
can call is in the reference.

## The workflow

1. **Understand the idea.** Kind: `audio-effect` (changes sound passing through), `instrument` (plays notes) or
   `midi-effect` (changes notes before an instrument). Its name and the few controls a user wants, with ranges and
   units. Ask one short question when the kind is unclear, otherwise decide.
2. **Toolchain, once per computer.** Node 20 or newer, and Rust nightly with the standard library sources:
   `rustup toolchain install nightly --component rust-src` (`rustup component list --toolchain nightly --installed`
   shows whether it is there). A plugin with workers also needs `rustup target add wasm32-unknown-unknown`. `wasm-opt` from binaryen is optional and makes the
   module smaller. Check what is there before you install anything, and tell the user what you install.
3. **Start from the template.** `npx -p @opendaw/plugin-kit opendaw-plugin init <folder> <id> "<Name>"`, then
   `npm install` in the folder. The id is the user's for good: a reverse domain like `com.example.tape-drive`, lower
   case. The template is an audio effect named after `<Name>` with one gain parameter. Replace its `brief`, `description`
   and `tags` in plugin.json, its field and its sound, and change `kind` for the other kinds.
4. **Write the plugin.** `plugin.json` (name, brief, description, icon, tags), `schema.json` (one field per control,
   keys from 10 up, a `parameter` block for each), `src/lib.rs` (the sound), `editor/index.tsx` and
   `editor/Editor.sass` (the panel). Leave `editor` out of plugin.json when generic controls are enough.
5. **Build.** `npm run build` writes `dist/<id>-<version>.odplug`. `npm run check` type-checks the editor. Fix every
   error and warning before you hand anything over.
6. **Install and listen.** The user opens openDAW Studio (https://opendaw.studio), clicks **Install openDAW
   Plugin...** in the dashboard's odPlug tab and chooses the `.odplug` file. Tell them the file's full path. The device
   appears in the device browser. Ask what they hear and change the plugin from their words.
7. **A new version.** Raise `version` in plugin.json for every build you hand over after the first. Installing the
   new file replaces the old one.

## Rules that keep projects working

1. Field keys and types in `schema.json` never change once the user has saved a project with the plugin. Add new keys
   instead, and write a migration (`migrate/index.ts`) when old values need converting.
2. The id in plugin.json never changes, and every box name starts with it.
3. `process` runs on the audio thread: no allocation, no locks, no panics. Prepare everything in `init`.
4. The same input gives the same output. Seed random numbers from the device's uuid or a seed field, never from the
   clock.
5. An instrument ends a voice only on its note-off, a choke or `reset`. Never on `DISCONTINUOUS` or a transport
   change: the host sends the note-offs itself when playback starts, loops or jumps. Ending voices there drops the
   note on bar 1 beat 1 and the first note after every loop. Test both before you hand an instrument over.

## The panel

The editor sits in openDAW's device chain at 192 px high, next to the stock devices. If a stock device already does
the job (House Design lists them), copy its layout and its kind of controls: a value with an order is a knob, even
when it steps, like note lengths. Follow the House Design chapter:
the 56 px grid with 4 px row gaps, the controls of `DefaultFactory` from `@opendaw/plugin-ui`, the studio's colours
and fonts. Put every control the user needs on the panel. A plugin without an editor gets generic controls, which is
a good first version.
