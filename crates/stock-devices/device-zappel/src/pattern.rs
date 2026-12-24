//! The sequencer: eight ideas, each with sixteen steps for every track and a ninth lane that holds the tricks. A step
//! may carry one piece of magic, all of it follows from the position alone, so a song always plays the same.

use abi::{BlockFlags, EventRecord, EVENT_NOTE_ON};
use dsp::ppqn::{BAR, SEMI_QUAVER};
use math::random::Mulberry32;
use crate::drum::DRUMS;
use crate::track::{ARP, BASS, CHORD, KICK, TRACKS};
use crate::tricks;

pub const STEPS: usize = 16;
pub const PATTERNS: usize = 8;
pub const WORDS: usize = STEPS * (TRACKS + 1);

// WASM CONTRACT: the bits of a step word, ZappelPattern.ts
pub const ON: i32 = 1;
const MAGIC_SHIFT: i32 = 1;
const VALUE_SHIFT: i32 = 5;
const PLACE_SHIFT: i32 = 8;
const LOUDNESS_SHIFT: i32 = 16;
const LENGTH_SHIFT: i32 = 18;
/// The place of the root, seven are below it.
pub const MIDDLE: i32 = 7;

/// The magic of a step.
pub mod magic {
    pub const RATTLE: i32 = 1;
    pub const AGAIN: i32 = 2;
    pub const MAYBE: i32 = 3;
    pub const EVERY: i32 = 4;
    pub const CLIMB: i32 = 5;
    pub const DESCEND: i32 = 6;
    pub const DICE: i32 = 7;
    pub const SLIDE: i32 = 8;
    pub const BEND: i32 = 9;
    pub const STACK: i32 = 10;
    pub const LATE: i32 = 11;
    pub const THROW: i32 = 12;
}

const RATTLES: [i64; 8] = [2, 3, 4, 5, 6, 8, 12, 16];
const CHANCES: [f32; 8] = [0.9, 0.75, 0.6, 0.5, 0.4, 0.25, 0.15, 0.08];
/// How many steps of a track fit into one of the song.
const SPEEDS: [f64; 5] = [0.25, 0.5, 1.0, 1.5, 2.0];
/// The way the pearls run over the chord.
const PEARLS: [i32; 6] = [0, 2, 4, 7, 4, 2];
const SWING: f64 = 0.5;

/// A step packed into the pitch of a note event the device sends to itself.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StepEvent {
    pub track: usize,
    /// from the root
    pub degree: i32,
    pub magic: i32,
    pub value: usize
}

const STEP_EVENT: u32 = 1 << 30;

impl StepEvent {
    fn pack(self) -> u32 {
        STEP_EVENT | (self.degree + 64).clamp(0, 127) as u32 | (self.track as u32) << 7 | (self.magic as u32) << 10 | (self.value as u32) << 14
    }

    pub fn unpack(pitch: u32) -> Option<Self> {
        if pitch & STEP_EVENT == 0 {return None;}
        Some(Self {
            degree: (pitch & 127) as i32 - 64, track: (pitch >> 7 & 7) as usize, magic: (pitch >> 10 & 15) as i32, value: (pitch >> 14 & 7) as usize
        })
    }
}

/// How a track runs through its steps.
#[derive(Clone, Copy)]
pub struct Rhythm {
    pub length: usize,
    pub speed: usize,
    pub loose: f32,
    pub mute: bool
}

pub struct Settings<'a> {
    pub rhythms: &'a [Rhythm; TRACKS],
    pub swing: f32,
    pub chain: usize,
    /// the tricks a finger holds
    pub held: i32
}

fn magic_of(word: i32) -> i32 {if word & ON == 0 {0} else {word >> MAGIC_SHIFT & 15}}
fn value_of(word: i32) -> i32 {word >> VALUE_SHIFT & 7}
fn degree_of(word: i32) -> i32 {(word >> PLACE_SHIFT & 63) - MIDDLE}

