# Mapping

Control parameters with the knobs and faders of a MIDI controller, or with the keys of your computer keyboard when
there is no hardware at hand. Every knob, slider and button of a device, the mixer and the modulators can be mapped.

## Map mode

Click the {icon:Midi} button in the app header to open the **Mapping** screen. While it is open, every mappable
parameter shows a ring:

- **Purple** — can be mapped
- **Orange** — mapped to a MIDI control
- **Yellow** — mapped to a key
- **White** — selected, waiting for a control or a key

Click a parameter, then either move a knob or fader on your controller or press a key. Whatever comes first becomes
the mapping and replaces the one the parameter had. Map as many parameters as you like, one after the other.

- Only plain keys are learned, without ⌘/Ctrl, Shift or Alt. Escape, Enter, Backspace and Delete are never learned.
  A key that a [keyboard shortcut](/manuals/keyboard-shortcuts) already uses is refused with a message.
- Press Escape to deselect the parameter, press it again to close the screen.
- MIDI controls need MIDI access. If it is not granted yet, click **Enable MIDI** in the screen's header and accept
  the browser's prompt. Keys work without it, also in Safari. When a project with MIDI mappings loads without MIDI
  access, openDAW asks whether to **Turn on MIDI**.

## Learn from the context menu

Right-click a parameter for **Learn Midi Control...** or **Learn Key...**, then move a control or press a key. A mapped
parameter offers **Forget Midi** or **Forget Key** instead.

## Key Mode

A key mapping has two modes, chosen under **Key Mode** in the parameter's context menu or in the mapping table:

- **Toggle** (default) — each press switches between the mapped Min and Max.
- **Momentary** — Max while the key is held, Min on release.

## The mapping table

The Mapping screen lists all mappings, MIDI and keys together. Click a column header to sort, use the search to
filter, and select rows to delete them in one step. Track and Device jump to the mapped device.

- **Source** — the MIDI device and channel the mapping listens to (all devices or one, all channels or one), or
  Computer Keyboard.
- **Control** — the CC number or the key.
- **Min** and **Max** — the range the control or key moves the parameter in, in the parameter's unit.
- **Takeover** (MIDI) — what happens when the knob and the parameter disagree: **Jump** sets the value at once,
  **Pickup** waits until the knob passes the current value, **Scaling** moves the value smoothly towards the knob.
  Takeover only applies to Absolute encoding.
- **Encoding** (MIDI) — **Absolute** for ordinary knobs, or one of the relative formats for endless encoders.
- **Key Mode** (keys) — Toggle or Momentary, see above.

## Export and import

**Export** saves all mappings of the project as a JSON file, **Import** loads one into this or another project. A
mapping finds its parameter by address first, then by track, device and parameter name. Mappings without a unique
match are skipped, and the import reports how many were imported, replaced and skipped. An import is one undo step.

## Limits

- A parameter has one mapping: MIDI or a key, not both.
- Keys do nothing while you type in a text field.
- A shortcut of a panel that has focus wins over a key mapping on the same key.
