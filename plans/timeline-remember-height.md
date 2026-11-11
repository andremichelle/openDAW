# Remember the last track height for new tracks

Use the last completed track resize as the starting height for new tracks. The initial default stays 48 px. The height is remembered across sessions without a Preferences control and does not change existing tracks.

Heights are per user, so a new track gets the remembered height as the local user's `ViewStateBox` entry through `ViewStates.height`. A remembered 0 (the theme default, also what a double-click reset remembers) creates no entry. Only explicit track creation applies it: new instruments, lanes, buses, groups, recorded takes, automation lanes and MIDI import. Room-take overflow tracks and pad-to-unit conversion keep the theme default.

## AI-assisted work

Extracted this change from [the combined timeline PR](https://github.com/polinom/openDAW/pull/2) and adapted it to upstream `next-release`. Reviewed the resulting diff separately from the other feature branches.

## Manual check

Resize a track, add an instrument and an audio track, then reload. Check that newly added tracks use the remembered height and existing tracks keep their own sizes.
