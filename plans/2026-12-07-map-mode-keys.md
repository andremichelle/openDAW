# Map Mode learns keys: one learn mode for MIDI and computer keys

PR 2 of the roadmap in `2026-11-24-learn-key.md`. Map mode learns MIDI and keys at the same time, so there is
no MIDI/Key switch. Whatever arrives first after a parameter is selected becomes its mapping.

## Why

Learn Key (PR 1) only works one parameter at a time through the context menu. Map mode is the fast way to map
many parameters, but it is MIDI only and unreachable without MIDI access (Safari). A switch between a MIDI and
a Key mode would add a control and a state the user has to keep in mind, while the input itself already tells
which kind of mapping is meant.

## Flow

The MIDI button in the header always opens the Mapping screen, and every mappable parameter shows a ring. Click
a parameter to select it. Move a knob or fader and it gets a MIDI mapping, press a plain key and it gets a key
mapping. Either replaces what the parameter had before. A key that a shortcut uses is refused. Escape clears
the selection, a second Escape leaves the screen. Without MIDI access the panel offers "Enable MIDI", keys work
regardless.

## Goals

- Learn MIDI and keys in the same map mode, first input wins.
- Map mode works without MIDI access.
- Key mapped parameters are recognisable: their own ring colour and a `"key"` control source.

## Non-goals

- Key mappings in the mapping list, preset export, manual (PR 3).
- MIDI and key on the same parameter (later).

## Anti-goals

- A plain key must never bind while no parameter is selected: Space and the other shortcuts keep working in
  map mode.
- Typing in a text field (the panel's search) must never bind a key.
- Existing MIDI map mode behaviour stays identical once MIDI access is granted.

## Approaches

1. **One learn mode, first input wins** (chosen). `mapMode` stays a boolean, no new UI state. PR 3's list
   shows both kinds in one table with a Source column.
2. **MIDI | Key switch in the panel header.** `mapMode` becomes off, MIDI or Key. Clear about what gets learned,
   but one more control and state, and the list would have to be filtered per mode.
3. **A second header button or a dropdown on the MIDI button** that opens the screen in Key mode. Crowds the
   header or makes every open two clicks, and the MIDI access logic gets tangled with it.

The roadmap planned approach 2. The user picked 1 because the input already decides the kind of mapping.

## Design

- **Header button.** `MidiButton` opens and closes the Mapping screen on every click, also without MIDI access.
  It no longer requests access on its first click. The active (orange) state still shows MIDI access.
- **Enable MIDI.** Without MIDI access the panel header shows an "Enable MIDI" button where Web MIDI exists
  (`MidiDevices.canRequestMidiAccess()`), and the target hint names keys only. Granting access hides the button.
- **Key capture.** While `mapMode` is on and `mapTarget` is set, a plain keydown (no Ctrl/Cmd, Shift, Alt, no
  repeat, not in a text input) is captured before the shortcuts, like `learnKey` does. A key that a registered
  shortcut uses is refused with the Learn Key message and the target stays selected. Otherwise
  `bindKey(target, code)` runs and the target is cleared. The capture lives in `MIDILearning` next to `receive`,
  sharing the key filter with `learnKey`.
- **Escape.** With a target selected, Escape clears it. Without one, Escape closes the Mapping screen.
- **Rings.** `MapTarget.frame` adds `midi-map-key` for key mapped parameters next to `midi-map-mapped`, with its
  own colour in the `midi-map-ring` mixin.
- **Control source.** `ControlSource` in lib-std gets `"key"`. The mapping pointer keeps reporting `"midi"` for
  every mapping box, so a key mapping adds `"key"` next to it and the key style wins in sass. The indicator
  tells them apart.
- **Hint.** "Click a parameter to map it", then "`<Parameter>`: move a control or press a key" (keys only
  without MIDI access).

## Left to the builder

- The key mapping ring colour, chosen from the existing palette in the mixin.
- How `registerMidiControl` learns which source it is (a parameter or a second method).
- Tests in `MIDILearning.test.ts`: key binds only with a target, refused shortcut keeps the target, MIDI still
  binds as before, a key replaces a MIDI mapping and the other way round.

## Acceptance

- Safari: the header button opens the screen, a clicked parameter binds a key, the ring shows the key colour.
- Chrome with MIDI: a CC still binds as today; a key on the same parameter replaces it.
- In map mode without a target, Space plays and shortcuts work; typing in the search binds nothing.
