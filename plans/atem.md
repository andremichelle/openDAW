# Atem: a blown wind instrument

A stock instrument that models a wind instrument with waveguides, with knobs a user can turn to reach any air
instrument: flute, clarinet, saxophone, trumpet, horn, and hybrids. Built the same way as Guitar: a stock plugin in
crates/stock-devices/device-atem with a heap-free Rust device crate, a plugin.json, a schema.json and a labels-grid editor.

## Request

- Mouthpieces: flute jet, single reed, lips.
- Bore length and shape (cylindrical, conical), breath pressure and noise, vibrato, reed or lip stiffness,
  tone-hole and bell filtering, overblow.
- Starting points for flute, clarinet, saxophone, trumpet and horn.
- Breath from velocity, aftertouch and automation.
- Vibrato settings, noise amount, detune.

## Model

1. The bore is two delay lines (down and up). At the far end the wave reflects through a one-pole lowpass (Holes)
   and leaves through a second lowpass (Bell). Loss sets the reflection. A conical bore adds a short apex loop
   at the mouthpiece end and a junction inside the tube (Taper), which gives the cone its even harmonics.
2. Reed: the reed table of the STK clarinet, normalised to its closing pressure so Breath covers the whole
   playing range. Stiffness sets the table's offset and slope. Overblow past 0.5 opens a register vent.
3. Jet: the STK flute jet, a cubic sigmoid after a jet delay line. Stiffness is the jet length.
4. Lips: a normalised two-pole bandpass tuned to the chosen Partial, driving an opening (rest minus pressure,
   squared). Tension detunes the lips by ±0.05 octave. Overblow steps up the partial.
5. Tuning is analytic: the loop length is the period times the loop periods of the mouthpiece minus the phase
   delay of the hole filter. A pitch servo was tried and removed because it hunted by ±40 cents.
6. Breath has an envelope (Attack, Release) and a velocity accent. Vibrato mixes pitch and breath vibrato per
   mouthpiece, fades in after Delay. Detune gives each note a fixed offset and a slow drift.
7. Mono with legato glide and a held-note stack, or Poly with six voices (oldest is stolen). A voice frees itself
   after silence. The output goes through DC blocking, a limiter and a soft clip.

## Aftertouch

The device ABI has no aftertouch, and Breath is a normal parameter, so aftertouch reaches it through MIDI learn.
MIDI learn only accepted control changes; channel pressure now learns as controller 128 (`MidiData.ChannelPressureControlId`),
shown as AT in the MIDI mapping panel. CC 2 (breath controller) already worked.

## Scripting

Atem is a typed instrument in the scripting API (`project.addInstrumentUnit("Atem")`, every knob settable and
automatable), so agents can build and play wind parts.

## Presets

Upstream removed built-in device presets (Korpus), so Atem ships none. `docs/atem-presets.md` keeps the five
starting points, the manual lists them as a table.

## Part 2: more mouthpieces and playing controls

Added on the same waveguide, without a rewrite: double reed, free reed, vessel, end-blown rim and didgeridoo
mouthpieces, a stopped bore for jets (pan pipe); tonguing (soft, normal, hard, double, triple), velocity curve, scoop,
fall, key clicks, shading; growl, flutter, brass mutes with wah; bugle mode; didgeridoo formant; drone pipes; tuning
systems (just, Pythagorean, shruti, maqam Rast and Bayati, Turkish AEU) around a root. Fields 32–48. Then Hybrid
and Flared bores (a low-passed reflection where the tube widens, tuned per mouthpiece) and a Diameter knob (field 49).
Fifteen community presets (bansuri, shakuhachi, Turkish ney, pan flute, ocarina, duduk, oboe, bagpipe, harmonica,
alto sax, growl tenor, Harmon trumpet, bugle, trembita, didgeridoo) go to opendaw-commons `dev/presets/atem/`.

## Acceptance

- `cargo test -p device-atem`: presets in tune within 10 cents over their range and at a sane level, breath
  dynamics and automation, release frees the voice, silence after reset, mono legato, poly chord, vibrato,
  detune, noise, holes and bell brightness, lip overblow steps a partial, the reed vent jumps a twelfth, random
  extreme settings stay bounded; every new mouthpiece in tune, tunings, shading, drones, scoop and fall, growl and
  flutter, double tonguing, mutes, bugle, clicks, the velocity curve; every community preset in tune
  (`tests/catalog.rs`).
- `param-mapping-parity.test.ts` drives every Atem parameter through the real wasm module.
- `MIDILearning.test.ts`: aftertouch binds in map mode and drives a mapping.
- `Devices.test.ts` (scripting): an Atem is created, its knobs set and read back, Breath takes a value track.
- Manual check in the studio: add Atem, play each starting point, turn every knob while a note sounds.

## AI-assisted process

Claude (Opus) designed the model from the STK clarinet, flute and brass algorithms and Saxofony's conical bore,
wrote the crate, tuned it against native tests (YIN pitch, RMS, spectral centroid), and wired the schema,
editor, manual and MIDI learn change following the Guitar device. The human contributor set the scope and the
architecture and reviews every line before submitting.
