# Preset browsing

**Status (2026-12-29):** decided, not started.

Presets belong to their device. They are browsed in the device's header, and the Device Browser lists devices.

## Decisions (founder, 2026-12-29)

1. Presets appear in the preset menu of the device header (the folder icon). They are no longer rows of their own in
   the Device Browser.
2. In the Device Browser, the presets of a device can be opened while that device is previewed.
3. The factory patches of the ported odPlugs come back after this is built (see "Afterwards").

## Today

- **Device header** (`ui/devices/DeviceEditor.tsx`): the folder icon opens a menu with every preset of the device, user
  presets first, then stock, then community (`PresetService.presetsFor`). It is one flat list by name, without search, tags,
  author or description. The arrows beside it (`PresetPager`) step through the same list. With hundreds of presets
  neither is usable.
- **Device Browser** (`ui/browse/DeviceDialog.tsx`, `DeviceCatalog.entriesFor`): lists devices, presets, racks, chains,
  scripts, soundfonts and plugins in one list. Devices come first, the rest is sorted by name, so the presets of all
  devices are mixed.
- Only the Device Browser offers Edit, Duplicate, Delete, Save to Disk and Share on the community for a user preset
  (`presetCommands`), and shows a preset's description, author, licence and download size.

## Plan

### 1. One preset list for a device

A component that shows the presets of one device: search, tags, source (cloud, community, this device), the folder of the
preset (`PresetMeta.folder` exists), and for the selected one its description, author, licence and download size.
A click applies the preset at once so it is heard, the arrow keys step through the list as shown.
The commands of a user preset move here from the Device Browser.
The list only builds the rows that are in view, so 500 presets open as fast as five.

### 2. The device header opens it

The folder icon opens this list in place of the menu. The arrows of the pager step through the list with its current
search and tags. The audition works as in the Device Browser: Cancel brings back the sound from before, Ok keeps the new
one as one undo step (`EditingCheckpoint`).

### 3. The Device Browser lists devices

- `entriesFor` gives no entries for presets of the categories `instrument`, `audio-effect` and `midi-effect`.
- The card of a previewed device gets a button that opens its presets, with their number. It shows the same list for the
  device in the slot; a chosen preset is auditioned there, and Ok keeps it.
- "Show presets" goes from the toggles, unless racks and chains stay (open question 1).
- A device without presets shows no button.

### 4. Texts that name presets in the Device Browser

- openDAW: the tour step "Instruments and Presets" (`ui/tour/TourSteps.ts`), tooltips and preferences labels. Tutorials
  are checked for steps that choose a preset in the Device Browser.
- Community site: the intro of the Presets page, "Presets and scripts" in the manuals, `plans/21-presets.md`. They change
  with the release that brings this.

## Open questions

1. **Racks and chains.** A rack is a complete track with instrument and effects, a chain is a row of effects. A chain
   belongs to no single device, so no device header can show it. Suggestion: both stay in the Device Browser.
2. **Search.** Typing the name of a preset in the Device Browser finds nothing any more. Suggestion: Spotlight, which
   lists presets already, stays the way to find one by name across all devices.

## Afterwards

The factory patches of the ported odPlugs come back as presets: OB-Xf (493 patches in 18 categories), Helm, Odin2 and Six
Sines. Before that:

- The terms of the patches are checked and their authors credited.
- Decide how they ship: with the plugin's package or as stock presets.
- Each needs a converter from the original's format. What a port leaves out (in OB-Xf MPE and its modulation matrix) is
  lost, so patches that rely on it are named.

## Related

- `preset-folders.md`: folders for the user's own presets. Its user interface part describes the earlier preset browser
  (`PresetBrowser.tsx`, `DeviceItem.tsx`), which is gone. Its storage part still applies, the folders would appear in the
  list of step 1.
- `presets-commons.md`: phase 2 still lists "Folders shown in the preset browser", which step 1 covers.
- `device-browser-nonmodal.md`: keeps the Device Browser open while the device is edited.

## Tests

- `entriesFor` gives no device presets, for every slot type.
- The number on the button and the list agree with `presetsFor`, for stock devices and for plugins.
- Audition from the header: preset, preset, Cancel leaves the project unchanged; preset, Ok is one undo step.
- 500 presets: opening the list and typing in its search stay fluid.
