//! The sequencer: 8 memories, each with sixteen steps for every oscillator. Grouped oscillators play the steps of
//! the first of them.

use abi::{BlockFlags, EventRecord, EVENT_NOTE_ON};
use dsp::ppqn::{BAR, SEMI_QUAVER};
use crate::voice::OSCILLATORS;

pub const STEPS: usize = 16;
pub const PATTERN_COUNT: usize = 8;
/// How much of a step sounds without a slide.
const GATE: f64 = 0.55;

// WASM CONTRACT: the bits of a step word, KnarzPattern.ts
pub const ON: i32 = 1;
pub const SLIDE: i32 = 1 << 2;
pub const SKIPPED: i32 = 1 << 4;
const NOTE_SHIFT: i32 = 8;
const NOTE_MASK: i32 = 0x7f;

/// A step packed into the pitch of a note event the device sends to itself.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StepEvent {
    pub mask: u32,
    pub note: u32,
    pub hit: bool,
    pub legato: bool,
    pub hold: bool
}

const STEP_EVENT: u32 = 1 << 30;

impl StepEvent {
    fn pack(self) -> u32 {
        STEP_EVENT | self.note | self.mask << 8 | (self.hit as u32) << 16 | (self.legato as u32) << 17 | (self.hold as u32) << 18
    }

    pub fn unpack(pitch: u32) -> Option<Self> {
        if pitch & STEP_EVENT == 0 {return None;}
        Some(Self {
            mask: pitch >> 8 & 7, note: pitch & NOTE_MASK as u32,
            hit: pitch >> 16 & 1 == 1, legato: pitch >> 17 & 1 == 1, hold: pitch >> 18 & 1 == 1
        })
    }
}

/// The oscillators each sequence plays, by the grouping: none, 1 and 2, all.
const GROUPS: [[u32; OSCILLATORS]; 3] = [[0b001, 0b010, 0b100], [0b011, 0, 0b100], [0b111, 0, 0]];

pub struct Pattern {
    steps: [[[i32; STEPS]; OSCILLATORS]; PATTERN_COUNT],
    index: usize,
    pending_index: Option<usize>,
    playing: [i32; OSCILLATORS]
}

impl Default for Pattern {
    fn default() -> Self {Self::new()}
}

impl Pattern {
    pub fn new() -> Self {
        Self {steps: [[[0; STEPS]; OSCILLATORS]; PATTERN_COUNT], index: 0, pending_index: None, playing: [-1; OSCILLATORS]}
    }

    pub fn set_steps(&mut self, index: usize, words: &[i32]) {
        for (position, word) in words.iter().enumerate().take(STEPS * OSCILLATORS) {
            self.steps[index][position / STEPS][position % STEPS] = *word;
        }
    }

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

    /// The playing step of each sequence, -1 when idle.
    pub fn playing(&self) -> [i32; OSCILLATORS] {self.playing}
    pub fn index(&self) -> usize {self.index}
    pub fn reset(&mut self) {self.playing = [-1; OSCILLATORS];}

    /// Skipped steps drop out and shorten the sequence.
    fn slot_at(&self, lane: usize, index: i64) -> Option<usize> {
        let steps = &self.steps[self.index][lane];
        let active = steps.iter().filter(|word| *word & SKIPPED == 0).count();
        if active == 0 {return None;}
        (0..STEPS).filter(|slot| steps[*slot] & SKIPPED == 0).nth(index.rem_euclid(active as i64) as usize)
    }

