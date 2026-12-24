//! The five effects, one at a time. The fourth knob of most is how much there is of it.

use dsp::dattorro::DattorroReverbDsp;
use dsp::fast_math::fast_sin_tau;
use dsp::tape_effects::{read, saturate, Echo, Ensemble, Phaser};
use dsp::RENDER_QUANTUM;
use math::random::Mulberry32;
use dsp::toy_tones::KNOBS;
use crate::game::STEPS;

#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub enum Kind {#[default] Off, Cave, PingPong, Carousel, Tape, Stutter}

impl Kind {
    pub fn from_index(index: i32) -> Self {
        match index {1 => Self::Cave, 2 => Self::PingPong, 3 => Self::Carousel, 4 => Self::Tape, 5 => Self::Stutter, _ => Self::Off}
    }
}

// room for the quarter the stutter repeats, down to 30 bpm
const MEMORY: usize = 1 << 17;
/// Parts of a quarter the stutter repeats.
const PARTS: [f32; 5] = [0.5, 1.0 / 3.0, 0.25, 0.125, 0.0625];

pub struct Effect {
    pub kind: Kind,
    pub knobs: [f32; KNOBS],
    hall: DattorroReverbDsp,
    echo: Echo,
    ensemble: Ensemble,
    phaser: Phaser,
    lines: [[f32; MEMORY]; 2],
    position: usize,
    phase: f64,
    low: [f32; 2],
    // of the stutter: samples since its quarter began, whether it repeats it, and a held sample
    since: usize,
    repeats: bool,
    last_quarter: f64,
    held: [f32; 2],
    count: f32,
    random: Mulberry32
}

impl Effect {
    pub fn init(&mut self, sample_rate: f32) {
        self.hall.init(sample_rate);
        self.hall.set_pre_delay_ms(12.0);
    }

    pub fn clear(&mut self) {
        self.hall.reset();
        self.echo.clear();
        self.ensemble.clear();
        self.phaser.clear();
        for line in self.lines.iter_mut() {line.fill(0.0);}
        self.low = [0.0; 2];
        self.repeats = false;
    }

    /// At most `RENDER_QUANTUM` samples in place, `quarter` is where the song or the own clock is.
    pub fn process(&mut self, left: &mut [f32], right: &mut [f32], quarter: f64, bpm: f32, sample_rate: f32) {
        let [first, second, third, amount] = self.knobs;
        let quarter_samples = 60.0 / bpm.max(1.0) * sample_rate;
        match self.kind {
            Kind::Off => {}
            Kind::Cave => {
                self.hall.set_decay(0.3 + first * 0.68);
                self.hall.set_damping(second * 0.8);
                self.hall.set_excursion_depth(third);
                self.reverb(left, right, amount * 1.7, 1.0 - amount * 0.5);
            }
            Kind::PingPong => {
                let delay = STEPS[((first * STEPS.len() as f32) as usize).min(STEPS.len() - 1)] * quarter_samples;
                self.echo.process(left, right, amount, delay, second * 0.95, sample_rate);
                if third > 0.0 {
                    self.hall.set_decay(0.7);
                    self.hall.set_damping(0.3);
                    self.hall.set_excursion_depth(0.3);
                    self.reverb(left, right, third, 1.0 - third * 0.3);
                }
            }
            Kind::Carousel => {
                let rate = 0.08 * libm::exp2f(first * 6.0);
                self.ensemble.process(left, right, amount, 0.2 + first * 1.2, sample_rate);
                self.phaser.process(left, right, second, rate * 0.5, sample_rate);
                for (left, right) in left.iter_mut().zip(right.iter_mut()) {
                    self.phase = (self.phase + (rate / sample_rate) as f64) % 1.0;
                    // further away on the other side
                    let side = fast_sin_tau(self.phase) as f32 * third;
                    *left *= 1.0 - (side * 0.8).max(0.0);
                    *right *= 1.0 + (side * 0.8).min(0.0);
                }
            }
            Kind::Tape => {
                let rate = 0.4 + second * second * 7.0;
                let depth = first * first * 0.0035 / libm::sqrtf(rate) * sample_rate;
                let dark = 1.0 - libm::expf(-core::f32::consts::TAU * 14_000.0 * libm::exp2f(-third * 4.5) / sample_rate);
                let drive = 1.0 + amount * amount * 7.0;
                let gain = 1.0 / libm::powf(drive, 0.6);
                for (left, right) in left.iter_mut().zip(right.iter_mut()) {
                    self.phase = (self.phase + (rate / sample_rate) as f64) % 1000.0;
                    let bend = fast_sin_tau(self.phase % 1.0) as f32 + fast_sin_tau(self.phase * 0.37 % 1.0) as f32 * 0.6;
                    let delay = depth * (1.7 + bend) + 2.0;
                    for (side, sample) in [left, right].into_iter().enumerate() {
                        self.lines[side][self.position] = *sample;
                        let heard = saturate(read(&self.lines[side], self.position, delay) * drive) * gain;
                        self.low[side] += (heard - self.low[side]) * dark;
                        *sample = self.low[side];
                    }
                    self.position = (self.position + 1) % MEMORY;
                }
            }
            Kind::Stutter => self.stutter(left, right, quarter, quarter_samples)
        }
    }

    fn reverb(&mut self, left: &mut [f32], right: &mut [f32], wet: f32, dry: f32) {
        self.hall.set_wet_gain(wet);
        self.hall.set_dry_gain(dry);
        let frames = left.len();
        let (mut wet_left, mut wet_right) = ([0.0f32; RENDER_QUANTUM], [0.0f32; RENDER_QUANTUM]);
        self.hall.process(left, right, &mut wet_left, &mut wet_right, 0, frames);
        left.copy_from_slice(&wet_left[..frames]);
        right.copy_from_slice(&wet_right[..frames]);
    }

    // some quarters repeat their beginning, slower and rougher when wanted
    fn stutter(&mut self, left: &mut [f32], right: &mut [f32], quarter: f64, quarter_samples: f32) {
        let [length, chance, brake, crumbs] = self.knobs;
        let number = libm::floor(quarter);
        if number != self.last_quarter {
            self.last_quarter = number;
            self.since = 0;
            self.repeats = self.random.uniform() < chance;
        }
        let part = PARTS[((length * PARTS.len() as f32) as usize).min(PARTS.len() - 1)];
        let size = ((quarter_samples * part) as usize).clamp(64, MEMORY / 2);
        let edge = (size / 8).min(96) as f32;
        let clock = libm::exp2f(-crumbs * 5.0);
        for (left, right) in left.iter_mut().zip(right.iter_mut()) {
            for (side, sample) in [left, right].into_iter().enumerate() {
                self.lines[side][self.position] = *sample;
                if self.repeats && self.since >= size {
                    let into = (self.since % size) as f32;
                    let slow = 1.0 - brake * 0.75 * (self.since as f32 / quarter_samples).min(1.0);
                    let back = (self.since as f32 - into * slow).min((MEMORY - 4) as f32);
                    let fade = (into / edge).min((size as f32 - into) / edge).min(1.0);
                    *sample = read(&self.lines[side], self.position, back) * fade;
                }
            }
            self.position = (self.position + 1) % MEMORY;
            self.since += 1;
        }
        if crumbs < 0.01 {return;}
        for (left, right) in left.iter_mut().zip(right.iter_mut()) {
            self.count += clock;
            if self.count >= 1.0 {
                self.count -= 1.0;
                self.held = [*left, *right];
            }
            [*left, *right] = self.held;
        }
    }
}
