# Atem presets — authoring reference

Atem ships without built-in presets, like Korpus. This file keeps the five starting instruments with their exact
values, so stock presets can be made in the studio and saved with openDAW's preset system, and the community
presets published to opendaw-commons (`dev/presets/atem/`). The same values are
the `presets()` in `crates/stock-devices/device-atem/tests/common/mod.rs`, whose tests keep every preset in tune
within 10 cents and inside a sane level over its playing range.

## Knobs

| Knob | Box field | Values | Default |
|---|---|---|---|
| Mouthpiece | 10 `mouthpiece` | 0 Jet · 1 Reed · 2 Lips · 3 Double Reed · 4 Free Reed · 5 Vessel · 6 End-Blown · 7 Didgeridoo | 1 |
| Breath | 11 `breath` | 0–1 | 0.7 |
| Noise | 12 `noise` | 0–1 | 0.82 |
| Stiffness (Jet Length, Stiffness, Tension) | 13 `stiffness` | 0–1 | 0.52 |
| Overblow | 14 `overblow` | 0–1, the reed vent opens at 0.5 | 0.3 |
| Velocity | 15 `velocity` | 0–1 | 0.81 |
| Attack | 16 `attack` | 0.002–2 s | 0.015 |
| Release | 17 `release` | 0.005–3 s | 0.028 |
| Bore | 18 `bore` | 0 Cylindrical · 1 Conical · 2 Stopped · 3 Hybrid · 4 Flared; jets are Open or Stopped, the vessel has none | 0 |
| Taper | 19 `position` | 0–1, conical Reed and Lips only | 0.27 |
| Partial | 20 `harmonic` | 1–8, Lips only | 2 |
| Holes | 21 `holes` | 0–1 | 0.67 |
| Bell | 22 `bell` | 0–1 | 0.3 |
| Loss | 23 `loss` | 0–1 | 0.44 |
| Vibrato | 24 `vibrato` | 0–1 | 1.0 |
| Rate | 25 `rate` | 1–12 Hz | 3.8 |
| Delay | 26 `delay` | 0–2 s | 0.24 |
| Detune | 27 `detune` | 0–1, up to ±18 cents per note plus ±6 cents drift | 0.28 |
| Voicing | 28 `voicing` | 0 Mono · 1 Poly | 1 |
| Glide | 29 `glide` | 0–1 | 0.28 |
| Width | 30 `width` | 0–1 | 0.61 |
| Volume | 31 `volume` | decibels | −6 |
| Growl | 32 `growl` | 0–1 | 0 |
| Flutter | 33 `flutter` | 0–1 | 0 |
| Tonguing | 34 `articulation` | 0 Soft · 1 Normal · 2 Hard · 3 Double · 4 Triple | 1 |
| Scoop | 35 `scoop` | 0–1, up to −200 cents at the start | 0 |
| Fall | 36 `fall` | 0–1, up to −1200 cents after release | 0 |
| Curve | 37 `curve` | 0–1 velocity curve | 0.5 |
| Clicks | 38 `clicks` | 0–1 | 0 |
| Mute | 39 `mute` | 0 Open · 1 Straight · 2 Cup · 3 Harmon · 4 Wah, lips only | 0 |
| Wah | 40 `wah` | 0–1, Harmon and Wah mutes | 0.5 |
| Bugle | 41 `bugle` | 0 Off · 1 On, lips only | 0 |
| Formant | 42 `formant` | 0–1, Didgeridoo only | 0.5 |
| Drone | 43 `drone` | 0–1 | 0 |
| Drone Note | 44 `droneNote` | MIDI 24–72 | 38 |
| Drone Pipes | 45 `droneInterval` | 0 Unison · 1 Fifth · 2 Octave below | 1 |
| Tuning | 46 `tuning` | 0 Equal · 1 Just · 2 Pythagorean · 3 Shruti · 4 Maqam Rast · 5 Maqam Bayati · 6 Turkish (AEU) | 0 |
| Root | 47 `root` | 0 C … 11 B | 0 |
| Shading | 48 `shade` | 0–1, down to −50 cents | 0 |
| Diameter | 49 `diameter` | 0–1, narrow and bright to wide and dark | 0.5 |
| Vibrato Type | 50 `vibratoType` | 0 jaw (pitch) · 0.5 natural mix · 1 diaphragm (breath) | 0.5 |

