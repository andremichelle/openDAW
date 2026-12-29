# Preset browsing

**Status (2026-12-29):** decided. Step 0, the presets a plugin brings along, is built. Steps 1 to 4 are not started.

Presets belong to their device. They are browsed in the device's header, and the Device Browser lists devices.

## Decisions (founder, 2026-12-29)

1. Presets appear in the preset menu of the device header (the folder icon). They are no longer rows of their own in
   the Device Browser.
2. In the Device Browser, the presets of a device can be opened while that device is previewed.
3. The factory patches of the ported odPlugs come back in the preset menu of the device first (step 0), grouped, in one file
   inside the plugin. They are not in the Device Browser yet. OB-Xf starts, the others follow (see "Afterwards").

## Today

- **Device header** (`ui/devices/DeviceEditor.tsx`): the folder icon opens a menu with every preset of the device, user
  presets first, then stock, then community (`PresetService.presetsFor`). It is one flat list by name, without search, tags,
  author or description. The presets of a plugin follow in submenus (step 0). `PresetPager`, arrows to step through the list,
  is still in the code, but no header shows it.
- **Device Browser** (`ui/browse/DeviceDialog.tsx`, `DeviceCatalog.entriesFor`): lists devices, presets, racks, chains,
  scripts, soundfonts and plugins in one list. Devices come first, the rest is sorted by name, so the presets of all
  devices are mixed.
- Only the Device Browser offers Edit, Duplicate, Delete, Save to Disk and Share on the community for a user preset
  (`presetCommands`), and shows a preset's description, author, licence and download size.

## Plan

### 0. The presets a plugin brings along (built 2026-12-29)

- One file in the `.odplug`, named by `presets` in plugin.json: name, group, author and the values by field path. A field a preset
  leaves out goes to its default, `keep` names those no preset touches. The kit checks the file (`PresetFile`), the studio
  parses and applies it (`PluginPresets`).
- It is read when the plugin loads (`PluginPresetFiles`, a step of the `PluginLoader`), which a new device and a project that opens
  wait for. So the menu shows the presets at once.
- The menu shows a submenu per group below the user, stock and community presets (`PluginPresetMenu`). A click sets the values of
  the device in one undo step. Name, automation, pointers and the plugin's other boxes stay.
- They are in no list of `PresetService.presets()`, so the Device Browser and the Spotlight do not show them.
- `ui.presetSteps()` of a plugin's editor shows buttons to the previous and the next one in the device's header, beside the
  menu. No preset controls inside a plugin (founder, 2026-12-29). The studio finds the current preset by its values and
  remembers the one chosen last (`PluginPresetChoice`).
- The arrows go through what the menu shows: the user's presets, those shared on the Community, then the plugin's. After an undo
  they go on from the preset the device has again, and Share on the Community starts with that one's texts (`DeviceStates`).
- Presets of the user for an installed plugin are saved, overwritten and loaded like those of a stock device, under the key
  `plugin:<id>` (`PluginDeviceKey`). They are in the device's menu above the plugin's own and in the Device Browser. One is loaded in
  place, so the plugin's window stays open, unless it brings samples, modulators or other boxes.
- The step buttons go through the user's presets, then the plugin's, in the order of the menu.
- They are shared on the Community like those of a stock device (founder, 2026-12-29). The plugin must be published there, the
  Community refuses the preset otherwise. Presets of others are in the menu, the step buttons and the Device Browser once the plugin
  is installed. A chain with a missing plugin shows Load in the browser, which asks and installs it from the Community.
- Not yet: the author is not shown, the preset in use is not marked in the menu, presets of plugins whose sound lies in samples or in other boxes.
- Documented for authors and agents in open-odplugs, manual chapter 23 "Presets", and in its skill.

Step 1 takes these presets into its list.

### 1. One preset list for a device

A component that shows the presets of one device: search, tags, source (cloud, community, this device), the folder of the
preset (`PresetMeta.folder` exists), and for the selected one its description, author, licence and download size.
A click applies the preset at once so it is heard, the arrow keys step through the list as shown.
The commands of a user preset move here from the Device Browser.
The list only builds the rows that are in view, so 500 presets open as fast as five.

### 2. The device header opens it

The folder icon opens this list in place of the menu. Arrows to step through the list with its current search and tags
are a question of that step. The audition works as in the Device Browser: Cancel brings back the sound from before, Ok keeps the new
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

The factory patches of the ported odPlugs come back as presets. OB-Xf has 492 in 18 groups (one names no license and is left out),
62 KB in the plugin. Helm (274), Odin 2 (260) and Six Sines (216) have theirs too. For any other:

- The terms of the patches are checked and their authors credited.
- Each needs a converter from the original's format. What a port leaves out is lost, so patches
  that rely on it are named. None of OB-Xf's uses its modulation matrix.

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
