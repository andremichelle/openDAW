//! The sequencer: 16 sequences of ten parts and 16 steps, with skipped steps, movements of the knobs, chains and
//! jumps to a step.

use abi::{BlockFlags, EventRecord, EVENT_NOTE_ON};
use dsp::ppqn::{BAR, SEMI_QUAVER};
use crate::voice::KNOBS;

pub const STEPS: usize = 16;
pub const PARTS: usize = 10;
pub const PATTERN_COUNT: usize = 16;
pub const MOVES: usize = 128;
/// The words that hold the sound of one part.
pub const GROUPS: usize = 4;
const VALUES: usize = 3;
const VALUE_MASK: i32 = 0x3ff;
const ALL_STEPS: i32 = 0xffff;

/// The part's sample and switches a sequence was saved with.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Source {
    pub sample: usize,
    pub backwards: bool,
    pub looped: bool,
    pub reverb: bool
}

// WASM CONTRACT: the packed words of SchnipselPattern.ts. A value is 10 bits, 0 for none.
fn unpack(bits: i32) -> Option<f32> {
    let bits = bits & VALUE_MASK;
    if bits == 0 {None} else {Some((bits - 1) as f32 / 1022.0)}
}

const STEP_EVENT: u32 = 1 << 30;

/// A step of all parts, packed into the pitch of a note event the device sends to itself.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StepEvent {
    pub pattern: usize,
    pub slot: usize
}

impl StepEvent {
    fn pack(self) -> u32 {STEP_EVENT | self.slot as u32 | (self.pattern as u32) << 4}

    pub fn unpack(pitch: u32) -> Option<Self> {
        if pitch & STEP_EVENT == 0 {return None;}
        Some(Self {pattern: (pitch >> 4 & 15) as usize, slot: (pitch & 15) as usize})
    }
}

#[derive(Clone, Copy)]
struct Jump {
    slot: usize,
    // the step it started with, known once it plays
    from: Option<i64>
}

pub struct Pattern {
    steps: [[i32; PARTS]; PATTERN_COUNT],
    skipped: [i32; PATTERN_COUNT],
    motion: [[i32; MOVES]; PATTERN_COUNT],
    sound: [[i32; PARTS * GROUPS]; PATTERN_COUNT],
    sources: [[i32; PARTS]; PATTERN_COUNT],
    index: usize,
    pending_index: Option<usize>,
    jump: Option<Jump>,
    step: i32,
    playing: usize
}

impl Default for Pattern {
    fn default() -> Self {Self::new()}
}

impl Pattern {
    pub const fn new() -> Self {
        Self {
            steps: [[0; PARTS]; PATTERN_COUNT], skipped: [0; PATTERN_COUNT], motion: [[0; MOVES]; PATTERN_COUNT],
            sound: [[0; PARTS * GROUPS]; PATTERN_COUNT], sources: [[0; PARTS]; PATTERN_COUNT], index: 0, pending_index: None, jump: None, step: -1, playing: 0
        }
    }

    fn write(target: &mut [i32], words: &[i32]) {
        target.fill(0);
        let count = words.len().min(target.len());
        target[..count].copy_from_slice(&words[..count]);
    }

    pub fn set_steps(&mut self, index: usize, words: &[i32]) {Self::write(&mut self.steps[index], words);}
    pub fn set_skipped(&mut self, index: usize, mask: i32) {self.skipped[index] = mask & ALL_STEPS;}
    pub fn set_motion(&mut self, index: usize, words: &[i32]) {Self::write(&mut self.motion[index], words);}
    pub fn set_sound(&mut self, index: usize, words: &[i32]) {Self::write(&mut self.sound[index], words);}
    pub fn set_sources(&mut self, index: usize, words: &[i32]) {Self::write(&mut self.sources[index], words);}

    pub fn hits(&self, StepEvent {pattern, slot}: StepEvent, part: usize) -> bool {self.steps[pattern][part] >> slot & 1 == 1}

    /// Calls `each` with part, knob and value of every movement on a step.
    pub fn moves<F: FnMut(usize, usize, f32)>(&self, StepEvent {pattern, slot}: StepEvent, mut each: F) {
        for word in self.motion[pattern].iter().filter(|word| **word != 0 && (**word >> 14 & 15) as usize == slot) {
            let (knob, part) = ((word >> 10 & 15) as usize, (word >> 18 & 15) as usize);
            if let Some(value) = unpack(*word).filter(|_| knob < KNOBS && part < PARTS) {each(part, knob, value);}
        }
    }

    fn saved(&self, part: usize, value: usize) -> Option<i32> {
        if self.playing == self.selected() {return None;}
        let bits = self.sound[self.playing][part * GROUPS + value / VALUES] >> (value % VALUES * 10) & VALUE_MASK;
        if bits == 0 {None} else {Some(bits)}
    }

    /// A knob a sequence was saved with, for one that plays while another is selected.
    pub fn sound_of(&self, part: usize, knob: usize) -> Option<f32> {self.saved(part, knob).and_then(unpack)}

    pub fn source_of(&self, part: usize) -> Option<Source> {
        let bits = if self.playing == self.selected() {0} else {self.sources[self.playing][part]};
        // the sample from 1, 0 for none
        let sample = (bits & 0xffff).checked_sub(1).filter(|sample| *sample >= 0)? as usize;
        Some(Source {sample, backwards: bits >> 16 & 1 == 1, looped: bits >> 17 & 1 == 1, reverb: bits >> 18 & 1 == 1})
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
        if let Some(jump) = &mut self.jump {jump.from = None;}
    }