## Presets

Knobs not listed keep their default. The default itself is a breathy, wide poly reed with full vibrato. Range is the MIDI note range the tests cover (60 is C3 in openDAW).

| Preset | Range | Values |
|---|---|---|
| Flute | 60–96 | mouthpiece 0, breath 0.65, noise 0.35, stiffness 0.5, overblow 0.2, holes 0.7, bell 0.2, loss 0.25 |
| Clarinet | 50–86 | mouthpiece 1, bore 0, breath 0.6, noise 0.12, stiffness 0.45, holes 0.35, bell 0.3, loss 0.3 |
| Saxophone | 49–81 | mouthpiece 1, bore 1, breath 0.7, noise 0.2, stiffness 0.35, position 0.3, holes 0.6, bell 0.55, loss 0.25 |
| Trumpet | 52–82 | mouthpiece 2, bore 0, harmonic 3, breath 0.7, noise 0.08, holes 0.8, bell 0.75, loss 0.2 |
| Horn | 34–77 | mouthpiece 2, bore 1, harmonic 4, position 0.2, breath 0.6, noise 0.06, holes 0.35, bell 0.3, loss 0.3 |

The tests play the presets with vibrato and detune at 0 to measure pitch. When saving them as presets set vibrato
around 0.2–0.3, rate 4.5–5 Hz, delay 0.35 and Mono, or they inherit the default's full vibrato and Poly voicing.

## Community presets

Fifteen presets, published to opendaw-commons under `dev/presets/atem/<slug>/` (CC0). `tests/common/catalog.rs` holds the same values;
`tests/catalog.rs` plays each one at the bottom, middle and top of its range, with vibrato, detune, scoop and drone off,
and keeps it within 10 cents of its tuning system (a bugle of its nearest natural harmonic) and inside a sane level. Knobs not listed keep their default.

