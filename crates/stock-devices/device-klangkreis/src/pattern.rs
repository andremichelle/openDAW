//! The sequencer: 16 memories of sixteen steps, each step strikes or rubs any of the eight.

use abi::{BlockFlags, EventRecord, EVENT_NOTE_ON};
use dsp::ppqn::{BAR, SEMI_QUAVER};

pub const VOICES: usize = 8;
pub const STEPS: usize = 16;
pub const PATTERN_COUNT: usize = 16;

// WASM CONTRACT: a step word has a bit per voice for a strike, an accent and rubbing, KlangkreisPattern.ts
pub const ACCENT_SHIFT: i32 = 8;
pub const RUB_SHIFT: i32 = 16;
pub const SKIPPED: i32 = 1 << 24;
const ALL: i32 = SKIPPED - 1;

const STEP_EVENT: u32 = 1 << 30;

/// What a step does, packed into the pitch of a note event the device sends to itself.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StepEvent {word: u32}

impl StepEvent {
    pub fn unpack(pitch: u32) -> Option<Self> {
        if pitch & STEP_EVENT == 0 {None} else {Some(Self {word: pitch & ALL as u32})}
    }

    pub fn strikes(&self, voice: usize) -> bool {self.word >> voice & 1 == 1}
    pub fn is_accent(&self, voice: usize) -> bool {self.word >> (voice as i32 + ACCENT_SHIFT) & 1 == 1}
    pub fn rubs(&self, voice: usize) -> bool {self.word >> (voice as i32 + RUB_SHIFT) & 1 == 1}
}

pub struct Pattern {
    steps: [[i32; STEPS]; PATTERN_COUNT],
    index: usize,
    pending_index: Option<usize>,
    step: i32
}

impl Default for Pattern {
    fn default() -> Self {Self::new()}
}

impl Pattern {
    pub fn new() -> Self {Self {steps: [[0; STEPS]; PATTERN_COUNT], index: 0, pending_index: None, step: -1}}

    pub fn set_steps(&mut self, index: usize, words: &[i32]) {
        for (step, word) in self.steps[index].iter_mut().zip(words) {*step = *word;}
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

    /// The playing step, -1 when idle.
    pub fn step(&self) -> i32 {self.step}
    pub fn index(&self) -> usize {self.index}
    pub fn reset(&mut self) {self.step = -1;}

    /// Skipped steps drop out and shorten the sequence.
    fn slot_at(&self, index: i64) -> Option<usize> {
        let steps = &self.steps[self.index];
        let active = steps.iter().filter(|word| *word & SKIPPED == 0).count();
        if active == 0 {return None;}
        (0..STEPS).filter(|slot| steps[*slot] & SKIPPED == 0).nth(index.rem_euclid(active as i64) as usize)
    }

    /// Writes the steps of `[from, to)`, each `pace` sixteenths long. `select` names the sequence automated at a step.
    pub fn generate<S: Fn(f64) -> Option<usize>>(&mut self, (from, to): (f64, f64), pace: f64, select: S,
                                                 flags: BlockFlags, out: &mut [EventRecord]) -> usize {
        let playing = flags.has(BlockFlags::TRANSPORTING | BlockFlags::PLAYING);
        if !playing || flags.discontinuous() {self.commit_pending_index();}
        if !playing {
            self.reset();
            return 0;
        }
        let length = SEMI_QUAVER * pace;
        let mut count = 0;
        for index in libm::ceil(from / length) as i64..=libm::floor(to / length) as i64 {
            let position = index as f64 * length;
            if position < from || position >= to {continue;}
            if index.rem_euclid((BAR / length) as i64) == 0 {self.commit_pending_index();}
            if let Some(selected) = select(position) {self.set_index(selected);}
            let slot = self.slot_at(index);
            self.step = slot.map_or(-1, |slot| slot as i32);
            if count == out.len() {continue;}
            // an empty step ends the rubbing of the one before
            let word = slot.map_or(0, |slot| self.steps[self.index][slot] & ALL);
            out[count] = EventRecord {position, offset: 0, kind: EVENT_NOTE_ON, id: 0, pitch: STEP_EVENT | word as u32,
                velocity: 1.0, cent: 0.0, duration: length};
            count += 1;
        }
        count
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn collect(pattern: &mut Pattern, from: f64, to: f64, pace: f64) -> Vec<(i32, StepEvent)> {
        let empty = EventRecord {position: 0.0, offset: 0, kind: 0, id: 0, pitch: 0, velocity: 0.0, cent: 0.0, duration: 0.0};
        let mut out = [empty; 64];
        let mut events = Vec::new();
        let mut position = from;
        while position < to {
            let end = (position + 7.3).min(to);
            let count = pattern.generate((position, end), pace, |_| None, BlockFlags::create(true, false, true, false), &mut out);
            events.extend(out[..count].iter().map(|event| (event.position as i32 / 240, StepEvent::unpack(event.pitch).expect("a step"))));
            position = end;
        }
        events
    }

    #[test]
    fn a_step_strikes_accents_and_rubs() {
        let mut pattern = Pattern::new();
        pattern.set_steps(0, &[0b11 | 0b10 << ACCENT_SHIFT | 1 << 7 << RUB_SHIFT]);
        let (_, step) = collect(&mut pattern, 0.0, 240.0, 1.0)[0];
        assert!(step.strikes(0) && step.strikes(1) && !step.strikes(2));
        assert!(!step.is_accent(0) && step.is_accent(1));
        assert!(step.rubs(7) && !step.rubs(0));
    }

    #[test]
    fn slower_steps_spread_over_more_bars() {
        let mut pattern = Pattern::new();
        pattern.set_steps(0, &[1, 1]);
        let struck = |pattern: &mut Pattern, pace| collect(pattern, 0.0, 3840.0, pace).iter()
            .filter(|(_, step)| step.strikes(0)).map(|(at, _)| *at).collect::<Vec<_>>();
        assert_eq!(struck(&mut pattern, 1.0), vec![0, 1]);
        assert_eq!(struck(&mut pattern, 4.0), vec![0, 4]);
    }

    #[test]
    fn skipped_steps_shorten_the_round() {
        let mut pattern = Pattern::new();
        let mut words = [SKIPPED; STEPS];
        words[0] = 1;
        words[5] = 0;
        words[9] = 0;
        pattern.set_steps(0, &words);
        let struck: Vec<_> = collect(&mut pattern, 0.0, 2160.0, 1.0).iter().filter(|(_, step)| step.strikes(0)).map(|(at, _)| *at).collect();
        assert_eq!(struck, vec![0, 3, 6]);
    }

    #[test]
    fn a_selected_sequence_waits_for_the_bar() {
        let mut pattern = Pattern::new();
        pattern.set_steps(0, &[1; STEPS]);
        pattern.set_steps(1, &[2; STEPS]);
        pattern.request_index(1);
        assert!(collect(&mut pattern, 3600.0, 3840.0, 1.0)[0].1.strikes(0));
        assert!(collect(&mut pattern, 3840.0, 4080.0, 1.0)[0].1.strikes(1));
    }
}