// from 0 to 1, the same whenever the same step is played
fn chance(track: usize, index: i64, purpose: u32) -> f32 {
    Mulberry32::new((index as u32).wrapping_mul(0x9E37_79B9) ^ (track as u32 + 1).wrapping_mul(0x85EB_CA6B) ^ purpose.wrapping_mul(0xC2B2_AE35)).uniform()
}

/// Where a track is: the step, how often it went through all of them, and the steps that sounded before in this round.
struct Place {slot: usize, round: i64, before: i64, hits: i64}

fn place_at(steps: &[i32], index: i64) -> Place {
    let repeats = |word: i32| if magic_of(word) == magic::AGAIN {value_of(word) as i64 + 2} else {1};
    let total: i64 = steps.iter().map(|word| repeats(*word)).sum();
    let mut left = index.rem_euclid(total.max(1));
    let (mut slot, mut before) = (0, 0);
    while slot + 1 < steps.len() && left >= repeats(steps[slot]) {
        left -= repeats(steps[slot]);
        if steps[slot] & ON != 0 {before += repeats(steps[slot]);}
        slot += 1;
    }
    let hits = steps.iter().filter(|word| *word & ON != 0).map(|word| repeats(*word)).sum();
    Place {slot, round: index.div_euclid(total.max(1)), before: before + left, hits}
}

pub struct Pattern {
    words: [[i32; WORDS]; PATTERNS],
    index: usize,
    pending: Option<usize>,
    playing: [i32; TRACKS],
    tricks: i32
}

impl Default for Pattern {
    fn default() -> Self {Self::new()}
}

impl Pattern {
    pub fn new() -> Self {Self {words: [[0; WORDS]; PATTERNS], index: 0, pending: None, playing: [-1; TRACKS], tricks: 0}}

    pub fn set_words(&mut self, index: usize, words: &[i32]) {
        for (slot, word) in self.words[index].iter_mut().zip(words) {*slot = *word;}
    }

    pub fn set_index(&mut self, index: usize) {
        self.index = index.min(PATTERNS - 1);
        self.pending = None;
    }

    /// Waits for the next bar. Selecting the playing idea again drops the wait.
    pub fn request_index(&mut self, index: usize) {
        let index = index.min(PATTERNS - 1);
        self.pending = if index == self.index {None} else {Some(index)};
    }

    /// The playing step of every track, -1 when idle.
    pub fn playing(&self) -> [i32; TRACKS] {self.playing}
    /// The tricks written into the playing step.
    pub fn tricks(&self) -> i32 {self.tricks}
    pub fn index(&self) -> usize {self.index}

    pub fn reset(&mut self) {
        self.playing = [-1; TRACKS];
        self.tricks = 0;
    }

    /// The idea that sounds at `position`.
    pub fn sounding(&self, position: f64, chain: usize) -> usize {
        (self.index + (libm::floor(position / BAR) as i64).rem_euclid(chain.max(1) as i64) as usize) % PATTERNS
    }

    fn steps(&self, pattern: usize, track: usize, rhythm: &Rhythm) -> &[i32] {
        &self.words[pattern][track * STEPS..track * STEPS + rhythm.length.clamp(1, STEPS)]
    }

    // the place in the scale the chords are at
    fn chord_at(&self, position: f64, settings: &Settings) -> i32 {
        let rhythm = &settings.rhythms[CHORD];
        let steps = self.steps(self.sounding(position, settings.chain), CHORD, rhythm);
        let index = libm::floor(position * SPEEDS[rhythm.speed.min(4)] / SEMI_QUAVER) as i64;
        let slot = place_at(steps, index).slot;
        (0..steps.len()).map(|back| steps[(slot + steps.len() - back) % steps.len()]).find(|word| word & ON != 0).map_or(0, degree_of)
    }

