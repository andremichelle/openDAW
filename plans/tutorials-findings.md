# Findings for tutorials

Claude maintains this file alone. It says how a step from `get_history` is done in the studio, so a tutorial can name the exact click or key. Each finding names the file it was read from. When that file changes, check the finding again.

Shortcuts are the defaults, a user can rebind them. Ctrl in the source is Cmd on macOS.

## Rules for the text
1. One step per result, with its musical goal, followed by how to do it.
2. The headline fits every step below it. A step with another goal gets its own part.
   - Listening after a change is a part of its own, "Hear all three together".
   - Point at a menu by the name it shows, like "Folk", not by its neighbours.
   - Never ask for something that is already done, like pressing play while the music plays.
3. No default values as if they had to be set.
4. No remark about what the history does or does not hold.
5. Note names are the ones of the piano roll: key 60 is C3.

## Add the instrument "..."
1. Three ways to open the Device Browser: the `+` menu next to the snap setting, then "Add Instrument…". The button "Add instrument" below the last track. Shift+I. (`ui/timeline/TimelineHeader.tsx`, `ui/browse/CreateTrackButtons.tsx`, `ui/shortcuts/GlobalShortcuts.ts`)
2. The search field has the focus when it opens. A click on an entry creates the instrument right away, so it can be heard. The piano under the list plays it. (`ui/browse/DeviceDialog.tsx`, manual `device-browser.md`)
3. Enter, "Ok" or a double-click on the entry keeps it and closes the browser. Escape or "Cancel" removes it.
4. The new track goes right below the track being edited.
5. A preset like "openDrum 808" is not in sight in the full list, the name has to be typed into the search field. A tag, the search text or one of the switches at the top left can hide an entry. (`ui/browse/DeviceDialog.tsx`)
6. Delete a wrong track: the three dots of the track, then "Delete '...'". Delete a wrong device: the three dots in its header.

## Find something in a list
1. The search fields need only a few letters, the list gets shorter with every one. Teach that, never ask for the whole name.
2. A search in the Device Browser selects the first match right away, Ok keeps it.
3. A WebCLAP above the size of "Auto load up to" is only selected by a click. "Load" or Ok loads it. (`ui/browse/DeviceDialog.tsx`)

## Place a sample from the library
1. Drag it from the sample browser into the empty space below the last track. That makes a track with the sample as a region. (`ui/timeline/tracks/audio-unit/TimelineDragAndDrop.ts`)
2. With the clips column open, a drop at its place makes a clip instead of a region. Close the column first.
3. The region starts at the snap position left of the pointer, so it often misses the start of a bar and has to be dragged there.
4. Samples in closed folders are only found by the search.

## Write a chord
1. Shift+C shows the chord track, it is hidden in a new project. (`ui/shortcuts/GlobalShortcuts.ts`)
2. Double-click an empty bar: a chord on step 1 that fills the bar and is selected.
3. The keys 1 to 7 set the step of the selected chord. A new chord is selected and has the focus, no click is needed. (`ui/shortcuts/ChordTrackShortcuts.ts`)

## Change the length of a region
1. Drag its right end at the very top, in the strip with the name. Further down the same edge changes the part that repeats.

## Add an effect
1. The plus button behind the last device in the Devices panel opens the Device Browser for audio effects. (`ui/devices/panel/DevicePanel.tsx`)
2. The panel shows the devices of the selected track, so another track has to be clicked first when it shows the wrong one.

## Create a note region at bar N
1. Double-click the empty lane of the track inside that bar. (`ui/timeline/tracks/audio-unit/regions/RegionPointerTool.tsx`)
2. The region starts at the bar line and is one bar long in the time signature of that bar. It is shorter when another region is in the way.
3. The region is selected and the note editor opens with it. Later, a double-click on the region opens it again.
4. This needs the arrow tool in the row above the tracks. With the time selection tool a double-click creates nothing.

## Repeat a part
1. The loop button in the header switches the loop on and off. The yellow handles above the timeline mark the part, by default bars 1 to 4. (`ui/header/TransportGroup.tsx`, `ui/timeline/LoopAreaEditor.tsx`)
2. A region repeats its content when the end of the repeated part is dragged to the left: the right edge of the lighter area in the note editor.

