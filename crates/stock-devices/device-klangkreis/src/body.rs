//! A ringing body: a bank of partials that a mallet strikes or a stick rubs until it sings.

use core::f32::consts::TAU;
use math::random::Mulberry32;

pub const PARTIALS: usize = 32;
/// Samples between two updates of the levels.
pub const CONTROL: usize = 32;
const SILENCE: f32 = 1.0e-5;
/// Where a partial at rest starts to grow.
const SEED: f32 = 1.0e-4;
/// The slowest swing of the paired partials at full beating, in Hz.
const BEATING: f32 = 4.0;

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {Bowl, Gong, Cymbals}

/// What a kind of body sounds like at its own size.
#[derive(Clone, Copy)]
pub struct Shape {
    pub kind: Kind,
    /// of the lowest partial in Hz
    pub frequency: f32,
    /// seconds until the lowest partial has fallen by 60 dB
    pub ring: f32,
    /// how fast it starts to sing when rubbed, per second
    pub swell: f32,
    pub panning: f32
}

#[derive(Clone, Copy)]
pub struct Params {
    pub transpose: f32,
    pub beating: f32,
    pub decay: f32,
    pub mallet: f32,
    /// how fast it starts to sing, 1 as its shape says
    pub swell: f32
}

impl Default for Params {
    fn default() -> Self {Self {transpose: 0.0, beating: 0.4, decay: 0.5, mallet: 0.4, swell: 1.0}}
}

#[derive(Clone, Copy)]
struct Partial {
    ratio: f32,
    // the half swing of a pair in parts of the beating, the sign tells which of the two
    detune: f32,
    strike: f32,
    rub: f32,
    ring: f32,
    // seconds a strike needs to reach it
    bloom: f32
}

const BOWL: [Partial; 6] = [
    Partial {ratio: 1.0, detune: 0.5, strike: 1.0, rub: 1.0, ring: 1.0, bloom: 0.0},
    Partial {ratio: 2.76, detune: 0.8, strike: 0.75, rub: 0.3, ring: 0.62, bloom: 0.0},
    Partial {ratio: 5.25, detune: 1.15, strike: 0.42, rub: 0.07, ring: 0.36, bloom: 0.0},
    Partial {ratio: 8.35, detune: 1.6, strike: 0.22, rub: 0.02, ring: 0.2, bloom: 0.0},
    Partial {ratio: 12.0, detune: 2.1, strike: 0.12, rub: 0.0, ring: 0.12, bloom: 0.0},
    Partial {ratio: 16.2, detune: 2.7, strike: 0.07, rub: 0.0, ring: 0.07, bloom: 0.0}
];

const CYMBALS: [Partial; 8] = [
    Partial {ratio: 1.0, detune: 2.0, strike: 1.0, rub: 1.0, ring: 1.0, bloom: 0.0},
    Partial {ratio: 1.42, detune: 1.3, strike: 0.12, rub: 0.04, ring: 0.5, bloom: 0.0},
    Partial {ratio: 2.32, detune: 2.6, strike: 0.45, rub: 0.25, ring: 0.6, bloom: 0.0},
    Partial {ratio: 2.67, detune: 1.7, strike: 0.14, rub: 0.05, ring: 0.4, bloom: 0.0},
    Partial {ratio: 3.2, detune: 3.1, strike: 0.26, rub: 0.06, ring: 0.35, bloom: 0.0},
    Partial {ratio: 4.1, detune: 2.2, strike: 0.2, rub: 0.02, ring: 0.25, bloom: 0.0},
    Partial {ratio: 5.4, detune: 3.7, strike: 0.12, rub: 0.0, ring: 0.18, bloom: 0.0},
    Partial {ratio: 6.3, detune: 2.9, strike: 0.08, rub: 0.0, ring: 0.12, bloom: 0.0}
];