    /// Writes the steps of `[from, to)`. `select` names the sequence automated at a step.
    pub fn generate<S: Fn(f64) -> Option<usize>>(&mut self, (from, to): (f64, f64), group: usize, select: S,
                                                 flags: BlockFlags, out: &mut [EventRecord]) -> usize {
        let playing = flags.has(BlockFlags::TRANSPORTING | BlockFlags::PLAYING);
        if !playing || flags.discontinuous() {self.commit_pending_index();}
        if !playing {
            self.reset();
            return 0;
        }
        let mut count = 0;
        for index in libm::ceil(from / SEMI_QUAVER) as i64..=libm::floor(to / SEMI_QUAVER) as i64 {
            let position = index as f64 * SEMI_QUAVER;
            if position < from || position >= to {continue;}
            if index.rem_euclid((BAR / SEMI_QUAVER) as i64) == 0 {self.commit_pending_index();}
            if let Some(selected) = select(position) {self.set_index(selected);}
            for (lane, mask) in GROUPS[group.min(2)].into_iter().enumerate() {
                let slot = if mask == 0 {None} else {self.slot_at(lane, index)};
                self.playing[lane] = slot.map_or(-1, |slot| slot as i32);
                let Some(slot) = slot else {continue;};
                let steps = &self.steps[self.index][lane];
                let word = steps[slot];
                let before = self.slot_at(lane, index - 1).map_or(0, |slot| steps[slot]);
                let slid = before & (ON | SLIDE) == ON | SLIDE;
                let step = StepEvent {
                    mask, note: (word >> NOTE_SHIFT & NOTE_MASK) as u32, hit: word & ON != 0, legato: slid,
                    hold: word & SLIDE != 0
                };
                if (!step.hit && !slid) || count == out.len() {continue;}
                out[count] = EventRecord {position, offset: 0, kind: EVENT_NOTE_ON, id: 0, pitch: step.pack(), velocity: 1.0,
                    cent: 0.0, duration: SEMI_QUAVER * GATE};
                count += 1;
            }
        }
        count
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn collect(pattern: &mut Pattern, from: f64, to: f64, group: usize) -> Vec<(f64, StepEvent)> {
        let empty = EventRecord {position: 0.0, offset: 0, kind: 0, id: 0, pitch: 0, velocity: 0.0, cent: 0.0, duration: 0.0};
        let mut out = [empty; 64];
        let mut events = Vec::new();
        let mut position = from;
        while position < to {
            let end = (position + 7.3).min(to);
            let count = pattern.generate((position, end), group, |_| None, BlockFlags::create(true, false, true, false), &mut out);
            events.extend(out[..count].iter().map(|event| (event.position, StepEvent::unpack(event.pitch).expect("a step"))));
            position = end;
        }
        events
    }

    fn words(lanes: [&[i32]; 3]) -> Vec<i32> {
        lanes.iter().flat_map(|lane| {
            let mut steps = lane.to_vec();
            steps.resize(STEPS, 0);
            steps
        }).collect()
    }

    #[test]
    fn groups_share_the_steps_of_the_first() {
        let mut pattern = Pattern::new();
        pattern.set_steps(0, &words([&[ON | 12 << 8], &[ON | 24 << 8], &[ON | 36 << 8]]));
        let played = |pattern: &mut Pattern, group| collect(pattern, 0.0, 240.0, group).iter()
            .map(|(_, step)| (step.mask, step.note)).collect::<Vec<_>>();
        assert_eq!(played(&mut pattern, 0), vec![(1, 12), (2, 24), (4, 36)]);
        assert_eq!(played(&mut pattern, 1), vec![(3, 12), (4, 36)]);
        assert_eq!(played(&mut pattern, 2), vec![(7, 12)]);
    }

    #[test]
    fn a_slide_reaches_the_next_step_even_an_empty_one() {
        let mut pattern = Pattern::new();
        pattern.set_steps(0, &words([&[ON | SLIDE, ON, 0, ON | SLIDE, 0], &[], &[]]));
        let events = collect(&mut pattern, 0.0, 1200.0, 2);
        let seen: Vec<_> = events.iter().map(|(at, step)| (*at as i32 / 240, step.hit, step.legato, step.hold)).collect();
        assert_eq!(seen, vec![(0, true, false, true), (1, true, true, false), (3, true, false, true), (4, false, true, false)]);
    }

    #[test]
    fn each_sequence_has_its_own_length() {
        let mut pattern = Pattern::new();
        let mut short = [0; STEPS];
        short[0] = ON;
        short[3..].fill(SKIPPED);
        pattern.set_steps(0, &words([&[ON], &short, &[]]));
        let events = collect(&mut pattern, 0.0, 3840.0, 0);
        assert_eq!(events.iter().filter(|(_, step)| step.mask == 1).count(), 1);
        assert_eq!(events.iter().filter(|(_, step)| step.mask == 2).count(), 6);
    }

    #[test]
    fn a_selected_sequence_waits_for_the_bar() {
        let mut pattern = Pattern::new();
        pattern.set_steps(0, &words([&[ON; STEPS], &[], &[]]));
        pattern.set_steps(1, &words([&[ON | 5 << 8; STEPS], &[], &[]]));
        pattern.request_index(1);
        assert_eq!(collect(&mut pattern, 3600.0, 3840.0, 2)[0].1.note, 0);
        assert_eq!(collect(&mut pattern, 3840.0, 4080.0, 2)[0].1.note, 5);
    }
}
