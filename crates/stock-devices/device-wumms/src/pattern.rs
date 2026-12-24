//! The sequencer: 16 sequences of 16 steps with accent, slide, bend reverse, active steps and motion, and the
//! touch effects that change them while they are held.

use abi::{BlockFlags, EventRecord, EVENT_NOTE_ON};
use dsp::ppqn::{BAR, SEMI_QUAVER};
use crate::voice::KNOBS;

pub const STEPS: usize = 16;
pub const PATTERN_COUNT: usize = 16;
pub const GROUPS: usize = 3;
pub const PLAIN_VELOCITY: f32 = 0.6;

// WASM CONTRACT: the bits of a step word, WummsPattern.ts
pub const ON: i32 = 1;
pub const ACCENT: i32 = 1 << 1;
pub const SLIDE: i32 = 1 << 2;
pub const REVERSE: i32 = 1 << 3;
pub const SKIPPED: i32 = 1 << 4;
const NOTE_SHIFT: i32 = 8;
const NOTE_MASK: i32 = 0x3f;

/// The touch effects, one bit for each step key.
pub mod touch {
    pub const ROLLS: i32 = 0x3f;
    pub const OCTAVE: i32 = 1 << 6;
    pub const TWO_OCTAVES: i32 = 1 << 7;
    pub const SUSTAIN: i32 = 1 << 8;
    pub const RANDOM: i32 = 1 << 9;
    pub const NO_MOTION: i32 = 1 << 10;
    pub const LOOP: i32 = 1 << 11;
    pub const ACCENT: i32 = 1 << 12;
    pub const SLIDE: i32 = 1 << 13;
    pub const REVERSE: i32 = 1 << 14;
    pub const MUTE: i32 = 1 << 15;
}

const LOOPED: i64 = 4;
/// The pulses between two hits of a roll: 1/4, 1/2, 1/1, 4/3, 2/1 and 3/1 hits a step.
pub const ROLL_PULSES: [f64; 6] = [960.0, 480.0, 240.0, 180.0, 120.0, 80.0];

/// The roll that plays: 0 for none, else 1 to 6. A held effect goes before the setting.
pub fn roll_of(held: i32, setting: usize) -> usize {
    let held = held & touch::ROLLS;
    if held != 0 {32 - held.leading_zeros() as usize} else {setting.min(ROLL_PULSES.len())}
}

/// A step of the sequence, packed into the pitch of a note event the device sends to itself.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StepEvent {
    pub pattern: usize,
    pub slot: usize,
    pub note: u32,
    pub hit: bool,
    pub legato: bool,
    pub hold: bool,
    pub reverse: bool
}

const STEP_EVENT: u32 = 1 << 30;

impl StepEvent {
    fn pack(self) -> u32 {
        STEP_EVENT | self.note | (self.slot as u32) << 8 | (self.pattern as u32) << 12
            | (self.hit as u32) << 16 | (self.legato as u32) << 17 | (self.hold as u32) << 18 | (self.reverse as u32) << 19
    }

    pub fn unpack(pitch: u32) -> Option<Self> {
        if pitch & STEP_EVENT == 0 {return None;}
        Some(Self {
            pattern: (pitch >> 12 & 15) as usize, slot: (pitch >> 8 & 15) as usize, note: pitch & NOTE_MASK as u32,
            hit: pitch >> 16 & 1 == 1, legato: pitch >> 17 & 1 == 1, hold: pitch >> 18 & 1 == 1, reverse: pitch >> 19 & 1 == 1
        })
    }
}

/// Three knobs of 10 bits a word, 0 leaves the knob alone.
pub fn unpack_knob(words: &[i32], knob: usize) -> Option<f32> {
    let bits = words[knob / GROUPS] >> (knob % GROUPS * 10) & 0x3ff;
    if bits == 0 {None} else {Some((bits - 1) as f32 / 1022.0)}
}

/// What the steps are played with.
#[derive(Clone, Copy)]
pub struct Settings {
    pub accent: f32,
    pub swing: f32,
    pub chain: usize,
    pub roll: usize,
    pub held: i32
}

pub struct Pattern {
    steps: [[i32; STEPS]; PATTERN_COUNT],
    motion: [[i32; STEPS * GROUPS]; PATTERN_COUNT],
    sound: [[i32; GROUPS]; PATTERN_COUNT],
    index: usize,
    pending_index: Option<usize>,
    // the step the looped four start at while that effect is held
    loop_from: Option<i64>,
    counter: i64,
    step: i32,
    playing: usize
}

