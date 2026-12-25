//! One tone of tuned steel: an octave and a twelfth ring in it, a finger decides how much of them is heard.

use core::f32::consts::TAU;
use math::random::Mulberry32;

/// Samples between two updates of the levels.
pub const CONTROL: usize = 32;
/// Every partial rings twice, a little apart, so it shimmers.
const PARTIALS: usize = 12;
const SILENCE: f32 = 1.0e-5;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {Pan, Tongue}

#[derive(Clone, Copy)]
struct Partial {
    ratio: f32,
    strike: f32,
    // in parts of the lowest one
    ring: f32,
    // seconds a strike needs to reach it
    bloom: f32
}

// hammered so that the octave and the twelfth sound along, the steel around them adds a short metallic edge
const PAN: [Partial; PARTIALS / 2] = [
    Partial {ratio: 1.0, strike: 1.0, ring: 1.0, bloom: 0.0035},
    Partial {ratio: 2.0, strike: 0.72, ring: 0.8, bloom: 0.007},
    Partial {ratio: 3.0, strike: 0.3, ring: 0.46, bloom: 0.004},
    Partial {ratio: 4.03, strike: 0.075, ring: 0.26, bloom: 0.002},
    Partial {ratio: 5.42, strike: 0.075, ring: 0.09, bloom: 0.001},
    Partial {ratio: 7.31, strike: 0.055, ring: 0.045, bloom: 0.0008}
];
// a cut tongue swings mostly by itself, round and longer
const TONGUE: [Partial; PARTIALS / 2] = [
    Partial {ratio: 1.0, strike: 1.15, ring: 1.35, bloom: 0.006},
    Partial {ratio: 2.0, strike: 0.13, ring: 0.8, bloom: 0.006},
    Partial {ratio: 3.0, strike: 0.05, ring: 0.5, bloom: 0.004},
    Partial {ratio: 4.8, strike: 0.03, ring: 0.16, bloom: 0.002},
    Partial {ratio: 6.27, strike: 0.075, ring: 0.075, bloom: 0.001},
    Partial {ratio: 9.4, strike: 0.02, ring: 0.03, bloom: 0.0008}
];

#[derive(Clone, Copy)]
pub struct Params {
    pub kind: Kind,
    /// from a soft finger tip to a hard mallet
    pub touch: f32,
    pub ring: f32,
    pub shimmer: f32
}

#[derive(Clone, Copy)]
pub struct Tone {
    frequency: f32,
    panning: f32,
    params: Params,
    sample_rate: f32,
    real: [f32; PARTIALS],
    imaginary: [f32; PARTIALS],
    turn_real: [f32; PARTIALS],
    turn_imaginary: [f32; PARTIALS],
    left: [f32; PARTIALS],
    right: [f32; PARTIALS],
    fall: [f32; PARTIALS],
    // the level of each partial and what a strike still adds to it
    level: [f32; PARTIALS],
    pending: [f32; PARTIALS],
    // the finger tip itself
    tap: f32,
    tap_low: f32,
    noise: Mulberry32
}

impl Tone {
    pub fn init(&mut self, seed: u32, params: Params, sample_rate: f32) {
        self.sample_rate = sample_rate;
        self.params = params;
        self.noise = Mulberry32::new(seed);
        self.silence();
        self.set_pitch(220.0, 0.0);
    }

    pub fn silence(&mut self) {
        self.real = [0.0; PARTIALS];
        self.imaginary = [0.0; PARTIALS];
        self.level = [0.0; PARTIALS];
        self.pending = [0.0; PARTIALS];
        self.tap = 0.0;
        self.tap_low = 0.0;
    }

    pub fn set_params(&mut self, params: Params) {
        self.params = params;
        self.tune();
    }

    pub fn set_pitch(&mut self, frequency: f32, panning: f32) {
        self.frequency = frequency;
        self.panning = panning;
        self.tune();
    }

    fn partial(&self, index: usize) -> Partial {
        match self.params.kind {Kind::Pan => PAN[index / 2], Kind::Tongue => TONGUE[index / 2]}
    }

