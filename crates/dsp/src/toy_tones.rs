//! Small sound machines, each with four knobs from 0 to 1 that make one note.

use crate::fast_math::fast_sin_tau;
use crate::shape_oscillator::{Oscillator, Wave};
use crate::svf::{Svf, SvfCoefficients};
use math::random::Mulberry32;

pub const KNOBS: usize = 4;
const PARTIALS: usize = 16;
const CLOUD: usize = 6;

#[derive(Clone, Copy, PartialEq, Debug, Default)]
pub enum Machine {#[default] String, Star, Cloud, Robot, Console, Bottle, Saw}

impl Machine {
    pub const ALL: [Self; 7] = [Self::String, Self::Star, Self::Cloud, Self::Robot, Self::Console, Self::Bottle, Self::Saw];

    pub fn from_index(index: i32) -> Self {Self::ALL.get(index.max(0) as usize).copied().unwrap_or_default()}

    /// Brings the machines to the same loudness.
    fn level(self) -> f32 {
        match self {
            Self::String => 0.33,
            Self::Star => 0.34,
            Self::Cloud => 0.42,
            Self::Robot => 0.42,
            Self::Console => 0.3,
            Self::Bottle => 0.3,
            Self::Saw => 0.34
        }
    }
}

/// The ratios of the star's second tone, in whole and in odd steps.
pub const RATIOS: [f32; 10] = [0.5, 1.0, 1.41, 2.0, 2.76, 3.0, 3.5, 4.0, 5.4, 7.0];
/// How far the console hops, in semitones.
const HOPS: [[f32; 4]; 4] = [[0.0, 12.0, 0.0, 12.0], [0.0, 7.0, 12.0, 7.0], [0.0, 4.0, 7.0, 12.0], [0.0, 3.0, 7.0, 12.0]];
/// Three resonances of a throat for A, E, I, O and U, with their loudness.
const VOWELS: [[(f32, f32); 3]; 5] = [
    [(800.0, 1.0), (1200.0, 0.55), (2600.0, 0.22)],
    [(420.0, 1.0), (2000.0, 0.4), (2700.0, 0.25)],
    [(290.0, 1.0), (2250.0, 0.32), (3000.0, 0.25)],
    [(450.0, 1.0), (850.0, 0.5), (2600.0, 0.08)],
    [(330.0, 1.0), (700.0, 0.28), (2400.0, 0.05)]
];

#[derive(Clone, Copy, Default)]
struct Partial {sine: f32, cosine: f32, level: f32}

/// What a note of any machine remembers.
#[derive(Clone, Copy, Default)]
pub struct Tone {
    machine: Machine,
    partials: [Partial; PARTIALS],
    oscillators: [Oscillator; CLOUD],
    phases: [f64; 3],
    filters: [Svf; 3],
    random: Mulberry32,
    last: f32,
    held: f32,
    count: f32,
    age: f32
}

impl Tone {
    pub fn new(machine: Machine, seed: u32, knobs: &[f32; KNOBS]) -> Self {
        let mut random = Mulberry32::new(seed.wrapping_mul(7919));
        let oscillators = core::array::from_fn(|_| Oscillator::new(if machine == Machine::Cloud {random.uniform().min(0.999)} else {0.0}));
        let mut tone = Self {machine, oscillators, random, ..Self::default()};
        if machine == Machine::String {
            let place = 0.5 - knobs[1] * 0.45;
            for (index, partial) in tone.partials.iter_mut().enumerate() {
                let number = (index + 1) as f32;
                let tilt = libm::powf(number, -(2.4 - knobs[0] * 2.0));
                *partial = Partial {sine: 0.0, cosine: 1.0, level: libm::sinf(core::f32::consts::PI * number * place) * tilt};
            }
            // as loud wherever it is plucked
            let sum = tone.partials.iter().map(|partial| partial.level * partial.level).sum::<f32>();
            let gain = 1.0 / libm::sqrtf(sum.max(1.0e-6));
            for partial in tone.partials.iter_mut() {partial.level *= gain;}
        }
        tone
    }

