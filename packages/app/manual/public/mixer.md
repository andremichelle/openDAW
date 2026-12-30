# Mixer

The mixer provides a comprehensive view of all audio-units in your project, allowing you to adjust levels, panning, routing, and monitor output signals.

---

![screenshot](mixer.webp)

---

## 0. Overview

The mixer displays channel strips for all audio-units including instruments, audio buses, and the main output. Each strip provides controls for volume, pan, routing, and monitoring.

Access the mixer by:
- Pressing **Shift+2** to switch to the full mixer screen
- Using the **Tab** key to cycle through screens

---

## 1. Channel Strip

Each channel strip contains the following controls from top to bottom:

### 1.1 Icon

Shows the icon of the instrument or bus. Its colour tells instruments, buses, effect buses and the main output apart. Drag it to move the strip. The strip of a [group bus](/manuals/group-bus) has a triangle to fold its members away.

### 1.2 Input Label

Shows the name of the audio-unit. Click it to show its devices.

### 1.3 MIDI FX and Audio FX

List the effects of the channel. Switch an effect off and on, drag it to another position or another strip, or add one. The headers on the left fold the rows away.

### 1.4 Sends

Route audio to effect buses or auxiliary channels.
- Click {icon:Add} to add a new send
- Each send has its own level and pan
- A send taps the signal after the fader. Choose **Routing > Pre Fader** in its menu to tap it before the fader
- The output strip has no sends. It shows **Mastering** there instead, see [Mastering](/manuals/mastering)

### 1.5 Output

Select the destination for this channel's audio:
- **Output**: Routes directly to the main output
- **Bus name**: Routes to an audio bus for group processing
- **New Output Bus...**: Creates a bus and routes the channel to it
- **No Output**: Routes the channel nowhere

### 1.6 Pan

Stereo position control. Center position outputs equally to left and right channels.

### 1.7 Volume

Current peak level display in dB. Values turning **red** indicate clipping (signal exceeding 0dB). Click the value to reset it.

### 1.8 Fader

Adjusts the channel volume in dB. The scale ranges from -96dB to +6dB. When the mixer has little height, a knob takes its place.

### 1.9 Level Meter

Stereo peak meter showing real-time audio levels:
- **Green**: Safe levels
- **Yellow**: Approaching 0dB
- **Red**: Clipping (above 0dB)

### 1.10 Mute / Solo

- {icon:Mute}: Silences this channel
- {icon:Solo}: Solos this channel, muting all non-soloed channels, their sends included. The buses it feeds, through its output or its sends, stay audible, so a soloed track keeps its FX returns. A soloed bus keeps its members, the tracks and buses routed into it, with their FX returns. The master has no solo

---

## 2. Signal Flow

Audio flows through the mixer in this order:

1. **Instrument/Source** generates audio
2. **Fader** adjusts level
3. **Pan** positions in the stereo field
4. **Sends** tap signal to buses (post-fader, or before the fader when set to pre-fader)
5. **Output** routes to destination bus or main output
6. **Main Output** sums all routed audio to speakers/headphones

---

## 3. Buses

Audio buses group multiple channels for collective processing:

- Create a bus with **New Output Bus...** in the output menu, with **New FX Bus...** when adding a send, or by [grouping tracks](/manuals/group-bus)
- Route channels to the bus using their **Output** selector
- Apply effects to the bus to process all routed channels together
- Common uses: drum bus compression, reverb sends, parallel processing

---

## 4. Tips

- Hold ⌥ while adjusting faders for fine control
- Double-click a fader to type a value, right-click it and choose **Reset Value** to reset it
- Watch for red clipping indicators and reduce levels accordingly
- Use buses to organize and process related instruments together
- The main output meter shows your final mix level