    /// Writes the steps of `[from, to)`. `select` names the idea automated at a position.
    pub fn generate<S: Fn(f64) -> Option<usize>>(&mut self, (from, to): (f64, f64), settings: &Settings, select: S,
                                                 flags: BlockFlags, out: &mut [EventRecord]) -> usize {
        let playing = flags.has(BlockFlags::TRANSPORTING | BlockFlags::PLAYING);
        let bar = libm::ceil(from / BAR) * BAR;
        // a sixteenth decides, blocks are far shorter
        if !playing || flags.discontinuous() || bar < to {
            if let Some(pending) = self.pending.take() {self.index = pending;}
        }
        if !playing {
            self.reset();
            return 0;
        }
        if let Some(selected) = select(from) {self.set_index(selected);}
        let bar_step = libm::floor(from / SEMI_QUAVER) as i64;
        self.tricks = self.words[self.sounding(from, settings.chain)][TRACKS * STEPS + bar_step.rem_euclid(STEPS as i64) as usize];
        let held = self.tricks | settings.held;
        let mut count = 0;
        for track in 0..TRACKS {
            let rhythm = settings.rhythms[track];
            let pulses = SEMI_QUAVER / SPEEDS[rhythm.speed.min(4)];
            let now = place_at(self.steps(self.sounding(from, settings.chain), track, &rhythm), libm::floor(from / pulses) as i64);
            self.playing[track] = now.slot as i32;
            let silent = held & tricks::NO_BASS != 0 && (track == KICK || track == BASS) || held & tricks::ONLY_DRUMS != 0 && track >= DRUMS;
            if rhythm.mute || silent {continue;}
            // magic delays a step by less than one
            for index in libm::floor(from / pulses) as i64 - 1..=libm::ceil(to / pulses) as i64 {
                let start = index as f64 * pulses;
                let steps = self.steps(self.sounding(start.max(0.0), settings.chain), track, &rhythm);
                let mut place = place_at(steps, index);
                if held & tricks::SHUFFLE != 0 {place.slot = (chance(track, index, 1) * steps.len() as f32) as usize % steps.len();}
                let word = steps[place.slot];
                if word & ON == 0 {continue;}
                let (magic, value) = (magic_of(word), value_of(word));
                if magic == magic::MAYBE && chance(track, index, 2) >= CHANCES[value as usize] {continue;}
                if magic == magic::EVERY && place.round.rem_euclid(value as i64 + 2) != value as i64 + 1 {continue;}
                let climbed = place.round.rem_euclid(value as i64 + 2) as i32;
                let mut degree = degree_of(word) + match magic {
                    magic::CLIMB => climbed,
                    magic::DESCEND => -climbed,
                    magic::DICE => libm::floorf(chance(track, index, 3) * (value * 2 + 3) as f32) as i32 - value - 1,
                    _ => 0
                };
                if track == ARP {
                    let pearl = place.round * place.hits + place.before;
                    degree += self.chord_at(start.max(0.0), settings) + PEARLS[pearl.rem_euclid(PEARLS.len() as i64) as usize];
                }
                let mut hits = if magic == magic::RATTLE {RATTLES[value as usize]} else {1};
                if held & tricks::RATTLE != 0 {hits *= 2;}
                let shape = word >> LENGTH_SHIFT & 3;
                let long = (1..=steps.len()).find(|ahead| steps[(place.slot + ahead) % steps.len()] & ON != 0).unwrap_or(steps.len());
                let gate = match shape {1 => 0.3, 2 => long as f64 * 0.97, _ => 0.85} / hits as f64;
                let loose = rhythm.loose;
                let late = if index.rem_euclid(2) == 1 {settings.swing as f64 * SWING} else {0.0}
                    + if magic == magic::LATE {(value + 1) as f64 * 0.09} else {0.0} + (chance(track, index, 4) * loose) as f64 * 0.12;
                let loudness = [0.72, 0.4, 1.0, 1.0][(word >> LOUDNESS_SHIFT & 3) as usize] * (1.0 - chance(track, index, 5) * loose * 0.5);
                for hit in 0..hits {
                    let position = start + (late.min(0.98) + hit as f64 / hits as f64) * pulses;
                    if position < from || position >= to || count == out.len() {continue;}
                    let fade = 1.0 - 0.45 * hit as f32 / hits as f32;
                    out[count] = EventRecord {
                        position, offset: 0, kind: EVENT_NOTE_ON, id: 0, pitch: StepEvent {track, degree, magic, value: value as usize}.pack(),
                        velocity: loudness * fade, cent: 0.0, duration: gate * pulses
                    };
                    count += 1;
                }
            }
        }
        count
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PLAIN: Rhythm = Rhythm {length: 16, speed: 2, loose: 0.0, mute: false};

    fn word(degree: i32, magic: i32, value: i32) -> i32 {ON | magic << MAGIC_SHIFT | value << VALUE_SHIFT | (degree + MIDDLE) << PLACE_SHIFT}

    fn collect(pattern: &mut Pattern, (from, to): (f64, f64), rhythms: &[Rhythm; TRACKS], held: i32) -> Vec<(f64, StepEvent, f64)> {
        let empty = EventRecord {position: 0.0, offset: 0, kind: 0, id: 0, pitch: 0, velocity: 0.0, cent: 0.0, duration: 0.0};
        let settings = Settings {rhythms, swing: 0.0, chain: 1, held};
        let mut out = [empty; 64];
        let mut events = Vec::new();
        // blocks as short as the engine's, a step belongs to exactly one
        let mut position = from;
        while position < to {
            let end = (position + 7.3).min(to);
            let count = pattern.generate((position, end), &settings, |_| None, BlockFlags::create(true, false, true, false), &mut out);
            events.extend(out[..count].iter().map(|event| (event.position, StepEvent::unpack(event.pitch).expect("a step"), event.duration)));
            position = end;
        }
        events
    }

    fn with(track: usize, steps: &[i32]) -> Pattern {
        let mut pattern = Pattern::new();
        let mut words = [0; WORDS];
        words[track * STEPS..track * STEPS + steps.len()].copy_from_slice(steps);
        pattern.set_words(0, &words);
        pattern
    }

    fn degrees(events: &[(f64, StepEvent, f64)]) -> Vec<i32> {events.iter().map(|event| event.1.degree).collect()}

    #[test]
    fn a_step_event_keeps_what_it_is_given() {
        let step = StepEvent {track: 7, degree: -13, magic: 12, value: 7};
        assert_eq!(StepEvent::unpack(step.pack()), Some(step));
        assert_eq!(StepEvent::unpack(60), None);
    }

    #[test]
    fn tracks_have_their_own_length_and_speed() {
        let mut pattern = with(1, &[word(0, 0, 0), 0, 0]);
        let mut rhythms = [PLAIN; TRACKS];
        rhythms[1] = Rhythm {length: 3, ..PLAIN};
        assert_eq!(collect(&mut pattern, (0.0, BAR), &rhythms, 0).iter().map(|event| event.0).collect::<Vec<_>>(), [0.0, 720.0, 1440.0, 2160.0, 2880.0, 3600.0]);
        rhythms[1] = Rhythm {length: 4, speed: 4, ..PLAIN};
        assert_eq!(collect(&mut pattern, (0.0, BAR), &rhythms, 0).len(), 8);
        rhythms[1].mute = true;
        assert!(collect(&mut pattern, (0.0, BAR), &rhythms, 0).is_empty());
    }

    #[test]
    fn rattling_fills_the_step_and_repeating_makes_it_longer() {
        let mut pattern = with(2, &[word(0, magic::RATTLE, 2)]);
        let at: Vec<f64> = collect(&mut pattern, (0.0, BAR), &[PLAIN; TRACKS], 0).iter().map(|event| event.0).collect();
        assert_eq!(at, [0.0, 60.0, 120.0, 180.0]);
        let mut rhythms = [PLAIN; TRACKS];
        rhythms[2].length = 2;
        let mut pattern = with(2, &[word(1, magic::AGAIN, 1), word(2, 0, 0)]);
        assert_eq!(degrees(&collect(&mut pattern, (0.0, 240.0 * 6.0), &rhythms, 0)), [1, 1, 1, 2, 1, 1]);
    }

    #[test]
    fn some_steps_wait_for_their_round_and_stairs_climb() {
        let mut pattern = with(5, &[word(0, magic::EVERY, 0), 0, 0, 0, word(0, magic::CLIMB, 1)]);
        let events = collect(&mut pattern, (0.0, BAR * 4.0), &[PLAIN; TRACKS], 0);
        assert_eq!(events.iter().map(|event| (event.0, event.1.degree)).collect::<Vec<_>>(),
            [(960.0, 0), (BAR, 0), (BAR + 960.0, 1), (BAR * 2.0 + 960.0, 2), (BAR * 3.0, 0), (BAR * 3.0 + 960.0, 0)]);
    }

    #[test]
    fn chance_is_fair_and_always_the_same() {
        let mut pattern = with(0, &[word(0, magic::MAYBE, 3); STEPS]);
        let first = collect(&mut pattern, (0.0, BAR * 16.0), &[PLAIN; TRACKS], 0);
        assert!((90..166).contains(&first.len()), "{}", first.len());
        assert_eq!(first, collect(&mut pattern, (0.0, BAR * 16.0), &[PLAIN; TRACKS], 0));
    }

    #[test]
    fn a_long_note_reaches_the_next_one() {
        let long = word(0, 0, 0) | 2 << LENGTH_SHIFT;
        let mut pattern = with(7, &[long, 0, 0, 0, word(1, 0, 0)]);
        let events = collect(&mut pattern, (0.0, BAR), &[PLAIN; TRACKS], 0);
        assert!((events[0].2 / 240.0 - 3.88).abs() < 0.01, "{}", events[0].2);
        assert!((events[1].2 / 240.0 - 0.85).abs() < 0.01);
    }

    #[test]
    fn the_pearls_follow_the_chords() {
        let mut pattern = with(CHORD, &[word(0, 0, 0), 0, 0, 0, 0, 0, 0, 0, word(3, 0, 0)]);
        let mut words = pattern.words[0];
        for slot in [0, 1, 8, 9] {words[ARP * STEPS + slot] = word(0, 0, 0);}
        pattern.set_words(0, &words);
        let events: Vec<_> = collect(&mut pattern, (0.0, BAR), &[PLAIN; TRACKS], 0).into_iter().filter(|event| event.1.track == ARP).collect();
        assert_eq!(degrees(&events), [0, 2, 3 + 4, 3 + 7]);
    }

    #[test]
    fn tricks_come_from_a_finger_or_the_steps() {
        let mut pattern = with(KICK, &[word(0, 0, 0); STEPS]);
        assert!(collect(&mut pattern, (0.0, BAR), &[PLAIN; TRACKS], tricks::NO_BASS).is_empty());
        assert_eq!(collect(&mut pattern, (0.0, BAR), &[PLAIN; TRACKS], tricks::RATTLE).len(), 32);
        let mut words = pattern.words[0];
        words[TRACKS * STEPS + 4] = tricks::NO_BASS;
        pattern.set_words(0, &words);
        assert_eq!(collect(&mut pattern, (0.0, BAR), &[PLAIN; TRACKS], 0).len(), 15);
    }

    #[test]
    fn a_new_idea_waits_for_the_bar() {
        let mut pattern = with(0, &[word(0, 0, 0); STEPS]);
        pattern.set_words(1, &[word(5, 0, 0); STEPS]);
        pattern.request_index(1);
        assert_eq!(degrees(&collect(&mut pattern, (BAR - 480.0, BAR + 240.0), &[PLAIN; TRACKS], 0)), [0, 0, 5]);
    }
}
