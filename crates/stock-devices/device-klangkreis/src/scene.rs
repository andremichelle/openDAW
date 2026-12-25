//! What pours, rolls, tinkles and beats: a rain stick, an ocean drum, chimes in the wind and a frame drum.

use core::f32::consts::TAU;
use math::random::Mulberry32;
use crate::body::Params;

const GRAINS: usize = 64;
const SILENCE: f32 = 1.0e-5;
/// The tubes of the chimes above the lowest, a pure pentatonic scale.
const TUBES: [f32; 8] = [1.0, 9.0 / 8.0, 5.0 / 4.0, 3.0 / 2.0, 5.0 / 3.0, 2.0, 9.0 / 4.0, 5.0 / 2.0];
/// The tones of a round skin: ratio, strength.
const SKIN: [(f32, f32); 7] = [(1.0, 1.0), (1.594, 0.42), (2.136, 0.26), (2.296, 0.16), (2.653, 0.12), (2.918, 0.08), (3.6, 0.05)];

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {Rain, Ocean, Chimes, Drum}

/// A short ringing tone.
#[derive(Clone, Copy)]
struct Grain {
    real: f32,
    imaginary: f32,
    turn_real: f32,
    turn_imaginary: f32,
    left: f32,
    right: f32
}

const REST: Grain = Grain {real: 0.0, imaginary: 0.0, turn_real: 0.0, turn_imaginary: 0.0, left: 0.0, right: 0.0};

/// How it is moved right now.
#[derive(Clone, Copy)]
pub struct Motion {
    /// 0 at rest to 1
    pub speed: f32,
    /// set while no finger is on it, its beat stays the same while it breathes
    pub steady: Option<f32>
}

#[derive(Clone, Copy)]
pub struct Scene {
    kind: Kind,
    frequency: f32,
    panning: f32,
    params: Params,
    sample_rate: f32,
    noise: Mulberry32,
    grains: [Grain; GRAINS],
    // what a strike still pours
    pour: f32,
    // how much moves inside, it follows the hand slowly
    flow: f32,
    // of the long swells of the ocean
    phase: f32,
    // seconds until the next tube or beat
    wait: f32,
    // tubes a strike still runs over
    run: u32,
    velocity: f32,
    tube: i32,
    step: i32,
    accent: bool,
    thump: f32,
    low: [[f32; 3]; 2],
    // what lies below the short clicks
    dull: [f32; 2],
    damped: bool
}

impl Scene {
    pub fn init(&mut self, kind: Kind, frequency: f32, panning: f32, sample_rate: f32) {
        self.kind = kind;
        self.frequency = frequency;
        self.panning = panning;
        self.sample_rate = sample_rate;
        self.params = Params::default();
        self.noise = Mulberry32::new(frequency as u32);
        self.step = 1;
        self.tube = 0;
        self.phase = 0.0;
        self.silence();
    }

    pub fn silence(&mut self) {
        self.grains = [REST; GRAINS];
        self.pour = 0.0;
        self.flow = 0.0;
        self.wait = 0.0;
        self.run = 0;
        self.thump = 0.0;
        self.low = [[0.0; 3]; 2];
        self.dull = [0.0; 2];
        self.damped = false;
        self.accent = false;
    }

    pub fn set_params(&mut self, params: Params) {self.params = params;}

    pub fn damp(&mut self) {
        self.damped = true;
        self.pour = 0.0;
        self.run = 0;
    }

    pub fn is_silent(&self) -> bool {self.run == 0 && self.pour < 0.001 && self.loudness() < SILENCE}

    pub fn loudness(&self) -> f32 {
        let ringing: f32 = self.grains.iter().map(|grain| grain.real.abs().max(grain.imaginary.abs())).sum();
        match self.kind {
            Kind::Rain | Kind::Ocean => if self.flow < 0.002 {ringing} else {ringing + self.flow * 0.2},
            Kind::Chimes | Kind::Drum => ringing + self.thump
        }
    }

    /// Turns the stick, tilts the drum of beads, brushes along the tubes or hits the skin.
    pub fn strike(&mut self, velocity: f32) {
        self.damped = false;
        match self.kind {
            Kind::Rain | Kind::Ocean => self.pour = self.pour.max(velocity),
            Kind::Chimes => {
                self.run = 1 + (velocity * 7.0) as u32;
                self.velocity = velocity;
                self.wait = 0.0;
                self.step = if self.tube > 3 {-1} else {1};
            }
            Kind::Drum => self.beat(velocity)
        }
    }

