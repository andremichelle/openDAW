# Device Browser

The Device Browser is one dialog for everything that goes into a track: stock devices, presets, community scripts,
WebCLAP plugins and soundfonts. It lists only what fits the place you opened it for, and every pick is created right away, so you hear
it before you decide.

## Opening it

* **+ in the device panel** sits at every place an effect can go: in front of the first MIDI effect, after each MIDI
  effect, after the instrument and after each audio effect. The browser then lists effects for exactly that place.
* **Replace…** in the context menu of a device header swaps that device. The current device is preselected.
* **Add Instrument…** in the timeline creates a new track. You find it in the **+** menu next to the snap setting, below
  the last track and in the empty device panel. The new track appears right below the track you are editing.

**Add Audio Track** next to it creates a Tape track straight away, without the browser.

## Trying and keeping

* **A click** on an entry creates it, or replaces the device you opened the browser for. The next click undoes the
  previous pick first, so only one candidate is ever there.
* **↑** and **↓** pick the previous or next entry the same way
* **Enter** or **Ok** keeps the current pick and closes the browser. It becomes one undo step.
* **Escape** or **Cancel** removes the pick and restores everything as it was before opening
* **Space** starts and stops playback, so you can listen while picking. In the search field it types a space once you
  started typing.

If a picked instrument preset carries a timeline and the track already has one, openDAW asks once when you keep it
whether the timeline should be replaced.

## Playing notes

When the picked device can receive notes, a piano sits under the list. Click its keys, or play your MIDI keyboard. While
the browser is open, the keyboard plays only the picked device. Armed tracks stay armed but do not play along, and a
running recording keeps the keyboard. If the track is set to one MIDI device or channel, only that one plays. The
{icon:Midi} button in the footer asks for MIDI access when it is not granted yet, see
[Connect MIDI Device](/manuals/connect-midi-device).

This works for effects on instrument tracks too: the notes play the instrument and run through the MIDI effects, so you
hear what the effect does.

## Filters and search

The toggles above the list choose what is shown:

* **Community folder** shows what members share on the [openDAW Community](https://opendaw.community): presets, scripts
  and plugins
* **Cloud folder** shows what comes from openDAW: stock presets, cloud WebCLAP plugins and the soundfont library
* **User folder** shows what is stored on this device: your presets, imported WebCLAP plugins and imported soundfonts
* **Folder**, **Code**, **WebCLAP** and **SF** show or hide presets, community scripts, WebCLAP plugins and
  soundfonts. Stock devices and installed odPlugs are always listed.

A soundfont is listed with the instruments and creates a Soundfont player with the soundfont loaded.

The tags beside the list narrow it down, each with the number of its entries.

Presets and plugins that are not on this device yet are downloaded when you select them. **Auto load up to … MB** in the footer sets the
limit for this. A larger one shows a **Load** button instead.

The search matches names, descriptions and tags. A click on a tag in the info card puts it into the search.

## The info card

The card on the right describes the selected entry: what it is, the device it runs on, author, license and tags. For
your own presets it also offers **Edit…** (name, description and tags), **Duplicate**, **Delete** and **Save to
Disk…**. While the studio is connected to the [openDAW Community](/manuals/community), **Share on the community…** is
there too.

## Racks and Chains

* **Racks** are complete audio units. Picked for a new track, the rack creates it with its instrument, effects and
  mixer settings. Picked through **Replace…** on an instrument, the rack takes over the instrument and all effects of
  the track, the notes and regions stay. Racks are not offered inside a composite layer.
* **Chains** are listed at the **+** buttons of their kind, audio or MIDI. The chain goes in at that
  place as one [FX Bundler](/manuals/devices/audio/fx-bundler). Through **Replace…** on an effect, the chain takes the place of that one effect.

Both are presets, so the **Folder** toggle shows or hides them and the search finds them by `rack` and `chain`.