// a tuned gong: a deep tone and its octave carry it, a soft shimmer blooms above them after the hit
const GONG: [Partial; 16] = [
    Partial {ratio: 1.0, detune: 0.05, strike: 0.8, rub: 0.9, ring: 1.0, bloom: 0.012},
    Partial {ratio: 1.5, detune: 0.09, strike: 0.16, rub: 0.06, ring: 0.62, bloom: 0.06},
    Partial {ratio: 2.0, detune: 0.07, strike: 1.0, rub: 1.0, ring: 0.9, bloom: 0.015},
    Partial {ratio: 2.51, detune: 0.13, strike: 0.1, rub: 0.03, ring: 0.5, bloom: 0.09},
    Partial {ratio: 3.0, detune: 0.1, strike: 0.5, rub: 0.3, ring: 0.72, bloom: 0.04},
    Partial {ratio: 4.0, detune: 0.14, strike: 0.51, rub: 0.12, ring: 0.56, bloom: 0.09},
    Partial {ratio: 5.02, detune: 0.18, strike: 0.3, rub: 0.04, ring: 0.44, bloom: 0.15},
    Partial {ratio: 6.05, detune: 0.24, strike: 0.195, rub: 0.015, ring: 0.36, bloom: 0.2},
    Partial {ratio: 7.6, detune: 0.33, strike: 0.12, rub: 0.0, ring: 0.28, bloom: 0.27},
    Partial {ratio: 9.1, detune: 0.42, strike: 0.09, rub: 0.0, ring: 0.23, bloom: 0.33},
    Partial {ratio: 11.3, detune: 0.55, strike: 0.06, rub: 0.0, ring: 0.19, bloom: 0.4},
    Partial {ratio: 13.9, detune: 0.7, strike: 0.042, rub: 0.0, ring: 0.16, bloom: 0.46},
    Partial {ratio: 16.8, detune: 0.9, strike: 0.03, rub: 0.0, ring: 0.13, bloom: 0.52},
    Partial {ratio: 20.4, detune: 1.1, strike: 0.019, rub: 0.0, ring: 0.11, bloom: 0.57},
    Partial {ratio: 24.7, detune: 1.3, strike: 0.013, rub: 0.0, ring: 0.09, bloom: 0.62},
    Partial {ratio: 30.0, detune: 1.6, strike: 0.009, rub: 0.0, ring: 0.08, bloom: 0.66}
];

fn partial(kind: Kind, index: usize) -> Partial {
    let paired = |mut partial: Partial| {
        if index % 2 == 1 {partial.detune = -partial.detune;}
        partial
    };
    match kind {
        Kind::Bowl => paired(BOWL[index / 2]),
        Kind::Cymbals => paired(CYMBALS[index / 2]),
        Kind::Gong => paired(GONG[index / 2])
    }
}

const fn count_of(kind: Kind) -> usize {
    match kind {Kind::Bowl => 12, Kind::Cymbals => 16, Kind::Gong => PARTIALS}
}

#[derive(Clone, Copy)]
pub struct Body {
    shape: Shape,
    params: Params,
    sample_rate: f32,
    count: usize,
    real: [f32; PARTIALS],
    imaginary: [f32; PARTIALS],
    turn_real: [f32; PARTIALS],
    turn_imaginary: [f32; PARTIALS],
    left: [f32; PARTIALS],
    right: [f32; PARTIALS],
    // the level of each partial and what a strike still adds to it
    level: [f32; PARTIALS],
    pending: [f32; PARTIALS],
    fall: [f32; PARTIALS],
    knock: f32,
    knock_low: f32,
    noise: Mulberry32,
    damped: bool
}

impl Body {
    pub fn init(&mut self, shape: Shape, sample_rate: f32) {
        self.shape = shape;
        self.sample_rate = sample_rate;
        self.count = count_of(shape.kind);
        self.params = Params::default();
        self.noise = Mulberry32::new(shape.frequency as u32);
        self.silence();
        self.tune();
    }

    pub fn silence(&mut self) {
        self.real = [0.0; PARTIALS];
        self.imaginary = [0.0; PARTIALS];
        self.level = [0.0; PARTIALS];
        self.pending = [0.0; PARTIALS];
        self.knock = 0.0;
        self.knock_low = 0.0;
        self.damped = false;
    }

    pub fn set_params(&mut self, params: Params) {
        self.params = params;
        self.tune();
    }

    pub fn set_frequency(&mut self, frequency: f32) {
        self.shape.frequency = frequency;
        self.tune();
    }

    fn tune(&mut self) {
        let Params {transpose, beating, decay, ..} = self.params;
        let base = self.shape.frequency * libm::exp2f(transpose / 12.0);
        let ring = self.shape.ring * libm::powf(4.0, decay * 2.0 - 1.0);
        for index in 0..self.count {
            let partial = partial(self.shape.kind, index);
            let frequency = base * partial.ratio + partial.detune * beating * BEATING;
            let audible = frequency < self.sample_rate * 0.45;
            let angle = TAU * frequency / self.sample_rate;
            self.turn_real[index] = libm::cosf(angle);
            self.turn_imaginary[index] = libm::sinf(angle);
            self.fall[index] = libm::powf(0.001, CONTROL as f32 / (ring * partial.ring * self.sample_rate));
            // the two of a pair lean to either side, so a beat wanders
            let side = if index % 2 == 0 {-0.3} else {0.3};
            let place = (self.shape.panning + side).clamp(-1.0, 1.0) * 0.5 + 0.5;
            let gain = if audible {1.0} else {0.0};
            self.left[index] = libm::sqrtf(1.0 - place) * gain;
            self.right[index] = libm::sqrtf(place) * gain;
        }
    }

