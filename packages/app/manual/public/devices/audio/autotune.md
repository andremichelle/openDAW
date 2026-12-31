# Autotune

Real-time pitch correction: detects the note you sing, snaps it to a key and scale, and re-pitches the audio, from transparent tuning to the hard robotic effect.

---

![screenshot](autotune.webp)

---

## 0. Overview

_Autotune_ listens to a monophonic signal, a single voice or instrument, works out its pitch, decides which note of the chosen key and scale it should be, and shifts the audio onto that note in real time. Duration and formants are preserved, so the corrected voice still sounds like the same voice.

The correction ranges from invisible, gently pulling sustained notes toward the grid while leaving vibrato and phrasing alone, to the full hard-tune character where every note locks instantly and vibrato flattens onto the grid.

It is designed for **one voice at a time**: chords or several simultaneous sources cannot be tracked. Place it early in the chain, before reverbs and delays, so it hears the driest possible signal.

## 1. Key & Scale

**Key** picks the root pitch class (C through B), **Scale** the set of allowed notes: Chromatic, Major, Minor, Major and Minor Pentatonic, Blues, Dorian or Mixolydian.

Detected pitches snap to the nearest allowed note. Chromatic corrects to the nearest semitone regardless of key, the other scales keep the correction inside the song's harmony, which also makes the tracking steadier, since fewer target notes means fewer accidental flips between neighbours.

**Follow** uses the key of the project's [key track](/manuals/key-and-chords) at the play position instead of Key and
Scale, so the correction moves along with the key changes of the song. Without key changes it uses the project key
set in the header.

## 2. Amount

How far the pitch is pulled toward the target note. At full amount the note lands on the grid; lower values correct only part of the distance, useful when a voice is nearly in tune and just needs tightening. The taper is fine at the top of the range, where transparent correction lives.

## 3. Retune

The character control, sweeping natural to hard-tune. It sets how fast the pitch glides to a new note (from a relaxed 500 ms down to 2 ms) and, at higher settings, how strongly natural vibrato is flattened onto the target note. Low settings keep the performance human; the top of the range is the instantly locking, vibrato-free robotic effect.

## 4. Smooth

Damps the correction into rounded, S-curved note transitions and settles detection jitter. It shapes how the correction moves between notes without touching the sung vibrato itself.

## 5. Shift

A manual transpose of −12 to +12 semitones, applied after the scale snap. Formants are preserved, so moderate shifts stay natural; extreme settings are an effect of their own.

## 6. Formant

Shifts the vocal-tract resonance (−12 to +12 semitones) independently of pitch. Positive settings brighten and thin the voice toward a chipmunk or hyperpop character; negative settings deepen and darken it without changing the sung note.

## 7. Humanize

Preserves natural sung vibrato even when **Retune** is set fast. At 0 %, high Retune flattens vibrato onto the grid; raising Humanize keeps expressive vibrato while note changes still lock quickly.

## 8. Vibrato & Vib Rate

Adds synthetic pitch vibrato (up to ±1 semitone at 1 to 12 Hz) to voiced notes, fading in smoothly after a note engages. Useful for adding motion to flat or hard-tuned vocals without affecting unvoiced breaths or consonants.

## 9. Harmony & Interval

Mixes in a second pitched voice (−12 to +12 semitones relative to the corrected lead) synthesized from the same pitch-synchronous analysis. Useful for instant octave doubling, fifths, or wide vocal layers at zero added latency.

## 10. The Tuner

The strip shows what the device hears and does: the detected note, the target note it snaps to, and a needle for the distance in cents. If the needle jumps wildly or the detected note flickers, the input is too quiet, too reverberant or not monophonic.

## 11. Tips

- Feed it a **dry, clean signal**: correction before reverb, delay or heavy distortion.
- For transparent tuning: full Amount, low Retune, moderate Smooth, and a scale matching the song.
- For the classic hard-tune vocal: Retune at maximum, scale to the song's key, and sing deliberate note changes.
- It tracks pitches from 80 to 1100 Hz.
- It adds a short latency, which openDAW [compensates](/manuals/delay-compensation) in the mix.
- Breaths and consonants pass through uncorrected by design, only pitched material is shifted.
