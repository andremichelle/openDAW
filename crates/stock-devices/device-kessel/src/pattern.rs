//! The sequencer: 16 patterns of up to 32 steps, a step holds one bit for each channel and one for the accent.

use abi::{BlockFlags, EventRecord, EVENT_NOTE_ON};
use dsp::ppqn::{BAR, SEMI_QUAVER};
use crate::voices::CHANNELS;

pub const MAX_STEPS: usize = 32;
pub const PATTERN_COUNT: usize = 16;
pub const ACCENT_BIT: usize = CHANNELS;
/// The velocity of a step without accent.
pub const PLAIN_VELOCITY: f32 = 0.6;

/// The keys of the channels, the second one plays its other sound (conga, clave, maracas).
pub const KEYS: [[u32; 2]; CHANNELS] = [
    [36, 36], [38, 38], [41, 64], [45, 63], [48, 62], [37, 75], [39, 70], [56, 56], [49, 49], [46, 46], [42, 42]
];

/// The channel and sound of a key, close General MIDI keys included.
pub fn channel_of(key: u32) -> Option<(usize, bool)> {
    let key = match key {
        35 => 36,
        40 => 38,
        43 => 41,
        47 => 45,
        50 => 48,
        44 => 42,
        51 | 57 => 49,
        other => other
    };
    KEYS.iter().position(|keys| keys.contains(&key)).map(|channel| (channel, KEYS[channel][0] != key))
}

/// What the steps are played with.
pub struct Kit {
    pub accent: f32,
    pub second: [bool; CHANNELS]
}

pub struct Pattern {
    patterns: [[i32; MAX_STEPS]; PATTERN_COUNT],
    lengths: [usize; PATTERN_COUNT],
    index: usize,
    pending_index: Option<usize>,
    next_id: u32,
    step: i32
}

impl Default for Pattern {
    fn default() -> Self {Self::new()}
}

impl Pattern {
    pub fn new() -> Self {
        Self {patterns: [[0; MAX_STEPS]; PATTERN_COUNT], lengths: [16; PATTERN_COUNT], index: 0, pending_index: None, next_id: 1, step: -1}
    }

    pub fn set_steps(&mut self, index: usize, words: &[i32]) {
        if index >= PATTERN_COUNT {return;}
        self.patterns[index] = [0; MAX_STEPS];
        let count = words.len().min(MAX_STEPS);
        self.patterns[index][..count].copy_from_slice(&words[..count]);
    }

    pub fn set_length(&mut self, index: usize, length: usize) {
        if index < PATTERN_COUNT {self.lengths[index] = length.clamp(1, MAX_STEPS);}
    }

    pub fn set_index(&mut self, index: usize) {
        self.index = index.min(PATTERN_COUNT - 1);
        self.pending_index = None;
    }

    /// Waits for the next bar line. Selecting the playing pattern again drops the wait.
    pub fn request_index(&mut self, index: usize) {
        let index = index.min(PATTERN_COUNT - 1);
        self.pending_index = if index == self.index {None} else {Some(index)};
    }

    fn commit_pending_index(&mut self) {
        if let Some(pending) = self.pending_index.take() {self.index = pending;}
    }

    /// The playing step, -1 when idle.
    pub fn step(&self) -> i32 {self.step}

    pub fn reset(&mut self) {self.step = -1;}

