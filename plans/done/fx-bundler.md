# FX Bundler

**Status (2026-12-11):** done. All five phases are on next-release (a927e395f, DEV deployed 2026-12-02). Leftover: `PresetService.saveAsChainPreset` is unused since the menu entry was removed.

A device that holds one serial chain of effects of one type, so a set of effects becomes one device, one preset and one
set of macro knobs. Two devices: **Audio FX Bundler** (audio effects) and **MIDI FX Bundler** (MIDI effects). They replace
effect chain presets as the way to share a chain.

## What the user sees

Device panel, bundler editor, top to bottom
- The chain as one line of device icons, no header. The device grows wider when the line needs it. Drag an icon to
  reorder or to move it into another chain, click an icon to jump into the chain (the device panel then shows the
  bundler's devices with a back button, like a composite cell). A + at the end of the line adds a device.
- The macro list, scrolling, fading at its edges.
- Audio FX Bundler only: one line with **Dry** and **Wet** in dB (default −∞ and 0 dB), like the FX Composite. The MIDI bundler's meter shows what its last
  device sends.
- Icon: `IconSymbol.Chain` (the `Box` icon looked like Free Reverb's cube).

Presets
- A bundler is saved like any device: "Save Preset" stores the bundler with its chain and macros.
- "Save Audio/MIDI Effect Chain" is removed from the menus.
- An existing chain preset from a user's own library still loads, as a new bundler holding the chain. The shared library
  holds no chain presets (98 single device presets on 2026-12-02), so this only covers local ones.

## Macros

A macro is a knob of the bundler that moves several controls inside its chain at once, each relative to where that control
stands. Macros are local to the bundler: stored inside it, saved with its presets, never listed with the global modulators.

Model
- A macro has a name, a value (0..1, automatable, MIDI-learnable) and any number of mappings.
- A mapping points at one parameter of a device inside the bundler's chain and has `min` and `max` (each -1..1, in the
  parameter's normalized range).
- The offset added to the parameter is `min + (max - min) * value`. `min > max` reverses the direction.
- Offsets add in normalized space on top of automation and global modulation, then clamp:
  `final = clamp(base + modulation + macro offsets, 0, 1)`. The knob shows the resulting value like a modulated knob.

Editor, macro list (one block per macro)
- Header row: name (double-click renames), value (drag, automatable, MIDI-learnable), delete. Its context menu:
  Map Parameter, Rename, Delete Macro.
- One row per mapping below it: target "Device · Parameter", min, max, delete.
  `min` and `max` show the values the control reaches at macro 0 and 1 from its current position, in the control's own
  unit (for example 2.1 kHz and 6.4 kHz), and follow the knob when it moves. Dragging them edits the offsets.
- **Add Macro** below the list opens a menu of every number parameter in the bundler, grouped by device, and creates a
  macro mapped to the pick. A mapping is added to an existing macro through its context menu or the knob menu.
- Empty list: "Add a macro to move parameters of the devices above."

Knob menu
- Every knob of a device inside a bundler gets "Map to Macro > (macro names) / New Macro". Not shown outside bundlers.

Rules
- Moving a device out of the bundler (drag, cut) deletes its mappings, inside the same undo step.
- Deleting a device or a macro deletes its mappings (mandatory pointers).
- A mapping targets a parameter in the bundler's own chain (composites included), or an inner bundler's dry, wet
  and macros, never a device inside an inner bundler. Only a macro of the bundler around it maps onto a macro.
  Its macro and mappings travel only with the bundler: copying or saving a single device from inside it leaves them
  behind.
- A device cannot be moved into a chain inside itself (every move path refuses it).
- A mapping whose offset is 0 leaves the parameter on its unmodulated path, bit-identical to an unmapped one.

## Boxes

New, all appended, no field reused.

`AudioFxBundlerBox` (`DeviceFactory.createAudioEffect`)
- `10` field `audio-effects` (accepts `AudioEffectHost`), the chain
- `11` float32 `mix`, deprecated before release, replaced by `14` `dry` and `15` `wet` (decibel, −∞ and 0)
- `12` field `macros` (accepts the new `FxBundlerMacro` pointer)
- `13` field `input` (accepts `SideChain`), the input tap, as `AudioEffectCompositeBox` has
- accepts `Pointers.Editing` so the device panel can open its chain

`MidiFxBundlerBox` (`DeviceFactory.createMidiEffect`)
- `10` field `midi-effects` (accepts `MIDIEffectHost`)
- `12` field `macros`
- accepts `Pointers.Editing`

`FxBundlerMacroBox`
- `1` pointer `bundler` (mandatory, `FxBundlerMacro`)
- `2` field `mappings` (accepts `FxBundlerMapping`)
- `3` int32 `index`
- `4` string `label`
- `5` float32 `value` (unipolar, 0), accepts Modulation, Automation, MIDIControl
- `6` boolean `minimized`, folds the macro's parameter rows

`FxBundlerMappingBox`
- `1` pointer `macro` (mandatory, `FxBundlerMapping`)
- `2` pointer `target` (mandatory, new `Pointers.MacroMapping`, onto a parameter field)
- `3` float32 `min` (bipolar, 0)
- `4` float32 `max` (bipolar, 0.5)
- `5` int32 `index`

`Pointers`: append `FxBundlerMacro`, `FxBundlerMapping`, `MacroMapping`. `MacroMapping` joins `ParameterPointerRules`,
`ExternalControlTypes` (so the knob listens to the engine value) and `mapPointerToControlSource`. It must not reuse
`Pointers.Modulation`: the knob adapter and the engine treat every `Modulation` pointer as a `ModulationBox`.

## Engine

Audio FX Bundler
- The composite path (`EffectCompositeSpec`) expects composite, entry boxes, entry chains. A bundler holds its chain on the
  device box, so it gets its own small path: `take_or_build_audio_member` (`effect_composite.rs`) learns the bundler type
  and builds `input tap -> chain -> mix`, as one `Member` that the chain wiring treats like a plugin.
- Mix: dry and wet dB gains, as the composite has.
- Reconcile per chain member like the leaf chain, parameter recursion through `visit_member_params`, `rebind_member`,
  `terminate_member`.

MIDI FX Bundler
- No MIDI container exists. MIDI effects run as a pull chain (`PullLink::MidiFx`). The bundler flattens: its enabled inner
  effects are folded in as consecutive links at its position, at every place a MIDI chain is built (leaf, midi-out,
  composite unit, slot, cell, about five sites), plus recursion for params and teardown, plus an `enabled` subscription.
- The bundler's own `enabled` off skips all its links.

Macros
- `bind_param_modulation` (`params.rs`) also scans `FxBundlerMappingBox` targeting the parameter. A mapping term adds
  `min + (max - min) * macro_value` to the modulation sum (`modulation.rs`), next to `BoundModulation`.
- The early return when no global modulators exist must not skip mappings.
- Macro values are read from the macro boxes (automation and MIDI learn come for free through the `value` field).

## Phases

1. ~~**Audio FX Bundler, chain only.** Boxes, adapter (`device-host`), factory in `EffectFactories.AudioNamed`, engine path,~~
   ~~editor (icons, reorder, add, mix, jump in and back), `DevicePanel.getContext` and `NestedHostExit` cases, clipboard and~~
   ~~`TracksManager` recursion. Tests: engine render of a bundled chain bit-identical to the same chain unbundled at mix~~
   ~~100 %, reorder, enabled off, nested bundler, copy/paste and undo.~~
2. ~~**Presets.** Bundler saves and loads as a device preset (incl. into a composite cell). Old chain presets load as a~~
   ~~bundler (hook in `PresetDecoder.insertEffectChain`, all callers go through it). Remove "Save ... Effect Chain".~~
3. ~~**MIDI FX Bundler.** Boxes, adapter, factory, flattened pull chain in the engine, editor without mix.~~
4. ~~**Macros.** Boxes, engine mapping terms, macro list UI, + menus, knob menu entry, knob display, move-out cleanup.~~
   ~~Tests: offset math incl. reversed range and clamping, macro automation, preset round trip with macros, undo.~~
5. ~~**Wrap up.** Scripting API (`AudioEffects`, `MIDIEffects`), manual page, device icons, changelog entry with the DEV~~
   ~~deploy.~~

## Decided

1. Dry −∞ and Wet 0 dB by default, a new mapping goes from +0 to +0.5, bundlers and composites nest both ways, both devices are
   named "FX Bundler" and told apart by their section.
2. Existing chain presets with more than one device load as a bundler (`PresetDecoder.insertEffectChain`), the menu
   no longer offers "Save ... Effect Chain". "Wrap into FX Bundler" in the effect menu bundles the selected effects.