impl Default for Pattern {
    fn default() -> Self {Self::new()}
}

impl Pattern {
    pub fn new() -> Self {
        Self {
            steps: [[0; STEPS]; PATTERN_COUNT], motion: [[0; STEPS * GROUPS]; PATTERN_COUNT], sound: [[0; GROUPS]; PATTERN_COUNT],
            index: 0, pending_index: None, loop_from: None, counter: 0, step: -1, playing: 0
        }
    }

    fn write(target: &mut [i32], words: &[i32]) {
        target.fill(0);
        let count = words.len().min(target.len());
        target[..count].copy_from_slice(&words[..count]);
    }

    pub fn set_steps(&mut self, index: usize, words: &[i32]) {Self::write(&mut self.steps[index], words);}
    pub fn set_motion(&mut self, index: usize, words: &[i32]) {Self::write(&mut self.motion[index], words);}
    pub fn set_sound(&mut self, index: usize, words: &[i32]) {Self::write(&mut self.sound[index], words);}

    pub fn motion_at(&self, pattern: usize, slot: usize, knob: usize) -> Option<f32> {
        unpack_knob(&self.motion[pattern][slot * GROUPS..], knob)
    }

    /// The knobs a sequence was saved with, for one that plays while another is selected.
    pub fn sound_of(&self, pattern: usize, knob: usize) -> Option<f32> {
        debug_assert!(knob < KNOBS);
        if pattern == self.selected() {None} else {unpack_knob(&self.sound[pattern], knob)}
    }

    fn selected(&self) -> usize {self.pending_index.unwrap_or(self.index)}

    pub fn set_index(&mut self, index: usize) {
        self.index = index.min(PATTERN_COUNT - 1);
        self.pending_index = None;
    }

    /// Waits for the next bar line. Selecting the playing sequence again drops the wait.
    pub fn request_index(&mut self, index: usize) {
        let index = index.min(PATTERN_COUNT - 1);
        self.pending_index = if index == self.index {None} else {Some(index)};
    }

    fn commit_pending_index(&mut self) {
        if let Some(pending) = self.pending_index.take() {self.index = pending;}
    }

    /// The playing step, -1 when idle.
    pub fn step(&self) -> i32 {self.step}
    pub fn playing(&self) -> usize {self.playing}

    pub fn reset(&mut self) {
        self.step = -1;
        self.loop_from = None;
    }

    pub fn hold_loop(&mut self, held: bool) {
        self.loop_from = if held {self.loop_from.or(Some(self.counter + 1))} else {None};
    }

    fn pattern_at(&self, index: i64, chain: usize) -> usize {
        let bar = index.div_euclid((BAR / SEMI_QUAVER) as i64);
        (self.index + bar.rem_euclid(chain.max(1) as i64) as usize) % PATTERN_COUNT
    }

    /// The slot step `index` plays: skipped steps drop out and shorten the sequence, none when all are.
    fn slot_at(&self, pattern: usize, index: i64) -> Option<usize> {
        let steps = &self.steps[pattern];
        let active = steps.iter().filter(|word| *word & SKIPPED == 0).count();
        if active == 0 {return None;}
        let index = match self.loop_from {
            Some(from) if index >= from => from + (index - from) % LOOPED,
            _ => index
        };
        let nth = index.rem_euclid(active as i64) as usize;
        (0..STEPS).filter(|slot| steps[*slot] & SKIPPED == 0).nth(nth)
    }

    fn word(&self, pattern: usize, slot: usize, held: i32) -> i32 {
        let mut word = self.steps[pattern][slot];
        if held & touch::ACCENT != 0 {word |= ACCENT;}
        if held & touch::SLIDE != 0 {word |= SLIDE;}
        if held & touch::REVERSE != 0 {word |= REVERSE;}
        word
    }