    fn tune(&mut self) {
        // small fields stop earlier than large ones
        let ring = 7.0 * libm::powf(220.0 / self.frequency.max(20.0), 0.45) * libm::powf(4.0, self.params.ring * 2.0 - 1.0);
        for index in 0..PARTIALS {
            let partial = self.partial(index);
            let side = if index % 2 == 0 {-1.0} else {1.0};
            let swing = side * self.params.shimmer * (0.45 + 0.35 * (index / 2) as f32);
            let frequency = self.frequency * partial.ratio + swing;
            let gain = if frequency < self.sample_rate * 0.45 {1.0} else {0.0};
            let angle = TAU * frequency / self.sample_rate;
            self.turn_real[index] = libm::cosf(angle);
            self.turn_imaginary[index] = libm::sinf(angle);
            self.fall[index] = libm::logf(0.001) / (ring * partial.ring * self.sample_rate);
            let place = (self.panning + side * 0.22).clamp(-1.0, 1.0) * 0.5 + 0.5;
            self.left[index] = libm::sqrtf(1.0 - place) * gain;
            self.right[index] = libm::sqrtf(place) * gain;
        }
    }

    /// `velocity` from 0 to 1, harder ones are brighter as well.
    pub fn strike(&mut self, velocity: f32) {
        let hardness = (self.params.touch * 0.75 + velocity * 0.25).clamp(0.0, 1.0);
        let soft = 1.0 - hardness;
        for index in 0..PARTIALS {
            let partial = self.partial(index);
            // the first of a pair is a little stronger, so its beat never falls silent
            let share = if index % 2 == 0 {0.58} else {0.42};
            self.pending[index] += partial.strike * share * velocity * libm::expf(-(partial.ratio - 1.0) * soft * soft * 0.75) * 0.38;
        }
        self.tap = velocity * (0.02 + 0.11 * hardness * hardness);
    }

    /// What another tone passes on through the steel, without a finger.
    pub fn answer(&mut self, amount: f32) {
        for index in 0..PARTIALS / 2 {self.pending[index] += self.partial(index).strike * amount * 0.17;}
    }

    pub fn loudness(&self) -> f32 {self.level.iter().sum()}

    pub fn is_silent(&self) -> bool {self.tap < SILENCE && self.loudness() == 0.0 && self.pending.iter().all(|pending| *pending < SILENCE)}

    // the gain per sample that takes a partial through the next samples
    fn advance(&mut self, index: usize, frames: usize) -> f32 {
        let level = self.level[index];
        let mut next = level * libm::expf(self.fall[index] * frames as f32);
        let pending = self.pending[index];
        if pending > SILENCE {
            let share = 1.0 - libm::expf(-(frames as f32) / (self.partial(index).bloom * self.sample_rate));
            next += pending * share;
            self.pending[index] = pending * (1.0 - share);
        } else {
            self.pending[index] = 0.0;
        }
        if next < SILENCE {
            self.level[index] = 0.0;
            self.real[index] = 0.0;
            self.imaginary[index] = 0.0;
            return 1.0;
        }
        if level == 0.0 {
            self.level[index] = next.min(1.0e-4);
            self.real[index] = self.level[index];
            self.imaginary[index] = 0.0;
        }
        let gain = next / self.level[index];
        self.level[index] = next;
        libm::expf(libm::logf(gain) / frames as f32)
    }

    /// Adds up to `CONTROL` samples to `left` and `right`.
    pub fn process(&mut self, gain: f32, left: &mut [f32], right: &mut [f32]) {
        debug_assert!(left.len() <= CONTROL);
        let mut turn_real = [0.0; PARTIALS];
        let mut turn_imaginary = [0.0; PARTIALS];
        for index in 0..PARTIALS {
            let grow = self.advance(index, left.len());
            turn_real[index] = self.turn_real[index] * grow;
            turn_imaginary[index] = self.turn_imaginary[index] * grow;
        }
        let tap_fall = 1.0 - 190.0 / self.sample_rate;
        for (left, right) in left.iter_mut().zip(right.iter_mut()) {
            let (mut sum_left, mut sum_right) = (0.0, 0.0);
            for index in 0..PARTIALS {
                let real = self.real[index] * turn_real[index] - self.imaginary[index] * turn_imaginary[index];
                let imaginary = self.real[index] * turn_imaginary[index] + self.imaginary[index] * turn_real[index];
                self.real[index] = real;
                self.imaginary[index] = imaginary;
                sum_left += imaginary * self.left[index];
                sum_right += imaginary * self.right[index];
            }
            if self.tap > SILENCE {
                self.tap *= tap_fall;
                self.tap_low += (self.noise.uniform() * 2.0 - 1.0 - self.tap_low) * 0.16;
                sum_left += self.tap_low * self.tap;
                sum_right += self.tap_low * self.tap;
            }
            *left += sum_left * gain;
            *right += sum_right * gain;
        }
        // rounding does not add up over a long tone
        for index in 0..PARTIALS {
            if self.level[index] == 0.0 {continue;}
            self.level[index] = libm::sqrtf(self.real[index] * self.real[index] + self.imaginary[index] * self.imaginary[index]);
        }
    }
}