    fn base(&self) -> f32 {self.frequency * libm::exp2f(self.params.transpose / 12.0)}

    fn ring(&self) -> f32 {libm::powf(3.0, self.params.decay * 2.0 - 1.0)}

    // `seconds` until it has fallen by 60 dB, the quietest makes room
    fn add(&mut self, frequency: f32, level: f32, seconds: f32, panning: f32) {
        if frequency > self.sample_rate * 0.45 {return;}
        let size = |grain: &Grain| grain.real * grain.real + grain.imaginary * grain.imaginary;
        let mut chosen = 0;
        for index in 1..GRAINS {if size(&self.grains[index]) < size(&self.grains[chosen]) {chosen = index;}}
        let fall = libm::powf(0.001, 1.0 / (seconds * self.sample_rate));
        let angle = TAU * frequency / self.sample_rate;
        let place = panning.clamp(-1.0, 1.0) * 0.5 + 0.5;
        self.grains[chosen] = Grain {
            real: level, imaginary: 0.0,
            turn_real: libm::cosf(angle) * fall, turn_imaginary: libm::sinf(angle) * fall,
            left: libm::sqrtf(1.0 - place), right: libm::sqrtf(place)
        };
    }

    fn beat(&mut self, velocity: f32) {
        let hardness = self.params.mallet * 0.7 + velocity * 0.3;
        let base = self.base();
        for (ratio, strength) in SKIN {
            let soft = libm::expf(-(ratio - 1.0) * 1.6 * (1.0 - hardness));
            self.add(base * ratio, strength * soft * velocity * 0.72, 1.5 * self.ring() / ratio, self.panning + (ratio - 1.0) * 0.12);
        }
        self.thump = self.thump.max(velocity * (0.15 + hardness * 0.5));
    }

    fn tinkle(&mut self, velocity: f32) {
        let ratio = TUBES[self.tube as usize];
        let frequency = self.base() * ratio;
        let panning = self.panning + (self.tube as f32 / 7.0 - 0.5) * 0.7;
        let level = velocity * 0.13 / libm::sqrtf(ratio);
        self.add(frequency, level, 6.5 * self.ring() / ratio, panning);
        self.add(frequency * 1.0012, level * 0.5, 5.0 * self.ring() / ratio, panning);
        self.add(frequency * 2.76, level * 0.16 * (0.3 + self.params.mallet), 0.7, panning);
    }

    // what happens within the next `seconds`
    fn advance(&mut self, motion: Motion, seconds: f32) {
        let Motion {speed, steady} = motion;
        match self.kind {
            Kind::Rain | Kind::Ocean => {
                let long = if self.kind == Kind::Rain {2.2} else {5.0};
                self.pour *= libm::expf(-seconds / (long * libm::sqrtf(self.ring())));
                if self.pour < 0.02 {self.pour = 0.0;}
                let target = speed.max(self.pour);
                let rise = if self.kind == Kind::Rain {0.35} else {0.8} / libm::sqrtf(self.params.swell).max(0.3);
                let time = if self.damped {0.08} else if target > self.flow {rise} else {0.7};
                self.flow += (target - self.flow) * (seconds / time).min(1.0);
                if self.flow < 0.001 && target == 0.0 {self.flow = 0.0;}
                self.phase += TAU * seconds / 7.3;
                if self.phase > TAU {self.phase -= TAU;}
                let (often, lowest, octaves, loud) = if self.kind == Kind::Rain {(420.0, 0.55, 2.0, 0.13)} else {(90.0, 0.5, 1.2, 0.03)};
                if self.noise.uniform() < self.flow * often * seconds {
                    let size = self.noise.uniform();
                    let frequency = self.base() * (0.75 + self.params.mallet * 0.6) * lowest * libm::exp2f(self.noise.uniform() * octaves);
                    let (time, panning) = (0.006 + 0.022 * self.noise.uniform(), self.panning + (self.noise.uniform() - 0.5) * 1.5);
                    self.add(frequency, (0.12 + size * size * size) * loud * (0.5 + self.flow * 0.5), time, panning);
                }
            }
            Kind::Chimes => {
                self.wait -= seconds;
                if self.wait > 0.0 {return;}
                if self.run > 0 {
                    self.run -= 1;
                    let velocity = self.velocity * (0.7 + 0.3 * self.noise.uniform());
                    self.tinkle(velocity);
                    self.tube += self.step;
                    if self.tube < 0 || self.tube > 7 {self.step = -self.step; self.tube = self.tube.clamp(0, 7);}
                    self.wait = 0.07 + 0.08 * self.noise.uniform();
                } else if speed > 0.0 {
                    // the wind takes one next to the last, sometimes another
                    self.tube = (self.tube + (self.noise.uniform() * 5.0) as i32 - 2).rem_euclid(8);
                    let velocity = speed * (0.25 + 0.6 * self.noise.uniform());
                    self.tinkle(velocity);
                    let pause = -libm::logf(1.0 - self.noise.uniform() * 0.98);
                    self.wait = (0.12 + pause * 0.9) / (0.4 + speed * 2.6);
                } else {
                    self.wait = 0.0;
                }
            }
            Kind::Drum => {
                if speed == 0.0 {self.wait = 0.0; self.accent = false; return;}
                self.wait -= seconds;
                if self.wait > 0.0 {return;}
                if let Some(strength) = steady {
                    self.accent = !self.accent;
                    self.beat(speed * if self.accent {0.85} else {0.5});
                    self.wait += 60.0 / (44.0 + strength * 50.0);
                } else {
                    // fingers rolling on the skin
                    let velocity = speed * (0.12 + 0.12 * self.noise.uniform());
                    self.beat(velocity);
                    self.wait = 0.07 + 0.05 * self.noise.uniform();
                }
            }
        }
    }