    /// Hits the body with `velocity`.
    pub fn strike(&mut self, velocity: f32) {
        let hardness = self.params.mallet * 0.7 + velocity * 0.3;
        let soft = (1.0 - hardness) * (1.0 - hardness);
        let (slope, gain) = match self.shape.kind {
            Kind::Bowl => (0.55, 0.2),
            Kind::Cymbals => (0.9, 0.12),
            Kind::Gong => (0.1, 0.11)
        };
        for index in 0..self.count {
            let partial = partial(self.shape.kind, index);
            self.pending[index] += partial.strike * libm::expf(-(partial.ratio - 1.0) * slope * soft) * velocity * gain;
        }
        // a gong is hit with a soft beater, without a click
        self.knock = if self.shape.kind == Kind::Gong {0.0} else {velocity * hardness * hardness * 0.12};
        self.damped = false;
    }

    /// A hand on the rim: it falls silent softly.
    pub fn damp(&mut self) {
        self.damped = true;
        self.pending = [0.0; PARTIALS];
    }

    pub fn is_silent(&self) -> bool {
        self.loudness() == 0.0 && self.pending[..self.count].iter().all(|pending| *pending < SILENCE)
    }

    pub fn loudness(&self) -> f32 {self.level[..self.count].iter().sum()}

    // the gain that takes a partial through the next samples
    fn advance(&mut self, index: usize, rub: f32, frames: usize) -> f32 {
        let partial = partial(self.shape.kind, index);
        let share_of_control = frames as f32 / CONTROL as f32;
        let seconds = frames as f32 / self.sample_rate;
        let level = self.level[index];
        let fall = if frames == CONTROL {self.fall[index]} else {libm::powf(self.fall[index], share_of_control)};
        let mut next = level * fall;
        if self.damped {next *= libm::expf(-seconds / 0.07);}
        let pending = self.pending[index];
        if pending > SILENCE {
            let share = if partial.bloom == 0.0 {1.0 - libm::powf(0.6, share_of_control)} else {1.0 - libm::expf(-seconds / partial.bloom)};
            next += pending * share;
            self.pending[index] = pending * (1.0 - share);
        } else {
            self.pending[index] = 0.0;
        }
        if rub > 0.0 && !self.damped {
            let gain = match self.shape.kind {Kind::Bowl => 0.26, Kind::Cymbals => 0.09, Kind::Gong => 0.13};
            // the higher ones only join under a fast stick
            let target = partial.rub * gain * if partial.ratio > 1.5 {rub * rub} else {rub};
            if level < target {
                let seed = level.max(target * 0.02);
                next = next.max(seed + seed * (1.0 - seed / target) * self.shape.swell * self.params.swell * (0.4 + rub) * seconds);
            }
        }
        if next < SILENCE {
            self.level[index] = 0.0;
            self.real[index] = 0.0;
            self.imaginary[index] = 0.0;
            return 1.0;
        }
        if level == 0.0 {
            self.level[index] = next.min(SEED);
            self.real[index] = self.level[index];
            self.imaginary[index] = 0.0;
        }
        let gain = next / self.level[index];
        self.level[index] = next;
        libm::expf(libm::logf(gain) / frames as f32)
    }

    /// Adds up to `CONTROL` samples to `left` and `right`, `rub` is the speed of the stick on the rim.
    pub fn process(&mut self, rub: f32, gain: f32, left: &mut [f32], right: &mut [f32]) {
        if rub > 0.0 {self.damped = false;}
        let count = self.count;
        let mut turn_real = [0.0; PARTIALS];
        let mut turn_imaginary = [0.0; PARTIALS];
        for index in 0..count {
            let grow = self.advance(index, rub, left.len());
            turn_real[index] = self.turn_real[index] * grow;
            turn_imaginary[index] = self.turn_imaginary[index] * grow;
        }
        for (left, right) in left.iter_mut().zip(right.iter_mut()) {
            let (mut sum_left, mut sum_right) = (0.0, 0.0);
            for index in 0..count {
                let real = self.real[index] * turn_real[index] - self.imaginary[index] * turn_imaginary[index];
                let imaginary = self.real[index] * turn_imaginary[index] + self.imaginary[index] * turn_real[index];
                self.real[index] = real;
                self.imaginary[index] = imaginary;
                sum_left += imaginary * self.left[index];
                sum_right += imaginary * self.right[index];
            }
            if self.knock > SILENCE {
                self.knock *= 1.0 - 220.0 / self.sample_rate;
                self.knock_low += (self.noise.uniform() * 2.0 - 1.0 - self.knock_low) * 0.35;
                sum_left += self.knock_low * self.knock;
                sum_right += self.knock_low * self.knock;
            }
            *left += sum_left * gain;
            *right += sum_right * gain;
        }
        // rounding does not add up over a long tone
        for index in 0..count {
            if self.level[index] == 0.0 {continue;}
            let [real, imaginary] = [self.real[index], self.imaginary[index]];
            self.level[index] = libm::sqrtf(real * real + imaginary * imaginary);
        }
    }
}
