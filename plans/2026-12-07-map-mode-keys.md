# Map Mode learns keys

PR 2 of the roadmap in `2026-11-24-learn-key.md`. Map mode learns MIDI and keys at once: whatever arrives first
after a parameter is clicked becomes its mapping. No MIDI/Key switch, the input already tells which kind is meant.

## Flow

The MIDI button always opens the Mapping screen. Click a parameter, then move a knob or fader for a MIDI mapping
or press a plain key for a key mapping. Either replaces what the parameter had. A key that a shortcut uses is
refused. Escape clears the selection, a second Escape closes the screen. Without MIDI access the panel offers
"Enable MIDI", keys work regardless (Safari).

## Design

- `MIDILearning.mapKey` binds a key to the map target. While map mode has a target, a window capture listener
  takes plain keys (no Ctrl/Cmd, Shift, Alt, repeat, text input) before the shortcuts, sharing its filter with
  `learnKey`. Keys pass through while no target is selected, a dialog is open or a text field has focus.
- `ControlSource` gets `"key"`. The mapping pointer still reports `"midi"` for every mapping box, so a key
  mapping adds `"key"` next to it and the yellow key style comes after the MIDI style in sass. A mapping that
  changes kind re-registers and notifies, so rings update in place.
- Map mode frames get `midi-map-key` (yellow), next to `midi-map-mapped` (orange).
- `MidiButton` no longer requests MIDI access on its first click; the panel's "Enable MIDI" does, shown only
  where Web MIDI exists.

## Known limits

- The mapping list, preset export and manual stay MIDI only (PR 3).
- Map mode listens on the main window only, like `learnKey`.

## Acceptance

- Safari: the header button opens the screen, a clicked parameter binds a key, its ring turns yellow.
- Chrome with MIDI: a CC binds as before and replaces a key mapping, the ring turns orange.
- Without a target Space plays; typing in the search binds nothing; Escape in the search only leaves the field.
