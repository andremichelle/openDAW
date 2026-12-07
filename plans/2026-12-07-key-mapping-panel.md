# Key mappings in the mapping panel

PR 3 of the roadmap in `2026-11-24-learn-key.md`. The Mapping panel lists MIDI and key mappings in one table,
export and import carry key mappings, and the manual describes mapping. One table because map mode learns both
kinds at once (PR 2): the panel shows what was learned, whatever its kind.

## Panel

- Columns: Source, Control, Track, Device, Parameter, Min, Max, Takeover, Encoding, Key Mode.
- **Source:** the MIDI device menu for MIDI rows, "Computer Keyboard" for key rows. **Control:** `CC 7` or the key
  as the shortcut system formats it (`Q`). Both replace the "MIDI Device" and "CC" columns.
- **Key Mode** (Toggle, Momentary) is a menu on key rows. Takeover and Encoding stay on MIDI rows. A cell that does
  not apply to the row is empty.
- Search, sort, select and delete work across both kinds. Search and sort see the key label.
- Empty list: "No mappings yet. Click a parameter, then move a knob or fader or press a key."
- `MIDILearning.mappingBoxes()` returns all mapping boxes for the panel. `controllerBoxes()` and
  `numberOfConnections` stay MIDI only, so the MIDI access prompt on load is unchanged.

## Preset

- Export writes version 2 with every mapping. Each entry adds `keyCode` (empty for MIDI) and `keyMode`
  (`MIDIKeyMode`), flat like the box.
- Import reads version 1 (as MIDI mappings, `keyMode` Toggle) and version 2. An imported key that a shortcut uses
  is imported anyway; the shortcut wins at runtime as it does after Learn Key.

## Manual

- New page "Mapping" (General, before "Mixer"): map mode, MIDI and key mappings, the table, Key Mode,
  export and import, limits (one mapping per parameter, shortcuts win).
- "Connect MIDI Device", section 1: the header button opens the Mapping screen since PR 2; access is granted with
  "Enable MIDI" there or when a track asks for it.

## Acceptance

- A project with MIDI and key mappings lists both; sorting by Control and searching for `Q` find the key row.
- Changing Key Mode in the table is one undo step and changes what the key does.
- Export then import into a fresh project restores both kinds; a version 1 file still imports.