## Draw a note
1. Double-click an empty spot in the note editor. The note starts at the snap position left of the pointer. (`ui/timeline/editors/notes/pitch/PitchEditor.tsx`)
2. Or hold Alt (Option on macOS) and drag from an empty spot: right for the length, up or down for the velocity. (`ui/timeline/editors/notes/NoteCreateModifier.ts`)
3. The first note is as long as the snap value. After that a new note takes the length and velocity of the note drawn, resized or selected last, until the page is reloaded. (`ui/timeline/editors/notes/NoteDrawDefaults.ts`)
4. The note plays when it is drawn, unless the preference is off.
5. A double-click on a note deletes it.
6. A new note is one snap value long. A longer note is drawn first and then dragged at its right end, the next notes take its length.

## Find the place in the note editor
1. "Snap" is at the top left of the editor and starts at "Smart", which follows the zoom and is never finer than 1/16. The timeline has its own snap setting. (`ui/timeline/Snapping.ts`, `ui/timeline/editors/ContentEditor.tsx`)
2. The user changes "Snap" only when the value "Smart" computes is coarser than the step needs. It computes 1/16 when a sixteenth is at least 16 pixels wide, so 256 pixels per bar in 4/4. A region opens zoomed to its length plus one bar: a one bar region needs an editor of about 570 pixels, a four bar region about 1340.
   - Written tutorial: no step of its own, only a hint for the case that the notes come out too long.
   - Interactive tutorial: read the computed value and show the snap step only when it is coarser than needed.
3. An empty region opens with C3 in the middle. The mouse wheel scrolls through the keys. (`ui/timeline/editors/notes/NoteEditor.tsx`) Only the C keys carry a name, so say how many keys above the C a note is. (`ui/timeline/editors/notes/pitch/PianoRoll.tsx`)
4. Sixteenth 3 of a beat is the middle of the beat, two sixteenths after it starts.
5. A triplet value like 1/16T never meets the end of a normal note, and with "Off" or a very fine value a note is hard to place. Both need another snap value first.

## Set a value
1. Double-click the number, type and press Enter. Escape or a click elsewhere drops the text. A comma works as the decimal point.
2. Type the number as the control shows it: 85 for 85 %, -9 for -9 dB, 20 for 20 Hz. Decay of the Vaporisateur is in seconds.
3. The oscillators of the Vaporisateur share one row, the small "A" and "B" at its left switch between them.
4. Waveform and Play-Mode are rows of choices, one click picks one.
5. A minimized device opens with a click on its icon. The icon in the header also minimizes it, which happens by accident.

6. The tempo in the header and the yellow volume knob of a track take typed numbers the same way. For a negative number the minus sign is typed too. (`ui/header/TempoControl.tsx`, `ui/timeline/tracks/audio-unit/AudioUnitChannelControls.tsx`)
7. Numbers in a card stand on a coloured background, because a minus sign was overlooked. Numbers inside a quoted name stay plain.

## Set the key
1. Right-click the key in the header, "Root" and "Scale" are in its menu. (`ui/header/KeyControl.tsx`)

## Chords of other lengths
1. A new chord fills its bar or the gap up to the next chord. Drag its right end for another length.
2. A chord of half a beat is too small to hit at the usual zoom, the tutorial zooms to two bars.

## Choose the sound of a plugin
1. The device has "Open UI", the sound is chosen in the plugin's own window. The card has to stand beside that window.
2. Helm: click the name at the top ("Init" for a new one). "PAD" is in the middle column and needs scrolling.
3. Helm saves the name of the sound in its state, so the studio can check it. A plugin that does not save a name cannot be checked.
4. An odPlug (Helm is one now) has its sounds in the preset menu: the folder in the device header and in the title bar of its window. The studio writes that hint itself and finds the group, `sound` is the name of the preset and `hint` only serves a WebCLAP. Do not write "Open UI" or "close the window" in the text of a step. (`tutorial/TutorialStages.ts`)

## Scripts and presets in the Device Browser
1. A script from the community is found by its name like a device, its controls are named as in the script.
2. A preset of an effect is found by the name of the preset.
3. An entry only counts as visible when all of it is inside the list, in a low window it can be cut off at the bottom.

## Rename an instrument
1. Double-click the name in the device header, type and press Enter. The track takes the same name. (`ui/devices/DeviceEditor.tsx`)

## Correct a note
1. Drag it to move it, drag its end to change the length. Shift while dragging turns snapping off.
2. With the note selected: arrow up and down move it by a semitone, with Shift by an octave. Arrow left and right move it by the snap value. (`ui/shortcuts/NoteEditorShortcuts.ts`)

## Play
1. Space starts and pauses playback, the period key stops it. (`ui/shortcuts/GlobalShortcuts.ts`)
2. Playback is not in the history, the tutorial adds it where there is something new to hear.
