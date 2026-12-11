# Atem

A blown wind instrument. Atem is a physical model: a mouthpiece excites a tube of air, the tube decides the pitch,
tone holes and the bell decide the colour. Changing the mouthpiece and the tube turns it into a flute, a clarinet,
a saxophone, an oboe, a duduk, a harmonica, an ocarina, a ney, a pan pipe, a trumpet, a didgeridoo, or anything in
between.

---

## 0. Overview

_Atem_ reads left to right: the **display** draws the instrument you are building and chooses its mouthpiece
(click its name), the **Source** column sets how hard it is blown, **Blow** and **Play** shape the notes, **Bore** builds the tube, **Vibrato**
gives the player's pitch life, **Phrase** and **Color** shape how each note is played, **Tune** sets the tuning
system, **Drone** adds held drone pipes, **Out** sets width and level.

Example uses:

- Flute, recorder or pan pipe lines with breathy attacks
- Clarinet and saxophone solos, played mono with legato glides
- Trumpet stabs and horn pads, played poly
- Breath controller performances: map CC 2 to Breath
- World flutes and reeds: bansuri, shakuhachi, Turkish ney, duduk, bagpipe, in their own tunings
- Instruments that do not exist: a conical lip-blown pipe, a reed on an almost closed tube

---

## 1. Source

### Mouthpiece

Click the name above the display to choose the mouthpiece.


- **Jet** blows air across an edge, like a flute or a recorder. A jet plays an open or a stopped tube, so Bore shows
  Open or Stopped and Taper is off. A stopped jet is a pan pipe.
- **Reed** is a single reed that beats against the mouthpiece, like a clarinet or a saxophone.
- **Lips** are the player's lips buzzing in a cup, like a trumpet or a horn.
- **Double Reed** is two reeds beating against each other, like an oboe, a duduk or a bagpipe chanter.
- **Free Reed** is a reed swinging freely through a slot, like a harmonica or an accordion. Its pitch is the reed's
  own, the tube only colours it.
- **Vessel** is a jet blowing into a closed body, like an ocarina. There is no tube, so the Bore column is off.
- **End-Blown** is a jet across the sharp rim of an open tube, like a ney or a shakuhachi. Blown softly it sits a
  little flat, the way players bend notes by blowing less.
- **Didgeridoo** is buzzing lips on a long wide tube that always sounds its lowest note. Formant shapes the mouth.

### Stiffness

Named after what it bends on each mouthpiece. **Jet Length** on a jet, a vessel or an end-blown rim: short jets sound bright and want to jump
up, long jets sound soft. **Stiffness** on a reed: a soft reed sounds full and buzzy, a stiff reed sounds pure and
needs more breath. **Stiffness** works the same on the double reed. **Tension** on lips: tunes the lips slightly against the tube, which changes the brassiness.

### Breath

How hard the player blows. Below a threshold the instrument only whispers air, above it the tone speaks and gets
louder and brighter. Automate Breath for swells, or map a breath controller (CC 2) to it with MIDI learn. Breath stays live while a note sounds.

### Overblow

Pushes the instrument to a higher register. Lips step up the partials, so with Overblow a trumpet plays higher
notes of the same tube. A reed opens a register vent above 50 %: a cylinder jumps a twelfth, a cone an octave.
A jet gets slightly shorter and brighter, at the extreme it squeals.

### Noise

Breath noise: the turbulence inside the tone and the air around it.

### Velocity

How much the key velocity changes the breath and the accent of the attack. At 0 every note is blown the same.

---

## 2. Blow and Play

- **Attack** and **Release** set how fast the breath starts and stops.
- **Voicing** **Mono** plays one note at a time like a real wind player. A new note while one is held glides to
  it without a new attack, releasing a note falls back to the one still held. **Poly** plays up to six notes.
- **Glide** is the legato glide time in Mono.
- **Detune** gives every note its own small offset and a slow drift, up to about 18 cents, the way a real player is
  never exactly in tune. At 0 every note is perfectly in tune.

---

## 3. Bore

The display draws the tube with its holes and its bell.

- **Bore** **Cylindrical** is a clarinet or a trumpet tube, **Conical** a saxophone, an oboe or a horn. **Stopped**
  closes the far end of a jet's tube, an octave lower and hollow, like a pan pipe. **Hybrid** is a straight tube
  that opens into a cone near the end, like a trumpet or a trombone: brassier lips, darker reeds. **Flared** widens
  all along like a horn, a flugelhorn or an alphorn. Jets choose **Open** or **Stopped**, the others Cylindrical,
  Conical, Hybrid or Flared.
