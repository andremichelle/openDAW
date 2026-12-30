# Presets

Presets let you store and reuse devices in openDAW. A preset can be a single instrument, a single
effect, a chain of effects in an [FX Bundler](/manuals/devices/audio/fx-bundler), or a complete audio unit including its instrument, effects,
mixer settings and, optionally, its automation timeline (a *Rack*).

This manual covers how presets are saved, recalled and managed.

## Where to find them

All presets are listed in the [Device Browser](/manuals/device-browser), next to the devices,
community scripts and WebCLAP plugins: instrument presets and Racks when you add or replace an
instrument, effect presets and Chains at the **+** buttons of the effect chains. A click tries the
preset right away, **Enter** keeps it. The **Folder** toggle in its filter bar shows or hides
presets, the **cloud folder** and **user folder** toggles choose between stock presets and your own, the community folder toggle
shows or hides what members share.

### Preset dropdown on the device header

Every device header carries a folder icon next to its name. Clicking it opens a dropdown listing
every preset for that device: yours at the top, then the stock presets and those shared on the
[openDAW Community](/manuals/community).

A plugin can bring presets of its own along. They follow below another separator, in a submenu for each group. They set the
values of the device you have, so its name, its automation and its connections stay. These presets are listed only here, not
in the Device Browser.

![Preset dropdown on a device header](./presets-device.webp)

Pick an entry to load it in place on the currently selected device.

## Saving a preset

Right-click a device header and open the **Preset** submenu. Entries vary by context:

- **Save '…' as Preset**, stores the instrument or the effect on its own.
- **Save Entire Audio-Unit Chain**, stores the whole audio unit as a Rack.
- **Overwrite Preset**, replaces a preset you saved earlier.
- **Share '…' on the Community…** and **Share Entire Audio-Unit Chain on the Community…**, shown while the studio is connected
  to the [openDAW Community](/manuals/community).

![Save preset dialog](./presets-save-dialog.webp)

The *Save Preset* dialog suggests the device's current label as the name. Add a description and
tags, separated by commas, so the preset is easy to find in the Device Browser search.

### Save a single instrument

The dialog offers **Include timeline** to also store the audio unit's automation tracks, regions,
and clips together with the preset.

### Save a single effect

The dialog appears without a timeline toggle, since effect presets never carry timeline data.

### Save an effect chain

Select the effects and choose **Wrap into FX Bundler** in the menu of one of them. Then save the bundler like a single effect. It
keeps its chain, its levels and its macros. Chain presets saved earlier still load, each as a bundler that holds its chain.

### Save a Rack (audio unit)

A Rack preset captures the entire audio unit: instrument, effects, mixer, send/return setup, and
optionally the timeline.

![Audio unit with instrument and effect chain](./preset-rack.webp)

The Rack save dialog includes the **Include timeline** toggle.

### The "Include timeline" option

When enabled, the audio unit's tracks, regions, clips, and automation are encoded into the preset.
On load, openDAW recreates these timeline elements alongside the device. This lets you store
complete song-fragments (e.g. a finished drum bus, or a full lead with its melody) for re-use in
other projects.

When you keep an instrument preset with a timeline on a track that already has one, openDAW asks
whether the track's timeline should be replaced.

## Overwriting a preset

**Overwrite Preset** in the same **Preset** submenu lists your own presets that the device can replace:
presets of the same device, your Racks when you are on an audio unit, and your Chains of the matching
effect kind. Pick one to store the current state under it. Name, description and tags stay. A
confirmation is shown first, for instruments and Racks with the **Include timeline** toggle. The entry
is greyed out when nothing fits.

## Managing your presets

Select one of your presets in the Device Browser. The info card on the right offers:

- **Edit…**, change the preset's name, description and tags.
- **Duplicate**, stores a copy.
- **Delete**, removes the preset from local storage. A confirmation prompt is shown first.
- **Save to Disk…**, writes the preset to a file you can share or import again.
- **Share on the community…**, sends the preset to the openDAW Community, where you publish it for everyone. It appears
  once the Studio is connected, see [openDAW Community](/manuals/community).

Stock presets are read-only and show no actions.

## Stock, community and user sources

- **Stock** presets come with openDAW. They cannot be edited or deleted. They are marked with
  the cloud-folder icon, loaded once per session, and cached.
- **Community** presets are shared by members of the openDAW Community, see [openDAW Community](/manuals/community).
- **User** presets live in your private OPFS storage and are included in **Cloud Backup** runs the
  same way projects and samples are.
- The first time you open the Device Browser in a session a small spinner is shown while the stock
  catalogue is fetched. Once cached, it opens instantly.