    /// Adds a few samples to `left` and `right`.
    pub fn process(&mut self, motion: Motion, gain: f32, left: &mut [f32], right: &mut [f32]) {
        if motion.speed > 0.0 {self.damped = false;}
        let seconds = left.len() as f32 / self.sample_rate;
        self.advance(motion, seconds);
        if self.damped {
            let fall = libm::expf(-seconds / 0.07);
            for grain in self.grains.iter_mut() {grain.real *= fall; grain.imaginary *= fall;}
            self.thump *= fall;
        }
        let swell = 0.7 - 0.3 * libm::cosf(self.phase);
        let (bed, cutoff) = match self.kind {
            Kind::Rain => (self.flow * self.flow * 0.045, 4200.0),
            Kind::Ocean => (self.flow * swell * 0.9, 180.0 + 1900.0 * libm::powf(self.flow * swell, 1.6)),
            Kind::Chimes => (0.0, 1000.0),
            Kind::Drum => (self.thump * 2.0, 420.0)
        };
        let smooth = 1.0 - libm::expf(-TAU * cutoff * libm::exp2f(self.params.transpose / 12.0) / self.sample_rate);
        let floor = 1.0 - libm::expf(-TAU * if self.kind == Kind::Rain {900.0} else {70.0} / self.sample_rate);
        let pours = matches!(self.kind, Kind::Rain | Kind::Ocean);
        let edge = 1.0 - libm::expf(-TAU * 700.0 / self.sample_rate);
        let thump_fall = libm::expf(-1.0 / (0.02 * self.sample_rate));
        let mut noise = [0.0f32; 2];
        let mut level = 1.0;
        for (left, right) in left.iter_mut().zip(right.iter_mut()) {
            let (mut sum_left, mut sum_right) = (0.0, 0.0);
            for grain in self.grains.iter_mut() {
                if grain.turn_real == 0.0 && grain.turn_imaginary == 0.0 {continue;}
                let real = grain.real * grain.turn_real - grain.imaginary * grain.turn_imaginary;
                grain.imaginary = grain.real * grain.turn_imaginary + grain.imaginary * grain.turn_real;
                grain.real = real;
                sum_left += grain.imaginary * grain.left;
                sum_right += grain.imaginary * grain.right;
            }
            if pours {
                self.dull[0] += (sum_left - self.dull[0]) * edge;
                self.dull[1] += (sum_right - self.dull[1]) * edge;
                sum_left -= self.dull[0];
                sum_right -= self.dull[1];
            }
            if bed > SILENCE {
                for (noise, [first, second, below]) in noise.iter_mut().zip(self.low.iter_mut()) {
                    *first += (self.noise.uniform() * 2.0 - 1.0 - *first) * smooth;
                    *second += (*first - *second) * smooth;
                    *below += (*second - *below) * floor;
                    *noise = (*second - *below) * bed * level;
                }
                sum_left += noise[0];
                sum_right += noise[1];
                if self.kind == Kind::Drum {level *= thump_fall;}
            }
            *left += sum_left * gain;
            *right += sum_right * gain;
        }
        self.thump *= level;
        if self.thump < SILENCE {self.thump = 0.0;}
        for grain in self.grains.iter_mut() {
            if grain.real.abs() + grain.imaginary.abs() < SILENCE {*grain = REST;}
        }
    }
}