    /// Adds a few samples of a note at `frequency`, `levels` is where its loudness begins and ends.
    pub fn render(&mut self, frequency: f32, knobs: &[f32; KNOBS], sample_rate: f32, levels: [f32; 2], left: &mut [f32], right: &mut [f32]) {
        let frames = left.len();
        let gain = self.machine.level();
        let step = (levels[1] - levels[0]) / frames as f32;
        let mut level = levels[0];
        let mut both = |index: usize, value: f32| {
            level += step;
            left[index] += value * level * gain;
            right[index] += value * level * gain;
        };
        match self.machine {
            Machine::String => {
                let mut sum = [0.0f32; 64];
                self.string(frequency, knobs, sample_rate, &mut sum[..frames]);
                for (index, value) in sum[..frames].iter().enumerate() {both(index, *value);}
            }
            Machine::Star => {
                let ratio = RATIOS[(knobs[0] * RATIOS.len() as f32) as usize % RATIOS.len()];
                // it fades to a clear tone, or stays
                let fade = if knobs[2] > 0.98 {1.0} else {libm::expf(-self.age / (0.04 * libm::exp2f(knobs[2] * 7.0)))};
                let room = (sample_rate * 0.4 / (frequency * (ratio + 1.0)) - 1.0).clamp(0.0, 1.0);
                let depth = knobs[1] * knobs[1] * 1.6 * fade * room;
                let steps = [(frequency / sample_rate) as f64, (frequency * ratio / sample_rate) as f64];
                for index in 0..frames {
                    let bend = fast_sin_tau(self.phases[1] + (self.last * knobs[3] * 0.22) as f64) as f32;
                    self.last = (self.last + bend) * 0.5;
                    let value = fast_sin_tau(self.phases[0] + (bend * depth) as f64) as f32;
                    for (phase, step) in self.phases.iter_mut().zip(steps) {*phase = (*phase + step) % 1.0;}
                    both(index, value);
                }
            }
            Machine::Cloud => self.cloud(frequency, knobs, sample_rate, [levels[0] * gain, step * gain], left, right),
            Machine::Robot => {
                let talk = libm::sinf(self.age * (2.0 + knobs[3] * 9.0)) * knobs[3] * 0.5;
                let place = (knobs[0] + talk).clamp(0.0, 1.0) * (VOWELS.len() - 1) as f32;
                let vowel = (place as usize).min(VOWELS.len() - 2);
                let (part, size) = (place - vowel as f32, libm::exp2f(0.75 - knobs[1] * 1.4));
                let throat: [(SvfCoefficients, f32); 3] = core::array::from_fn(|index| {
                    let ((low, soft), (high, loud)) = (VOWELS[vowel][index], VOWELS[vowel + 1][index]);
                    let center = low * libm::powf(high / low, part) * size;
                    (SvfCoefficients::new(center.min(sample_rate * 0.4), 7.0, sample_rate), soft + (loud - soft) * part)
                });
                let shake = 1.0 + (self.random.uniform() - 0.5) * knobs[2] * 0.06;
                let increment = (frequency * shake / sample_rate).min(0.4);
                for index in 0..frames {
                    let (tone, _) = self.oscillators[0].next(increment, &Wave::SAW, None);
                    let air = (self.random.uniform() * 2.0 - 1.0) * knobs[2];
                    let source = tone * (1.0 - knobs[2] * 0.6) + air * 0.8;
                    let sum = self.filters.iter_mut().zip(&throat).map(|(filter, (setting, loud))| filter.process(source, setting).band * loud).sum::<f32>();
                    both(index, sum + source * 0.04);
                }
            }
            Machine::Console => {
                let speed = if knobs[2] < 0.04 {0.0} else {6.0 + (knobs[2] * 8.0 % 2.0) * 12.0};
                let hop = HOPS[((knobs[2] * 4.0) as usize).min(3)][(self.age * speed) as usize % 4];
                let slide = knobs[3] * 24.0 * libm::expf(-self.age * 14.0);
                let increment = (frequency * libm::exp2f((hop + slide) / 12.0) / sample_rate).min(0.4);
                let wave = Wave {width: 0.5 - knobs[0] * 0.43, ..Wave::SQUARE};
                let clock = libm::exp2f(-knobs[1] * 4.5);
                let steps = libm::exp2f(8.0 - knobs[1] * 5.0);
                for index in 0..frames {
                    let (value, _) = self.oscillators[0].next(increment, &wave, None);
                    self.count += clock;
                    if self.count >= 1.0 {
                        self.count -= 1.0;
                        self.held = if knobs[1] < 0.01 {value} else {libm::roundf(value * steps) / steps};
                    }
                    both(index, self.held);
                }
            }
            Machine::Bottle => {
                let flutter = libm::sinf(self.age * 34.0) * knobs[2] * (self.age * 2.0).min(1.0);
                let blow = knobs[1] * 2.0;
                // the breath jumps to the next tone of the bottle
                let loud: [f32; 3] = core::array::from_fn(|index| (1.0 - (blow - index as f32).abs()).max(if index == 0 {0.25} else {0.06}));
                let steps: [f64; 3] = core::array::from_fn(|index| (frequency * (1.0 + flutter * 0.006) * [1.0, 2.0, 3.0][index] / sample_rate) as f64);
                let strongest = [1.0, 2.0, 3.0][(blow + 0.5) as usize % 3];
                let setting = SvfCoefficients::new((frequency * strongest).min(sample_rate * 0.4), 2.0 + (1.0 - knobs[3]) * 26.0, sample_rate);
                let shake = 1.0 + flutter * 0.35;
                // the first moment is mostly air
                let chiff = 1.0 + 2.5 * libm::expf(-self.age * 22.0);
                for index in 0..frames {
                    let air = self.filters[0].process(self.random.uniform() * 2.0 - 1.0, &setting).band;
                    let mut value = air * knobs[0] * chiff * 1.1;
                    for (index, phase) in self.phases.iter_mut().enumerate() {
                        if frequency * (index + 1) as f32 * 2.2 < sample_rate {value += fast_sin_tau(*phase) as f32 * loud[index];}
                        *phase = (*phase + steps[index]) % 1.0;
                    }
                    both(index, value * shake);
                }
            }
            Machine::Saw => {
                // the filter bites open and closes again
                let bite = libm::expf(-self.age * 9.0) * knobs[1] * 5.0;
                let cutoff = 70.0 * libm::exp2f(knobs[0] * 7.0 + bite) + frequency * 0.5;
                let setting = SvfCoefficients::new(cutoff.min(sample_rate * 0.4), 0.7 + knobs[2] * knobs[2] * 9.0, sample_rate);
                let increment = (frequency / sample_rate).min(0.4);
                let apart = 1.0 + knobs[3] * 0.012;
                for index in 0..frames {
                    let (first, _) = self.oscillators[0].next(increment, &Wave::SAW, None);
                    let (second, _) = self.oscillators[1].next(increment * apart, &Wave::SAW, None);
                    let (low, _) = self.oscillators[2].next(increment * 0.5, &Wave::SQUARE, None);
                    let sum = first * 0.6 + second * 0.45 + low * 0.35;
                    let value = self.filters[0].process(sum, &setting).low;
                    both(index, self.filters[1].process(value, &setting).low);
                }
            }
        }
        self.age += frames as f32 / sample_rate;
    }

