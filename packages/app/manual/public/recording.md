# Recording

Your choice of monitoring device is critical for recording. Latency — the delay between playing a note and hearing it —
varies significantly between output devices. Wired headphones and studio monitors typically offer the lowest latency,
while USB audio interfaces provide professional-grade timing. Check **Output** in the footer to see your
current delay in milliseconds. Lower values mean tighter response.

> **Warning:** Bluetooth headphones and speakers introduce substantial latency (often 100ms or more) due to wireless
> encoding. They are not recommended for recording as the delay makes it difficult to play in time.

## Arming Tracks

To record audio or MIDI, you must first arm the target instrument. Each audio-unit shows a tiny {icon:Record} button in
the track header controls. Click it to arm the track for recording. To arm multiple tracks simultaneously, hold
**Shift** while clicking additional arm buttons.

To play every instrument as soon as you select its track, turn on **Preferences > Editing > Arm the selected note track**.
The note track armed before is disarmed. Audio tracks are not armed this way and keep their state.
Nothing changes while you record.

A horizontal peak meter below the track header controls shows the input level when an audio source is connected.

## Capture Device Selection

Use the {icon:Menu} icon in the track header and select **Capture Audio** or **Capture MIDI** to configure your input
source.

### Audio Input

Select from available audio input devices. If no devices appear, click **"Click to access external devices..."** to
grant browser permission. When you select a device, the track is automatically armed.

Additional audio options in the track menu:

- **Monitoring** — Opens a dialog to hear the input signal before and during recording, with its own volume, pan, mute and output device
    - **Off** — No monitoring, input is only recorded
    - **Direct** — Routes the raw input signal straight to your output with the lowest possible latency
    - **With Effects** — Routes the input through the track's full effect chain, so you hear yourself with all effects applied
      while playing
- **Channel Mapping** — Choose which inputs of the device to record: a stereo pair, two inputs mixed to mono, or a single input

### MIDI Input

MIDI capture offers several options:

- **All devices** — Receive MIDI from all connected controllers
- **Specific device** — Select a single MIDI controller
- **Channel filter** — Choose **All channels** or a specific channel (1-16)
- **Software Keyboard** — Use the on-screen keyboard when no hardware is available

## Recording

After arming your tracks, press the {icon:Record} button in the transport controls or use the keyboard shortcut.
Recording begins after a count-in (configurable in preferences). To skip the count-in, hold **Shift** while clicking
the record button.

To restart recording (delete current recordings and start over), use the restart recording shortcut.

## Recording Takes

When loop mode is enabled and **Allow takes** is active in preferences, each loop iteration creates a new take on a
separate track within the same audio-unit. This allows you to record multiple performances and compare them.

### Take Preferences

Configure take behaviour in **Preferences > Recording**:

- **Allow takes** — Enable or disable take recording during loops
- **Older take action** — What happens to previous takes when a new one starts:
    - **Mute region** — Mutes the recorded region but keeps the track enabled
    - **Disable track** — Disables the entire track
- **Older take scope** — Which takes are affected:
    - **Previous only** — Only the immediately previous take
    - **All takes** — All older takes on the audio-unit
    - **None** — Older takes stay as they are

## Recording a Sample

The quick recorder records a sample without a track. Open it with the red microphone next to the sample search, the
microphone on an empty [Playfield](/manuals/devices/instruments/playfield) pad or an empty
[Nano](/manuals/devices/instruments/nano), or **Record Sample...** in the menu of a sample. Pick the input, record, drag the two
edges to cut off silence, and choose **Use**. **Normalize** sets the peak to -1 dB, **Auto Fade** fades the sample in and out. The recording is kept in your local samples in the folder Recordings.

## Step Recording

The note editor offers a step recording mode for entering MIDI notes one at a time without real-time performance. Toggle
step recording from the note editor menu or use the keyboard shortcut. The playhead advances automatically after each
note input.

## Latency Compensation

openDAW automatically compensates for system latency when recording. The recorded audio and MIDI data is aligned to the
correct timeline position regardless of your output device latency. However, lower latency still provides a better
real-time playing experience.

The browser does not report the delay of your input and often misreports Bluetooth outputs. To have audio takes land
exactly in time, measure your setup once with [Latency Calibration](/manuals/latency-calibration).
