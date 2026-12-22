# MIDI Mapping

Move openDAW's knobs, faders and switches with the controls of a MIDI device. Each mapping connects one knob or fader on
your device to one parameter. The mappings are saved with the project.

To play notes with a MIDI keyboard, see [Connect MIDI Device](/manuals/connect-midi-device).

---

## 1. Turn MIDI on

Click the {icon:Midi} **MIDI** button in the app header and accept the browser's question. The button turns orange once
MIDI is on.

![screenshot](header-midi.webp)

_MIDI is not available in Safari. Firefox needs a few extra steps, see [Firefox MIDI](/manuals/firefox-midi). If you
blocked MIDI before, see [Permissions](/manuals/permissions)._

---

## 2. Map a parameter

There are two ways.

**On the Mapping screen**, best for several parameters in a row:

1. Click the {icon:Midi} button again. The Mapping screen opens and every parameter that can be mapped gets a ring.
2. Click a parameter. Its ring turns white.
3. Move a knob or fader on your device. The mapping appears in the list.

The colour of the ring tells you the state:

- **Purple**: can be mapped
- **Orange**: is mapped
- **White**: is waiting for your knob or fader

While the screen is open, a click on a parameter selects it for mapping and does not change its value. Click the
{icon:Midi} button again to close the screen.

**With a right-click**, for a single parameter anywhere in the studio:

1. Right-click the parameter and choose **Learn Midi Control...**
2. Move a knob or fader on your device.

A parameter has one mapping at a time. Mapping it again replaces the knob and keeps its range and the other settings. One
knob can move several parameters, map each of them to it.

---

## 3. Remove a mapping

- Right-click the parameter and choose **Forget Midi**
- Or click {icon:Delete} at the end of its row on the Mapping screen
- To remove several, check their rows and click **Delete selected**

---

## 4. The list

The Mapping screen shows every mapping of the project.

- **MIDI Device**: which device and channel the mapping listens to
- **CC**: the number your knob or fader sends
- **Track**, **Device**, **Parameter**: what it moves. Click the track or the device to show it in the device panel

Click a column title to sort, click it again to reverse the order. The search field finds devices, CC numbers, tracks and
parameters.

A new mapping listens to all devices, on the channel your knob used. If two of your devices send the same CC number, click
the entry under **MIDI Device** and choose one device, and a channel or **All channels**.

---

## 5. Range

**Min** and **Max** set the values at both ends of the knob, in the unit of the parameter. Use them to keep a filter
within a useful range, for example.

Set **Min** higher than **Max** to reverse the direction.

---

## 6. Takeover

A knob on your device does not know the value on the screen. **Takeover** decides what happens when the two differ:

- **Jump**: the parameter jumps to the position of the knob at once
- **Pickup**: nothing happens until the knob reaches the current value, from there on it moves the parameter
- **Scaling**: the parameter moves in the same direction as the knob, without a jump, and both reach the end together

---

## 7. Encoding

**Encoding** has to match what your device sends.

- **Absolute**: for knobs and faders with a start and an end. This is the default
- **Relative**: for endless encoders, which only send how far they were turned

There are three kinds of relative: **2's compl.**, **offset 64** and **sign bit**. The manual of your device may name the
one it uses. If not, try them. With the right one the parameter follows slow turns in both directions, with a wrong one it
leaps or moves the wrong way.

Relative encoders continue from the current value, so they need no takeover.

---

## 8. Export and import

**Export** saves all mappings of the project as a JSON file. **Import** adds them to the open project and replaces
the mapping of a parameter that already has one.

In another project a mapping finds its parameter by the names of the track, the device and the parameter. Mappings without
exactly one match are skipped, and a message tells you how many.

---

## Troubleshooting

- **Nothing happens when I move a knob**: check that the {icon:Midi} button is orange. Then check on the Mapping screen
  that the device and channel fit. A device that is not connected shows as **Unavailable device**.
- **The parameter does not move at first**: its takeover is **Pickup**. Turn the knob past the current value.
- **The value leaps back and forth**: the knob is an endless encoder. Choose one of the relative encodings.
- **Learning does not react**: only knobs, faders and buttons that send CC messages can be mapped. Keys and pads that send
  notes cannot.