    // a sum of dying partials, as long as the string is struck where they are not still
    fn string(&mut self, frequency: f32, knobs: &[f32; KNOBS], sample_rate: f32, output: &mut [f32]) {
        let stiff = knobs[2] * knobs[2] * 0.08;
        let long = 0.12 * libm::exp2f(knobs[3] * 6.0) * libm::powf(220.0 / frequency, 0.35);
        for (index, partial) in self.partials.iter_mut().enumerate() {
            let number = (index + 1) as f32;
            let hertz = frequency * number * libm::sqrtf(1.0 + stiff * number * number) / libm::sqrtf(1.0 + stiff);
            if hertz > sample_rate * 0.45 {break;}
            let fall = 1.0 - (1.0 + index as f32 * (0.55 - knobs[0] * 0.45)) / (long * sample_rate);
            let turn = (hertz / sample_rate) as f64;
            let (sine, cosine) = (fast_sin_tau(turn) as f32 * fall, fast_sin_tau(turn + 0.25) as f32 * fall);
            for output in output.iter_mut() {
                (partial.sine, partial.cosine) = (partial.sine * cosine + partial.cosine * sine, partial.cosine * cosine - partial.sine * sine);
                *output += partial.sine * partial.level;
            }
        }
    }

    // soft tones that never meet, spread from side to side
    fn cloud(&mut self, frequency: f32, knobs: &[f32; KNOBS], sample_rate: f32, [level, step]: [f32; 2], left: &mut [f32], right: &mut [f32]) {
        const SPREAD: [f32; CLOUD] = [-1.0, 0.86, -0.52, 0.41, -0.19, 0.13];
        const HEIGHT: [f32; CLOUD] = [0.0, 0.0, 1.0, 1.0, 1.585, 2.0];
        let wave = Wave::from_shape(knobs[0] * 0.4);
        for (index, oscillator) in self.oscillators.iter_mut().enumerate() {
            let wander = libm::sinf(self.age * (0.7 + index as f32 * 0.23) + index as f32) * 0.3;
            let cents = (SPREAD[index] + wander) * (1.0 + knobs[1] * knobs[1] * 38.0);
            let high = HEIGHT[index] > 0.0;
            let loud = if high {knobs[2] * (0.9 - HEIGHT[index] * 0.2)} else {0.62};
            // what is not high fills the bottom
            let octaves = if high && knobs[2] < 0.02 {continue} else {HEIGHT[index]};
            let increment = (frequency * libm::exp2f(octaves + cents / 1200.0) / sample_rate).min(0.4);
            let side = SPREAD[index] * (0.4 + knobs[1] * 0.6);
            let (gain_left, gain_right) = (loud * libm::sqrtf(1.0 - side), loud * libm::sqrtf(1.0 + side));
            let mut level = level;
            for (left, right) in left.iter_mut().zip(right.iter_mut()) {
                let (value, _) = oscillator.next(increment, &wave, None);
                level += step;
                *left += value * level * gain_left;
                *right += value * level * gain_right;
            }
        }
        if knobs[3] < 0.01 {return;}
        let setting = SvfCoefficients::new((frequency * 4.0).clamp(400.0, 9000.0), 1.4, sample_rate);
        let mut level = level;
        for (left, right) in left.iter_mut().zip(right.iter_mut()) {
            level += step;
            *left += self.filters[0].process(self.random.uniform() * 2.0 - 1.0, &setting).band * level * knobs[3] * 1.1;
            *right += self.filters[1].process(self.random.uniform() * 2.0 - 1.0, &setting).band * level * knobs[3] * 1.1;
        }
    }
}
