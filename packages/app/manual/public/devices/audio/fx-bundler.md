# FX Bundler

Holds a chain of effects as one device, with dry and wet levels and macros that move many parameters with one value.

---

![screenshot](fx-bundler.webp)

---

## 0. Overview

_FX Bundler_ wraps a serial chain of effects into a single device. There is one for audio effects and one for MIDI
effects, both called FX Bundler and found in their section of the device list. **Wrap into FX Bundler** in an effect's menu puts
the selected effects of a chain into a new one.

A bundler is saved and shared like any device: **Save Preset** in its menu stores the bundler with its whole chain and
its macros. This replaces effect chain presets. A chain preset saved before still loads, it arrives as a bundler
holding its chain.

Example uses:

- A guitar chain (drive, cabinet, delay, reverb) saved as one preset
- One knob that opens up a delay and a reverb together
- An arpeggiator with a pitch shift after it, moved around as one MIDI device

---

## 1. Chain

The top line shows the devices inside the bundler as icons, in chain order. The device grows wider when more icons need
the space.

- **Click the line** to open the chain in the device panel, or click an icon to open it with that device selected. The
  header then shows the bundler's name with a **back** button. Add, remove, reorder and edit the devices there like in
  any chain.
- **Drag an icon** to reorder it, or drop it on another chain, a composite layer or another bundler to move it there.
  Hold Alt to copy it instead.
- **Drop a device** from the browser or another chain onto the line to insert it at the red marker.
- **+** at the end of the line adds a device.

A disabled device inside the bundler is skipped, exactly as in any chain.

---

## 2. Macros

A macro is one value that moves several parameters of the devices inside the bundler at once. Each parameter moves
**relative to where its own knob stands**: the macro adds an offset to it.

The list below the chain shows every macro with its name and value, and below it a row for every parameter it moves:

- **Target**, the device and the parameter
- **Min**, the value the parameter reaches with the macro at 0 %
- **Max**, the value the parameter reaches with the macro at 100 %

Min and Max are shown in the parameter's own unit and follow its knob. Drag them to change the range, double-click to
type a value. A Min above the Max reverses the direction: turning the macro up turns that parameter down.

Switches can be mapped too. A switch flips once its position plus the offset passes the middle, so a new mapping of a
switch moves it to its other position: it flips at 50 % of the macro.

Adding:

- **Add Macro** at the end of the list opens a menu of every parameter in the bundler's chain, grouped by device, and
  creates a macro moving the one you pick. The bundler's own Dry and Wet are not offered, they belong to the bundler
  around it, if any.
- **Add Parameter** below a macro's parameters adds another parameter to that macro. Parameters the macro already moves
  are left out of the menu.
- **Map to Macro** in the right-click menu of any knob or switch inside the bundler maps it to an existing or a new macro.

Editing:

- Click the arrow before a macro's name to fold its parameters away or show them again.
- Double-click a macro's name to rename it. Right-click it to map a parameter, rename or delete the macro.
- The **×** at the end of a row deletes that macro or that parameter.
- The macro value can be automated, modulated and learned to a MIDI controller like any knob.

A parameter keeps its mapping only while its device stays in the bundler's own chain. Moving the device out removes the
mapping. Copying a single device out of the bundler leaves the macros behind, they travel with the bundler.

---

## 3. Dry and Wet

Audio bundler only. The bottom line holds two levels in decibels:

- **Dry**, the level of the untouched input. Off (−∞) by default.
- **Wet**, the level of the chain's output. 0 dB by default.

With the defaults you hear only the chain. Bring Dry up to blend in the original signal, for example for parallel
processing.

---

## 4. Bundlers inside bundlers

A bundler can hold another bundler, for example a finished drive chain with its own macros placed inside a larger
chain. Each bundler's macros look after its own chain:

- The inner bundler's macros move the devices inside it.
- The outer bundler's macros move the devices in the outer chain, including those inside an FX Composite there, and
  the inner bundler's own controls: its **Dry**, its **Wet** and its **macros**. They never reach the devices inside
  the inner bundler directly.
- In the outer bundler's **Add Macro** and **Add Parameter** menus, the inner bundler appears as one entry listing
  Dry, Wet (audio only) and its macros by name. A mapped inner macro shows as "bundler name · macro name".
- Moving a device into the inner bundler, wrapping devices into a new bundler, or moving the inner bundler out or
  into another bundler removes the outer macros' mappings that no longer reach them, inside the same undo step.
- An outer macro moving an inner macro moves everything that inner macro is mapped to, each within its own range.
- **Map to Macro** on a knob inside the inner bundler offers the inner bundler's macros. On the inner bundler's Dry,
  Wet and macro values it offers the outer bundler's macros.

---

## 5. Technical Notes

- At the default levels (Dry off, Wet 0 dB) a bundled chain sounds exactly like the same devices placed directly in the chain.
- An empty bundler passes its input through untouched.
- Macro offsets add in the parameter's normalized range on top of automation and modulation, then the result is
  clamped to the parameter's range.
- A MIDI bundler's meter shows the notes its last device sends.
