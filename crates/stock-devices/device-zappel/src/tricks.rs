//! What a finger does to the whole sound while it plays: loops, a brake, filters and more. The sequencer does some of them.

use dsp::svf::{Svf, SvfCoefficients};
use dsp::tape_effects::read;

// WASM CONTRACT: the bits of the tricks, ZappelLabels.ts
pub const LOOPS: i32 = 0b1111;
pub const BRAKE: i32 = 1 << 4;
pub const REVERSE: i32 = 1 << 5;
pub const DARKER: i32 = 1 << 6;
pub const THINNER: i32 = 1 << 7;
pub const HIGHER: i32 = 1 << 8;
pub const DEEPER: i32 = 1 << 9;
pub const NO_BASS: i32 = 1 << 10;
pub const ONLY_DRUMS: i32 = 1 << 11;
pub const SHUFFLE: i32 = 1 << 12;
pub const RATTLE: i32 = 1 << 13;
pub const ROOM: i32 = 1 << 14;
pub const CRUMBS: i32 = 1 << 15;

const MEMORY: usize = 1 << 17;
/// Parts of a quarter the loops repeat.
const PARTS: [f64; 4] = [1.0, 0.5, 0.25, 0.125];
const EDGE: f32 = 96.0;

#[derive(Default, Clone, Copy, PartialEq)]
enum Tape {#[default] Runs, Loops(usize), Brakes, Reverses}

impl Tape {
    // the shortest loop wins
    fn of(held: i32) -> Self {
        let loops = held & LOOPS;
        if loops != 0 {Self::Loops(31 - loops.leading_zeros() as usize)}
        else if held & BRAKE != 0 {Self::Brakes}
        else if held & REVERSE != 0 {Self::Reverses}
        else {Self::Runs}
    }
}

pub struct Tricks {
    lines: [[f32; MEMORY]; 2],
    position: usize,
    tape: Tape,
    // samples since the piece of tape it plays began
    since: f32,
    // samples the brake is behind
    behind: f32,
    // the jump of the last change, it fades
    seam: [f32; 2],
    last: [f32; 2],
    // from 0 to 1 while a filter closes
    darker: f32,
    thinner: f32,
    filters: [[Svf; 2]; 2],
    count: f32,
    held: [f32; 2]
}

impl Tricks {
    pub fn clear(&mut self) {
        for line in self.lines.iter_mut() {line.fill(0.0);}
        self.tape = Tape::Runs;
        self.seam = [0.0; 2];
        self.last = [0.0; 2];
        self.filters = Default::default();
        self.darker = 0.0;
        self.thinner = 0.0;
    }

    /// In place, `quarter` is where the song is.
    pub fn process(&mut self, held: i32, left: &mut [f32], right: &mut [f32], quarter: f64, quarter_samples: f32, sample_rate: f32) {
        let tape = Tape::of(held);
        let jumps = tape != self.tape;
        if jumps {
            self.tape = tape;
            self.behind = 0.0;
            // a loop begins where the beat did
            let part = if let Tape::Loops(index) = tape {PARTS[index]} else {0.5};
            let into = quarter - libm::floor(quarter / part) * part;
            self.since = if into > part * 0.98 {0.0} else {into as f32 * quarter_samples};
        }
        let part = if let Tape::Loops(index) = tape {PARTS[index]} else {0.5};
        let size = (quarter_samples * part as f32).clamp(64.0, MEMORY as f32 * 0.4);
        for index in 0..left.len() {
            let dry = [left[index], right[index]];
            for (line, value) in self.lines.iter_mut().zip(dry) {line[self.position] = value;}
            let edge = |into: f32| (into / EDGE).min((size - into) / EDGE).clamp(0.0, 1.0);
            let (back, gain) = match tape {
                Tape::Runs => (0.0, 1.0),
                Tape::Loops(_) => if self.since < size {(0.0, 1.0)} else {
                    let into = self.since % size;
                    (self.since - into, edge(into))
                },
                Tape::Brakes => {
                    let speed = (1.0 - self.behind_part(quarter_samples)).max(0.0);
                    self.behind = (self.behind + 1.0 - speed).min(MEMORY as f32 * 0.9);
                    (self.behind, speed.min(0.1) * 10.0)
                }
                Tape::Reverses => {
                    let into = self.since % size;
                    (into * 2.0, edge(into))
                }
            };
            let mut wet = dry;
            if tape != Tape::Runs {
                for (side, value) in wet.iter_mut().enumerate() {*value = read(&self.lines[side], self.position, back.min((MEMORY - 4) as f32)) * gain;}
            }
            if jumps && index == 0 {for side in 0..2 {self.seam[side] = self.last[side] - wet[side];}}
            for side in 0..2 {
                self.seam[side] *= 0.985;
                wet[side] += self.seam[side];
            }
            self.last = wet;
            [left[index], right[index]] = wet;
            self.position = (self.position + 1) % MEMORY;
            self.since += 1.0;
        }
        self.filter(held, left, right, quarter_samples, sample_rate);
        if held & CRUMBS != 0 {self.crush(left, right, sample_rate);}
    }

    // it stands after three quarters
    fn behind_part(&self, quarter_samples: f32) -> f32 {libm::sqrtf(self.behind * 2.0 / (quarter_samples * 3.0)).max(0.002)}

    fn filter(&mut self, held: i32, left: &mut [f32], right: &mut [f32], quarter_samples: f32, sample_rate: f32) {
        let step = left.len() as f32 / quarter_samples;
        // closes within a bar, opens again at once
        let towards = |value: f32, held: bool| if held {(value + step / 4.0).max(0.25).min(1.0)} else {(value - step * 8.0).max(0.0)};
        self.darker = towards(self.darker, held & DARKER != 0);
        self.thinner = towards(self.thinner, held & THINNER != 0);
        let settings = [
            SvfCoefficients::new((18_000.0 * libm::exp2f(-self.darker * 6.6)).min(sample_rate * 0.42), 0.8 + self.darker * 1.6, sample_rate),
            SvfCoefficients::new(30.0 * libm::exp2f(self.thinner * 6.6), 0.8 + self.thinner * 1.2, sample_rate)
        ];
        for (side, samples) in [left, right].into_iter().enumerate() {
            for sample in samples.iter_mut() {
                let low = self.filters[0][side].process(*sample, &settings[0]).low;
                if self.darker > 0.0 {*sample = low;}
                let high = self.filters[1][side].process(*sample, &settings[1]).high;
                if self.thinner > 0.0 {*sample = high;}
            }
        }
    }

    fn crush(&mut self, left: &mut [f32], right: &mut [f32], sample_rate: f32) {
        for (left, right) in left.iter_mut().zip(right.iter_mut()) {
            self.count += 5200.0 / sample_rate;
            if self.count >= 1.0 {
                self.count -= 1.0;
                self.held = [*left, *right].map(|value| libm::roundf(value * 24.0) / 24.0);
            }
            [*left, *right] = self.held;
        }
    }
}