    /// Plays on from `slot` until it is let go with `None`, then the sequence is where it would have been.
    pub fn jump(&mut self, slot: Option<usize>) {self.jump = slot.map(|slot| Jump {slot, from: None});}

    fn pattern_at(&self, index: i64, chain: usize) -> usize {
        let bar = index.div_euclid((BAR / SEMI_QUAVER) as i64);
        (self.index + bar.rem_euclid(chain.max(1) as i64) as usize) % PATTERN_COUNT
    }

    /// The slot step `index` plays: skipped steps drop out and shorten the sequence, none when all are.
    fn slot_at(&mut self, pattern: usize, index: i64) -> Option<usize> {
        let skipped = self.skipped[pattern];
        let active = STEPS - skipped.count_ones() as usize;
        if active == 0 {return None;}
        let nth = match &mut self.jump {
            Some(Jump {slot, from}) => {
                let before = (0..*slot).filter(|slot| skipped >> slot & 1 == 0).count() as i64;
                before + index - *from.get_or_insert(index)
            }
            None => index
        }.rem_euclid(active as i64) as usize;
        (0..STEPS).filter(|slot| skipped >> slot & 1 == 0).nth(nth)
    }

    /// Writes the steps of `[from, to)`. `select` names the sequence automated at a step.
    pub fn generate<S: Fn(f64) -> Option<usize>>(&mut self, (from, to): (f64, f64), swing: f32, chain: usize, select: S,
                                                 flags: BlockFlags, out: &mut [EventRecord]) -> usize {
        let playing = flags.has(BlockFlags::TRANSPORTING | BlockFlags::PLAYING);
        if !playing || flags.discontinuous() {self.commit_pending_index();}
        if !playing {
            self.step = -1;
            self.playing = self.index;
            return 0;
        }
        let steps_per_bar = (BAR / SEMI_QUAVER) as i64;
        let mut count = 0;
        // a step can move back or forward by less than one step
        for index in libm::floor(from / SEMI_QUAVER) as i64 - 1..=libm::ceil(to / SEMI_QUAVER) as i64 {
            let shift = if index.rem_euclid(2) == 1 {swing as f64} else {0.0};
            let position = (index as f64 + shift) * SEMI_QUAVER;
            if position < from || position >= to || count == out.len() {continue;}
            if index.rem_euclid(steps_per_bar) == 0 {self.commit_pending_index();}
            if let Some(selected) = select(position) {self.set_index(selected);}
            let pattern = self.pattern_at(index, chain);
            self.playing = pattern;
            let Some(slot) = self.slot_at(pattern, index) else {
                self.step = -1;
                continue;
            };
            self.step = slot as i32;
            out[count] = EventRecord {position, offset: 0, kind: EVENT_NOTE_ON, id: 0, pitch: StepEvent {pattern, slot}.pack(),
                velocity: 1.0, cent: 0.0, duration: SEMI_QUAVER};
            count += 1;
        }
        count
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn slots(pattern: &mut Pattern, from: f64, to: f64, chain: usize) -> Vec<(usize, usize)> {
        let empty = EventRecord {position: 0.0, offset: 0, kind: 0, id: 0, pitch: 0, velocity: 0.0, cent: 0.0, duration: 0.0};
        let mut out = [empty; 64];
        let mut steps = Vec::new();
        let mut position = from;
        while position < to {
            let end = (position + 7.3).min(to);
            let count = pattern.generate((position, end), 0.0, chain, |_| None, BlockFlags::create(true, false, true, false), &mut out);
            steps.extend(out[..count].iter().map(|event| StepEvent::unpack(event.pitch).expect("a step")).map(|step| (step.pattern, step.slot)));
            position = end;
        }
        steps
    }

    #[test]
    fn skipped_steps_shorten_the_sequence_and_a_chain_moves_on() {
        let mut pattern = Pattern::new();
        pattern.set_skipped(0, 0b1010);
        assert_eq!(slots(&mut pattern, 0.0, 1200.0, 1), [(0, 0), (0, 2), (0, 4), (0, 5), (0, 6)]);
        pattern.set_skipped(0, ALL_STEPS);
        assert_eq!(slots(&mut pattern, 0.0, 4080.0, 2), [(1, 0)]);
    }

    #[test]
    fn a_jump_plays_on_until_it_is_let_go() {
        let mut pattern = Pattern::new();
        assert_eq!(slots(&mut pattern, 0.0, 480.0, 1), [(0, 0), (0, 1)]);
        pattern.jump(Some(8));
        assert_eq!(slots(&mut pattern, 480.0, 960.0, 1), [(0, 8), (0, 9)]);
        pattern.jump(None);
        assert_eq!(slots(&mut pattern, 960.0, 1200.0, 1), [(0, 4)]);
    }

    #[test]
    fn movements_and_saved_sounds_are_read() {
        let mut pattern = Pattern::new();
        pattern.set_motion(0, &[0, 1023 | 3 << 10 | 5 << 14 | 9 << 18]);
        let mut moves = Vec::new();
        pattern.moves(StepEvent {pattern: 0, slot: 5}, |part, knob, value| moves.push((part, knob, value)));
        pattern.moves(StepEvent {pattern: 0, slot: 4}, |part, knob, value| moves.push((part, knob, value)));
        assert_eq!(moves, [(9, 3, 1.0)]);
        pattern.set_sources(1, &[0, 140 | 1 << 17]);
        slots(&mut pattern, 3840.0, 4080.0, 2);
        assert_eq!(pattern.source_of(1), Some(Source {sample: 139, backwards: false, looped: true, reverb: false}));
        assert_eq!(pattern.source_of(0), None);
    }
}