    /// Writes the steps of `[from, to)`. `select` names the sequence automated at a step.
    pub fn generate<S: Fn(f64) -> Option<usize>>(&mut self, (from, to): (f64, f64), settings: &Settings, select: S,
                                                 flags: BlockFlags, out: &mut [EventRecord]) -> usize {
        let playing = flags.has(BlockFlags::TRANSPORTING | BlockFlags::PLAYING);
        if !playing || flags.discontinuous() {self.commit_pending_index();}
        if !playing {
            self.step = -1;
            self.playing = self.index;
            return 0;
        }
        let steps_per_bar = (BAR / SEMI_QUAVER) as i64;
        let roll = roll_of(settings.held, settings.roll);
        let mut count = 0;
        let mut send = |position: f64, step: StepEvent, word: i32, duration: f64| {
            if count == out.len() {return;}
            let velocity = if word & ACCENT != 0 {PLAIN_VELOCITY + (1.0 - PLAIN_VELOCITY) * settings.accent} else {PLAIN_VELOCITY};
            out[count] = EventRecord {position, offset: 0, kind: EVENT_NOTE_ON, id: 0, pitch: step.pack(), velocity, cent: 0.0, duration};
            count += 1;
        };
        // a step can move back or forward by less than one step
        for index in libm::floor(from / SEMI_QUAVER) as i64 - 1..=libm::ceil(to / SEMI_QUAVER) as i64 {
            let shift = if index.rem_euclid(2) == 1 {settings.swing as f64} else {0.0};
            let position = (index as f64 + shift) * SEMI_QUAVER;
            if position < from || position >= to {continue;}
            if index.rem_euclid(steps_per_bar) == 0 {self.commit_pending_index();}
            if let Some(selected) = select(position) {self.set_index(selected);}
            self.counter = index;
            let pattern = self.pattern_at(index, settings.chain);
            self.playing = pattern;
            let Some(slot) = self.slot_at(pattern, index) else {
                self.step = -1;
                continue;
            };
            self.step = slot as i32;
            let word = self.word(pattern, slot, settings.held);
            let before = self.slot_at(pattern, index - 1).map_or(0, |slot| self.word(pattern, slot, settings.held));
            let on = word & ON != 0;
            send(position, StepEvent {
                pattern, slot, note: (word >> NOTE_SHIFT & NOTE_MASK) as u32, hit: on && roll == 0,
                legato: before & ON != 0 && before & SLIDE != 0, hold: on && word & SLIDE != 0, reverse: word & REVERSE != 0
            }, word, SEMI_QUAVER * 0.9);
        }
        if roll > 0 {
            let interval = ROLL_PULSES[roll - 1];
            for index in libm::ceil(from / interval) as i64..=libm::floor(to / interval) as i64 {
                let position = index as f64 * interval;
                if position < from || position >= to {continue;}
                let step = libm::floor(position / SEMI_QUAVER) as i64;
                let pattern = self.pattern_at(step, settings.chain);
                let Some(slot) = self.slot_at(pattern, step) else {continue;};
                let word = self.word(pattern, slot, settings.held);
                send(position, StepEvent {
                    pattern, slot, note: (word >> NOTE_SHIFT & NOTE_MASK) as u32, hit: true, legato: false, hold: false,
                    reverse: word & REVERSE != 0
                }, word, interval * 0.6);
            }
        }
        count
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SETTINGS: Settings = Settings {accent: 0.5, swing: 0.0, chain: 1, roll: 0, held: 0};

    fn collect(pattern: &mut Pattern, from: f64, to: f64, settings: &Settings) -> Vec<(f64, StepEvent, f32)> {
        let empty = EventRecord {position: 0.0, offset: 0, kind: 0, id: 0, pitch: 0, velocity: 0.0, cent: 0.0, duration: 0.0};
        let mut out = [empty; 64];
        let mut events = Vec::new();
        // blocks as short as the engine's, a step belongs to exactly one
        let mut position = from;
        while position < to {
            let end = (position + 7.3).min(to);
            let count = pattern.generate((position, end), settings, |_| None, BlockFlags::create(true, false, true, false), &mut out);
            events.extend(out[..count].iter().map(|event|
                (event.position, StepEvent::unpack(event.pitch).expect("a step"), event.velocity)));
            position = end;
        }
        events.into_iter().filter(|(_, step, _)| step.hit).collect()
    }

    fn slots(events: &[(f64, StepEvent, f32)]) -> Vec<usize> {events.iter().map(|(_, step, _)| step.slot).collect()}

    #[test]
    fn steps_carry_note_accent_slide_and_reverse() {
        let mut pattern = Pattern::new();
        pattern.set_steps(0, &[ON | SLIDE | 5 << 8, ON | ACCENT | REVERSE]);
        let events = collect(&mut pattern, 0.0, 480.0, &SETTINGS);
        assert_eq!(events.len(), 2);
        assert_eq!((events[0].1.note, events[0].1.hold, events[0].1.legato, events[0].2), (5, true, false, 0.6));
        assert_eq!((events[1].1.reverse, events[1].1.legato, events[1].2), (true, true, 0.8));
    }

    #[test]
    fn skipped_steps_shorten_the_sequence() {
        let mut pattern = Pattern::new();
        let mut steps = [ON; STEPS];
        steps[3..].fill(ON | SKIPPED);
        pattern.set_steps(0, &steps);
        assert_eq!(slots(&collect(&mut pattern, 0.0, 240.0 * 7.0, &SETTINGS)), vec![0, 1, 2, 0, 1, 2, 0]);
        pattern.set_steps(0, &[ON | SKIPPED; STEPS]);
        assert!(collect(&mut pattern, 0.0, 960.0, &SETTINGS).is_empty());
    }

    #[test]
    fn swing_moves_every_second_step_both_ways() {
        let mut pattern = Pattern::new();
        pattern.set_steps(0, &[ON; STEPS]);
        for (swing, second) in [(0.5, 360.0), (-0.5, 120.0)] {
            let events = collect(&mut pattern, 0.0, 480.0, &Settings {swing, ..SETTINGS});
            let positions: Vec<f64> = events.iter().map(|event| event.0).collect();
            assert!(positions.starts_with(&[0.0, second]), "{positions:?}");
        }
    }

    #[test]
    fn a_chain_plays_one_sequence_a_bar() {
        let mut pattern = Pattern::new();
        for index in 0..3 {pattern.set_steps(index, &[ON]);}
        let played: Vec<usize> = collect(&mut pattern, 0.0, 3840.0 * 4.0, &Settings {chain: 3, ..SETTINGS})
            .iter().map(|event| event.1.pattern).collect();
        assert_eq!(played, vec![0, 1, 2, 0]);
    }

    #[test]
    fn rolls_replace_the_steps() {
        let mut pattern = Pattern::new();
        for (roll, hits) in [(1, 4), (2, 8), (3, 16), (4, 22), (5, 32), (6, 48)] {
            assert_eq!(collect(&mut pattern, 0.0, 3840.0, &Settings {roll, ..SETTINGS}).len(), hits, "roll {roll}");
        }
        assert_eq!(roll_of(0b100, 1), 3);
        assert_eq!(roll_of(touch::MUTE, 2), 2);
    }

    #[test]
    fn the_loop_repeats_the_next_four_steps() {
        let mut pattern = Pattern::new();
        pattern.set_steps(0, &[ON; STEPS]);
        collect(&mut pattern, 0.0, 480.0, &SETTINGS);
        pattern.hold_loop(true);
        assert_eq!(slots(&collect(&mut pattern, 480.0, 480.0 + 240.0 * 6.0, &SETTINGS)), vec![2, 3, 4, 5, 2, 3]);
        pattern.hold_loop(false);
        assert_eq!(slots(&collect(&mut pattern, 1920.0, 2160.0, &SETTINGS)), vec![8]);
    }

    #[test]
    fn a_selected_sequence_waits_for_the_bar_and_the_old_one_keeps_its_sound() {
        let mut pattern = Pattern::new();
        pattern.set_steps(0, &[ON; STEPS]);
        pattern.set_steps(1, &[ON; STEPS]);
        pattern.set_sound(0, &[1023, 0, 0]);
        assert_eq!(pattern.sound_of(0, 0), None);
        pattern.request_index(1);
        assert_eq!(collect(&mut pattern, 3600.0, 3840.0, &SETTINGS)[0].1.pattern, 0);
        assert_eq!(pattern.sound_of(0, 0), Some(1.0));
        assert_eq!(collect(&mut pattern, 3840.0, 4080.0, &SETTINGS)[0].1.pattern, 1);
        assert_eq!(pattern.sound_of(1, 0), None);
    }

    #[test]
    fn motion_words_hold_three_knobs() {
        let words = [1 | 1023 << 20, 512 << 10, 0];
        assert_eq!(unpack_knob(&words, 0), Some(0.0));
        assert_eq!(unpack_knob(&words, 1), None);
        assert_eq!(unpack_knob(&words, 2), Some(1.0));
        assert_eq!(unpack_knob(&words, 4), Some(0.5));
    }
}