- **Diameter** is how wide the tube is for its length: narrow sounds bright, thin and reedy, wide sounds round,
  dark and fluty, like the narrow and wide pipes of an organ.
- **Taper** shapes the cone, how far the cone's tip sits from the mouthpiece. Only with a conical bore.
- **Loss** is the energy the tube loses. Low loss rings long and bright, high loss sounds dull and soft.
- **Holes** opens the tone holes: closed holes sound dark, open holes let the high partials out.
- **Bell** is the size of the bell: small sounds round, large sounds bright and brassy.

---

## 4. Vibrato

- **Vibrato** is the depth.
- **Type** is where the vibrato comes from. In the middle each mouthpiece mixes pitch and breath the way its players
  do: a flute pulses the breath, a reed or brass player bends the pitch with the jaw and the breath barely moves.
  Turned left it becomes pure jaw vibrato (pitch only), turned right pure diaphragm vibrato (breath only).
- **Rate** is the speed in Hz.
- **Delay** is how long a note is held before the vibrato fades in.

---

## 5. Phrase

- **Tonguing** sets how notes start. **Soft** breathes in slowly, **Normal** is a plain tongued start, **Hard** a
  sharp accent. **Double** and **Triple** repeat the tongue on held notes, ta-ka or ta-ka-ta, at a fast even rate.
- **Curve** shapes how velocity turns into breath: below 50 % soft notes come out louder, above 50 % you need to
  play harder.
- **Scoop** starts each note up to two semitones low and slides up into it.
- **Fall** drops the pitch up to an octave after a note is released, a jazz fall-off.
- **Clicks** adds the clack of the keys and pads at each note start.
- **Shading** half-covers the end or the holes: the pitch bends down up to a quarter tone and the tone darkens.
  Automate it for the meri bends of a shakuhachi or a ney.

---

## 6. Color

- **Growl** sings into the instrument while blowing: a rough subharmonic buzz, the sound of a rock saxophone.
- **Flutter** is flutter tonguing, a rolled R in the breath.
- **Mute** puts a mute in the bell of a lip-blown instrument: **Straight**, **Cup**, **Harmon** or **Wah**.
- **Wah** moves the Harmon and Wah mutes. Automate it, or map it to a controller, for the wah-wah.

---

## 7. Tune

- **Tuning** picks the tuning system, built around **Root**: **Equal** is the piano, **Just** and **Pythagorean**
  are pure intervals, **Shruti** is the Indian just scale, **Maqam Rast** and **Maqam Bayati** lower the steps of
  their scales by a quarter tone, **Turkish** is the Arel-Ezgi-Uzdilek tuning of Turkish makam music.
- **Root** is the note the tuning is built on, and the note of the bugle.
- **Bugle** turns lips into a valveless bugle: every note snaps to the nearest natural harmonic of the Root.
- **Partial** picks the natural note of a lip-blown tube that sounds at the played pitch. Trumpets speak around
  the 3rd partial, horns higher up. Only with Lips, and not in Bugle mode.

---

## 8. Drone

- **Drone** is the level of the drone pipes. They sound while any note is held and stop with the last one.
- **Drone Note** is their pitch.
- **Drone Pipes** **Unison** plays the drone note, **Fifth** adds a fifth above, **Octave** an octave below, like
  the drones of a bagpipe.
- **Formant** shapes the player's mouth on the Didgeridoo, from a dark oo to a bright ee.

---

## 9. Out

- **Width** spreads the air noise and, in Poly, the notes across the stereo field.
- **Volume** is the output level.

---

## 10. Starting points

| Instrument | Mouthpiece | Bore | Partial | Breath | Noise | Stiffness | Overblow | Taper | Holes | Bell | Loss |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Flute | Jet | | | 65 % | 35 % | 50 % | 20 % | | 70 % | 20 % | 25 % |
| Clarinet | Reed | Cylindrical | | 60 % | 12 % | 45 % | 0 % | | 35 % | 30 % | 30 % |
| Saxophone | Reed | Conical | | 70 % | 20 % | 35 % | 0 % | 30 % | 60 % | 55 % | 25 % |
| Trumpet | Lips | Cylindrical | 3 | 70 % | 8 % | 50 % | 0 % | | 80 % | 75 % | 20 % |
| Horn | Lips | Conical | 4 | 60 % | 6 % | 50 % | 0 % | 20 % | 35 % | 30 % | 30 % |

The Community folder of the preset browser has more: Bansuri, Shakuhachi, Turkish Ney, Pan Flute, Ocarina, Duduk,
Oboe, Bagpipe, Harmonica, Alto Sax, Growl Tenor, Harmon Trumpet, Bugle, Trembita and Didgeridoo. Save your own instruments
with the preset system.
