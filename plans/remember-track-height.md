# Remember the last track height

Requested by Igor, implemented with Claude Code.

Reimplemented from andremichelle/openDAW#545 on the current code. The last finished track resize is remembered (`timeline.default-track-height`, no Preferences control) and new tracks, lanes, buses, groups, recorded takes, automation lanes and MIDI imports start at that height as the local user's view state. A double-click reset remembers 0, the theme default, which writes no view state. Duplicated, pasted and preset instruments start at it too, not at their source height. Existing tracks keep their heights. Check: resize a track, duplicate it, add an instrument and an automation lane, reload, the new ones use the remembered height.