    /// Writes the hits of `[from, to)`. The steps of the `straight` range sound where `warp` moves them, `select`
    /// names the pattern automated at a step.
    pub fn generate<W: Fn(f64) -> f64, S: Fn(f64) -> Option<usize>>(&mut self, (from, to): (f64, f64), straight: (f64, f64), kit: &Kit,
                                                                    warp: W, select: S, flags: BlockFlags,
                                                                    out: &mut [EventRecord]) -> usize {
        let (straight_from, straight_to) = straight;
        let playing = flags.has(BlockFlags::TRANSPORTING | BlockFlags::PLAYING);
        if !playing || flags.discontinuous() {self.commit_pending_index();}
        self.step = if playing {
            (libm::floor(straight_from / SEMI_QUAVER) as i64).rem_euclid(self.lengths[self.index] as i64) as i32
        } else {-1};
        if !playing {return 0;}
        let steps_per_bar = (BAR / SEMI_QUAVER) as i64;
        let first = libm::ceil(straight_from / SEMI_QUAVER) as i64;
        let last = libm::floor(straight_to / SEMI_QUAVER) as i64;
        let mut count = 0;
        for index in first..=last {
            let position = index as f64 * SEMI_QUAVER;
            // half open, a step belongs to exactly one block
            if position < straight_from || position >= straight_to {continue;}
            if position < 0.0 && position < from {continue;}
            if index.rem_euclid(steps_per_bar) == 0 {self.commit_pending_index();}
            if let Some(selected) = select(position) {self.set_index(selected);}
            let word = self.patterns[self.index][index.rem_euclid(self.lengths[self.index] as i64) as usize];
            let accented = word & (1 << ACCENT_BIT) != 0;
            let velocity = if accented {PLAIN_VELOCITY + (1.0 - PLAIN_VELOCITY) * kit.accent} else {PLAIN_VELOCITY};
            for channel in (0..CHANNELS).filter(|channel| word & (1 << channel) != 0) {
                if count == out.len() {return count;}
                let id = self.next_id;
                self.next_id = self.next_id.wrapping_add(1).max(1);
                out[count] = EventRecord {
                    position: warp(position).clamp(from, to), offset: 0, kind: EVENT_NOTE_ON, id,
                    pitch: KEYS[channel][kit.second[channel] as usize], velocity, cent: 0.0, duration: SEMI_QUAVER * 0.5
                };
                count += 1;
            }
        }
        count
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const KIT: Kit = Kit {accent: 0.5, second: [false; CHANNELS]};

    fn collect(pattern: &mut Pattern, from: f64, to: f64, kit: &Kit) -> Vec<(f64, u32, f32)> {
        let empty = EventRecord {position: 0.0, offset: 0, kind: 0, id: 0, pitch: 0, velocity: 0.0, cent: 0.0, duration: 0.0};
        let mut out = [empty; 64];
        let flags = BlockFlags::create(true, false, true, false);
        let count = pattern.generate((from, to), (from, to), kit, |position| position, |_| None, flags, &mut out);
        out[..count].iter().map(|event| (event.position, event.pitch, event.velocity)).collect()
    }

    #[test]
    fn a_step_plays_every_channel_it_holds_and_the_accent_lifts_them() {
        let mut pattern = Pattern::new();
        pattern.set_steps(0, &[1 | 1 << 10, 1 << 1 | 1 << ACCENT_BIT]);
        assert_eq!(collect(&mut pattern, 0.0, 480.0, &KIT), vec![(0.0, 36, 0.6), (0.0, 42, 0.6), (240.0, 38, 0.8)]);
    }

    #[test]
    fn a_boundary_belongs_to_one_block_and_the_length_repeats() {
        let mut pattern = Pattern::new();
        pattern.set_steps(0, &[1]);
        pattern.set_length(0, 3);
        assert_eq!(collect(&mut pattern, 0.0, 720.0, &KIT).len(), 1);
        assert_eq!(collect(&mut pattern, 720.0, 960.0, &KIT), vec![(720.0, 36, 0.6)]);
    }

    #[test]
    fn the_other_sound_has_its_own_key() {
        let mut pattern = Pattern::new();
        pattern.set_steps(0, &[1 << 2]);
        let mut kit = KIT;
        kit.second[2] = true;
        assert_eq!(collect(&mut pattern, 0.0, 240.0, &kit)[0].1, 64);
        assert_eq!(channel_of(64), Some((2, true)));
        assert_eq!(channel_of(43), Some((2, false)));
        assert_eq!(channel_of(60), None);
    }

    #[test]
    fn a_selected_pattern_waits_for_the_bar() {
        let mut pattern = Pattern::new();
        pattern.set_steps(0, &[1; 16]);
        pattern.set_steps(1, &[2; 16]);
        pattern.request_index(1);
        assert_eq!(collect(&mut pattern, 3600.0, 3840.0, &KIT)[0].1, 36);
        assert_eq!(collect(&mut pattern, 3840.0, 4080.0, &KIT)[0].1, 38);
    }
}