| Preset | Folder | Range | Values |
|---|---|---|---|
| Bansuri | Flutes | 60–91 | mouthpiece 0, breath 0.62, noise 0.45, stiffness 0.45, overblow 0.15, velocity 0.6, attack 0.06, release 0.12, holes 0.6, bell 0.15, loss 0.3, vibrato 0.35, rate 5, delay 0.45, detune 0.12, voicing 0, glide 0.3, articulation 0, scoop 0.18, tuning 3, root 2, width 0.45 |
| Shakuhachi | Flutes | 62–86 | mouthpiece 6, breath 0.65, noise 0.72, stiffness 0.5, overblow 0.1, velocity 0.7, attack 0.05, release 0.15, holes 0.45, bell 0.1, loss 0.35, vibrato 0.4, rate 4.5, delay 0.55, detune 0.15, voicing 0, glide 0.2, articulation 0, scoop 0.2, width 0.4 |
| Turkish Ney | Flutes | 55–86 | mouthpiece 6, breath 0.65, noise 0.78, stiffness 0.55, overblow 0.1, velocity 0.65, attack 0.08, release 0.18, holes 0.4, bell 0.1, loss 0.38, vibrato 0.45, rate 5.5, delay 0.45, detune 0.18, voicing 0, glide 0.32, articulation 0, scoop 0.12, tuning 6, root 7, width 0.5 |
| Pan Flute | Flutes | 60–91 | mouthpiece 0, bore 2, breath 0.6, noise 0.55, stiffness 0.45, overblow 0.1, velocity 0.75, attack 0.02, release 0.1, holes 0.5, bell 0.1, loss 0.3, vibrato 0.3, rate 5, delay 0.35, detune 0.12, voicing 0, glide 0.1, articulation 2, width 0.5 |
| Ocarina | Flutes | 69–91 | mouthpiece 5, breath 0.6, noise 0.35, stiffness 0.5, velocity 0.7, attack 0.03, release 0.08, vibrato 0.25, rate 5, delay 0.4, detune 0.1, voicing 0, glide 0.12, width 0.4 |
| Duduk | Reeds | 53–77 | mouthpiece 3, bore 0, breath 0.6, noise 0.3, stiffness 0.3, velocity 0.6, attack 0.09, release 0.2, holes 0.4, bell 0.15, loss 0.35, vibrato 0.5, rate 5, delay 0.3, detune 0.15, voicing 0, glide 0.35, articulation 0, scoop 0.2, drone 0.35, droneNote 45, droneInterval 0, width 0.5 |
| Oboe | Reeds | 58–89 | mouthpiece 3, bore 1, breath 0.65, noise 0.12, stiffness 0.55, velocity 0.7, attack 0.03, release 0.08, position 0.25, holes 0.55, bell 0.3, loss 0.3, vibrato 0.3, rate 5.2, delay 0.3, detune 0.08, voicing 0, glide 0.15, width 0.35 |
| Bagpipe | Reeds | 67–81 | mouthpiece 3, bore 1, breath 0.8, noise 0.1, stiffness 0.7, velocity 0, attack 0.01, release 0.03, position 0.3, holes 0.7, bell 0.3, loss 0.2, vibrato 0, detune 0.05, voicing 0, glide 0, articulation 2, drone 0.6, droneNote 57, droneInterval 2, tuning 1, root 9, width 0.6 |
| Harmonica | Reeds | 60–89 | mouthpiece 4, breath 0.7, noise 0.25, stiffness 0.5, velocity 0.7, attack 0.02, release 0.06, holes 0.7, bell 0.4, loss 0.3, vibrato 0.4, rate 6, delay 0.25, detune 0.15, voicing 1, scoop 0.25, width 0.5 |
| Alto Sax | Reeds | 49–81 | mouthpiece 1, bore 1, breath 0.7, noise 0.2, stiffness 0.35, overblow 0, velocity 0.75, attack 0.02, release 0.06, position 0.3, holes 0.6, bell 0.55, loss 0.25, vibrato 0.3, rate 5, delay 0.35, detune 0.12, voicing 0, glide 0.2, scoop 0.2, clicks 0.3, width 0.4 |
| Growl Tenor | Reeds | 44–76 | mouthpiece 1, bore 1, breath 0.78, noise 0.25, stiffness 0.3, overblow 0, velocity 0.8, attack 0.015, release 0.1, position 0.32, holes 0.65, bell 0.6, loss 0.22, vibrato 0.25, rate 4.8, delay 0.4, detune 0.15, voicing 0, glide 0.18, growl 0.45, scoop 0.3, fall 0.25, clicks 0.25, curve 0.6, width 0.4 |
| Harmon Trumpet | Brass | 52–82 | mouthpiece 2, bore 0, harmonic 3, breath 0.7, noise 0.08, stiffness 0.5, overblow 0, velocity 0.7, attack 0.02, release 0.06, holes 0.8, bell 0.75, loss 0.2, vibrato 0.2, rate 5, delay 0.4, detune 0.08, voicing 0, glide 0.12, mute 3, wah 0.4, width 0.35, volume -2 |
| Bugle | Brass | 48–84 | mouthpiece 2, bore 1, breath 0.72, noise 0.08, stiffness 0.5, overblow 0, velocity 0.75, attack 0.02, release 0.08, position 0.2, holes 0.75, bell 0.7, loss 0.22, vibrato 0.1, rate 5, delay 0.5, detune 0.06, voicing 0, glide 0.05, articulation 2, bugle 1, root 0, width 0.35 |
| Didgeridoo | Brass | 31–43 | mouthpiece 7, bore 1, breath 0.72, noise 0.3, stiffness 0.5, overblow 0, velocity 0.5, attack 0.1, release 0.3, position 0.3, holes 0.5, bell 0.3, loss 0.3, vibrato 0, detune 0.05, voicing 0, glide 0.2, formant 0.45, growl 0.1, width 0.5 |
| Trembita | Brass | 55–76 | mouthpiece 2, bore 1, breath 0.74, noise 0.22, stiffness 0.45, overblow 0, velocity 0.7, attack 0.05, release 0.25, position 0.12, holes 0.35, bell 0.22, loss 0.4, vibrato 0.15, rate 4.5, delay 0.6, detune 0.1, voicing 0, glide 0.12, articulation 1, scoop 0.08, bugle 1, root 0, width 0.55 |
