use libm::{cosf, expf, fabsf, powf, sinf};

use crate::device::Settings;
use crate::line::{Line, LINE};

pub const JET: i32 = 0;
pub const REED: i32 = 1;
pub const LIPS: i32 = 2;
pub const DOUBLE: i32 = 3;
pub const FREE: i32 = 4;
pub const VESSEL: i32 = 5;
pub const END: i32 = 6;
pub const DIDGE: i32 = 7;
pub const CONICAL: i32 = 1;
pub const STOPPED: i32 = 2;
pub const HYBRID: i32 = 3;
pub const FLARED: i32 = 4;
const SOFT: i32 = 0;
const HARD: i32 = 2;
const STRAIGHT: i32 = 1;
const CUP: i32 = 2;
const HARMON: i32 = 3;
const WAH: i32 = 4;
const TONGUE: f32 = 0.075;

const PI: f32 = core::f32::consts::PI;
const MAX_LOOP: f32 = (LINE - 8) as f32;
const SILENCE: f32 = 1.0e-4;
const SILENT_CHUNKS: u32 = 24;
const SEED: f32 = 1.0e-3;
const VENT: f32 = 0.9;
const JET_OVERBLOW: f32 = 0.03;
const LIP_BANDWIDTH: f32 = 0.05;
const LIP_REST: f32 = 0.35;
const LIP_SENSITIVITY: f32 = 50.0;
const STOPPED_JET: f32 = 0.6695;

#[inline]
fn is_jet(mouthpiece: i32) -> bool {mouthpiece == JET || mouthpiece == END}

#[inline]
fn is_reed(mouthpiece: i32) -> bool {mouthpiece == REED || mouthpiece == DOUBLE}

#[inline]
fn is_lips(mouthpiece: i32) -> bool {mouthpiece == LIPS || mouthpiece == DIDGE}

// reed table offset and slope from the stiffness
#[inline]
fn reed_table(mouthpiece: i32, stiffness: f32) -> (f32, f32) {
    if mouthpiece == DOUBLE {(0.52 + 0.2 * stiffness, -(0.42 + 0.4 * stiffness))} else {(0.62 + 0.16 * stiffness, -(0.18 + 0.3 * stiffness))}
}

// Chamberlin state variable filter coefficients
#[inline]
fn svf_cut(frequency: f32, sample_rate: f32) -> f32 {2.0 * sinf(PI * frequency.min(sample_rate / 6.0) / sample_rate)}

// round trip of the bore in periods of the note
fn loop_periods(mouthpiece: i32, conical: bool, stopped: bool, flare: i32, diameter: f32, harmonic: i32, jet_ratio: f32) -> f32 {
    // the early reflection of a flare shortens the loop, measured per mouthpiece
    let flare_tune = match (flare, mouthpiece) {
        (HYBRID, LIPS) => 1.006,
        (FLARED, LIPS) => 1.0115,
        (HYBRID, DIDGE) => 0.9907,
        (FLARED, DIDGE) => 1.0133,
        (HYBRID, _) => 1.098 * powf(2.0, 16.0 * (diameter - 0.5) / 1200.0),
        (FLARED, _) => 1.146 * powf(2.0, 10.0 * (diameter - 0.5) / 1200.0),
        _ => 1.0
    };
    if is_jet(mouthpiece) {
        let edge = if mouthpiece == END {-6.0} else {0.0};
        let open = 1.5 * powf(2.0, (55.0 + edge - 925.0 * (jet_ratio - 0.28)) / 1200.0);
        return if stopped {open * STOPPED_JET} else {open};
    }
    if is_lips(mouthpiece) {
        return harmonic.max(1) as f32 * if mouthpiece == DIDGE {1.007} else {1.0} * flare_tune;
    }
    if conical {1.0} else {0.5 * flare_tune}
}

// (pitch vibrato, breath vibrato, output gain, air gain, turbulence)
fn character(mouthpiece: i32) -> (f32, f32, f32, f32, f32) {
    match mouthpiece {
        JET => (0.35, 1.0, 0.65, 1.6, 1.0),
        REED => (1.0, 0.15, 1.6, 0.7, 0.5),
        DOUBLE => (1.0, 0.13, 1.4, 0.6, 0.5),
        FREE => (0.6, 0.5, 1.0, 0.3, 0.2),
        VESSEL => (0.3, 1.0, 0.9, 1.2, 0.8),
        END => (0.4, 1.0, 0.6, 2.6, 1.6),
        DIDGE => (0.2, 0.4, 1.3, 0.3, 0.3),
        _ => (0.8, 0.17, 1.2, 0.5, 0.35)
    }
}

// Vibrato Type: below the middle the jaw takes over (pitch only), above it the diaphragm (breath only)
fn vibrato_mix(pitch: f32, breath: f32, kind: f32) -> (f32, f32) {
    let shift = (2.0 * kind - 1.0).clamp(-1.0, 1.0);
    if shift < 0.0 {(pitch - (1.0 - pitch) * shift, breath * (1.0 + shift))} else {(pitch * (1.0 - shift), breath + (1.0 - breath) * shift)}
}

// breath to mouth pressure: the first quarter reaches the speaking threshold, the rest spans the dynamics
#[inline]
fn blow(level: f32, threshold: f32, full: f32) -> f32 {
    if level < 0.25 {level * 4.0 * threshold} else {threshold + (level - 0.25) * (full - threshold) / 0.75}
}

// samples of delay a one-pole lowpass with coefficient `cut` adds at `omega`
fn phase_delay(cut: f32, omega: f32) -> f32 {
    let keep = 1.0 - cut;
    let omega = omega.max(1.0e-4);
    libm::atan2f(keep * sinf(omega), 1.0 - keep * cosf(omega)) / omega
}

pub struct Voice {
    down: Line,
    up: Line,
    top: Line,
    jet: Line,
    pub key: u32,
    pub active: bool,
    pub gate: bool,
    pub started: u64,
    mouthpiece: i32,
    conical: bool,
    stopped: bool,
    flare: i32,
    flare_lp: (f32, f32),
    frequency: f32,
    target: f32,
    velocity: f32,
    sample_rate: f32,
    breath: f32,
    breath_live: f32,
    accent: f32,
    accent_rise: f32,
    slide: bool,
    lip_coefficients: (f32, f32, f32),
    lengths: (f32, f32, f32),
    holes_lp: f32,
    vent_lp: f32,
    bell_lp: f32,
    lip: (f32, f32),
    lip_in: (f32, f32),
    loop_dc: (f32, f32),
    out_dc: (f32, f32),
    noise_state: u32,
    noise_lp: f32,
    air: (f32, f32),
    vib_phase: f32,
    vib_ramp: f32,
    age: f32,
    detune: f32,
    drift: f32,
    pan: f32,
    silent: u32,
    pub level: f32,
    scoop: f32,
    fall: f32,
    tongue: i32,
    click: f32,
    thump: f32,
    thump_phase: f32,
    growl_phase: f32,
    rough: f32,
    flutter_phase: f32,
    reed_phase: f32,
    vessel: (f32, f32),
    vessel_in: (f32, f32),
    mute: (f32, f32),
    formant: (f32, f32)
}

impl Voice {
    pub fn init(&mut self, sample_rate: f32, seed: u32) {
        self.sample_rate = sample_rate;
        self.noise_state = seed | 1;
        self.active = false;
        self.gate = false;
    }

    #[inline]
    fn noise(&mut self) -> f32 {
        self.noise_state = self.noise_state.wrapping_mul(1664525).wrapping_add(1013904223);
        (self.noise_state >> 8) as f32 / 8388608.0 - 1.0
    }

    pub fn frequency(&self) -> f32 {self.target}

    pub fn start(&mut self, key: u32, frequency: f32, velocity: f32, pan: f32, started: u64, settings: &Settings) {
        if self.active {
            self.retongue(key, frequency, velocity, pan, started, settings);
            return;
        }
        self.down.clear();
        self.up.clear();
        self.top.clear();
        self.jet.clear();
        self.key = key;
        self.active = true;
        self.gate = true;
        self.started = started;
        self.frequency = frequency;
        self.target = frequency;
        self.velocity = velocity;
        self.breath = 0.0;
        self.breath_live = settings.breath;
        self.accent = 0.0;
        self.accent_rise = 0.0;
        self.slide = false;
        self.lip_coefficients = (0.0, 0.0, 0.0);
        self.lengths = (0.0, 0.0, 0.0);
        self.holes_lp = 0.0;
        self.vent_lp = 0.0;
        self.flare_lp = (0.0, 0.0);
        self.bell_lp = 0.0;
        self.lip = (0.0, 0.0);
        self.lip_in = (0.0, 0.0);
        self.loop_dc = (0.0, 0.0);
        self.out_dc = (0.0, 0.0);
        self.noise_lp = 0.0;
        self.air = (0.0, 0.0);
        self.vib_phase = 0.0;
        self.vib_ramp = 0.0;
        self.age = 0.0;
        self.detune = self.noise() * settings.detune * 18.0;
        self.drift = 0.0;
        self.pan = pan;
        self.silent = 0;
        self.level = 0.0;
        self.scoop = -200.0 * settings.scoop;
        self.fall = 0.0;
        self.tongue = 0;
        self.click = 1.0;
        self.thump = 1.0;
        self.thump_phase = 0.0;
        self.growl_phase = 0.0;
        self.rough = 0.0;
        self.flutter_phase = 0.0;
        self.reed_phase = 0.0;
        self.vessel = (0.0, 0.0);
        self.vessel_in = (0.0, 0.0);
        self.mute = (0.0, 0.0);
        self.formant = (0.0, 0.0);
    }

    fn retongue(&mut self, key: u32, frequency: f32, velocity: f32, pan: f32, started: u64, settings: &Settings) {
        self.key = key;
        self.gate = true;
        self.started = started;
        self.slide = true;
        self.target = frequency;
        self.velocity = velocity;
        self.vib_ramp = 0.0;
        self.age = 0.0;
        self.detune = self.noise() * settings.detune * 18.0;
        self.pan = pan;
        self.silent = 0;
        self.scoop = -200.0 * settings.scoop;
        self.fall = 0.0;
        self.tongue = 0;
        self.click = 1.0;
        self.thump = 1.0;
    }

    pub fn glide_to(&mut self, key: u32, frequency: f32, velocity: f32) {
        self.key = key;
        self.target = frequency;
        self.gate = true;
        self.velocity = velocity;
        self.fall = 0.0;
        self.click = 1.0;
    }

    pub fn release(&mut self) {
        self.gate = false;
    }

    pub fn kill(&mut self) {
        self.active = false;
        self.gate = false;
    }

    pub fn render(&mut self, left: &mut [f32], right: &mut [f32], settings: &Settings) -> bool {
        if !self.active {
            return false;
        }
        let sample_rate = self.sample_rate;
        let mouthpiece = settings.mouthpiece;
        let conical = settings.bore == CONICAL && !is_jet(mouthpiece) && mouthpiece != VESSEL;
        let stopped = settings.bore == STOPPED && is_jet(mouthpiece);
        let flare = if (settings.bore == HYBRID || settings.bore == FLARED) && !is_jet(mouthpiece) && mouthpiece != VESSEL {settings.bore} else {0};
        if self.mouthpiece != mouthpiece || self.conical != conical || self.stopped != stopped || self.flare != flare {
            self.mouthpiece = mouthpiece;
            self.conical = conical;
            self.stopped = stopped;
            self.flare = flare;
            self.flare_lp = (0.0, 0.0);
            self.lengths = (0.0, 0.0, 0.0);
        }
        let len = left.len();
        let chunk_seconds = len as f32 / sample_rate;
        let (natural_pitch, natural_breath, out_gain, air_gain, turbulence) = character(mouthpiece);
        let (vib_pitch, vib_breath) = vibrato_mix(natural_pitch, natural_breath, settings.vibrato_type);
        let glide_time = if self.slide {0.015} else {settings.glide * 0.35};
        let glide = if glide_time <= 0.0 {1.0} else {1.0 - expf(-(len as f32) / (glide_time * sample_rate))};
        if self.slide && (self.target / self.frequency - 1.0).abs() < 1.0e-3 {
            self.slide = false;
        }
        self.frequency *= powf(self.target / self.frequency, glide);
        self.drift = (self.drift + 0.02 * (self.noise() - self.drift)).clamp(-1.0, 1.0);
        self.scoop *= expf(-chunk_seconds / 0.06);
        if self.gate {
            self.fall = 0.0;
        } else {
            self.fall = (self.fall - settings.fall * 1200.0 * chunk_seconds / 0.4).max(-1200.0 * settings.fall);
        }
        let meri = if mouthpiece == END {-45.0 * (0.75 - self.breath).max(0.0)} else {0.0};
        let cents = self.detune + self.drift * settings.detune * 6.0 + self.scoop + self.fall + meri - 50.0 * settings.shade;
        let bugle = settings.bugle == 1 && is_lips(mouthpiece);
        let fundamental = settings.base * powf(2.0, (36 + settings.root - 69) as f32 / 12.0);
        let partial_of = |frequency: f32| libm::roundf(frequency / fundamental).clamp(2.0, 24.0);
        let played = if bugle {partial_of(self.frequency) * fundamental} else {self.frequency};
        let frequency = played * powf(2.0, cents / 1200.0);
        let jet_ratio = 0.28 + 0.08 * settings.stiffness - JET_OVERBLOW * settings.overblow;
        let mut harmonic = if bugle {partial_of(self.frequency) as i32} else if mouthpiece == DIDGE {1} else {settings.harmonic.max(1)};
        let period = sample_rate / frequency;
        while harmonic > 1 && loop_periods(mouthpiece, conical, stopped, flare, settings.diameter, harmonic, jet_ratio) * period > MAX_LOOP {
            harmonic -= 1;
        }
        let narrow = powf(2.0, (0.5 - settings.diameter) * 1.6);
        let holes_cut = 1.0 - expf(-2.0 * PI * ((350.0 * powf(2.0, settings.holes * 4.6) + 2.5 * frequency) * (1.0 - 0.5 * settings.shade) * narrow).min(0.4 * sample_rate) / sample_rate);
        let lag = phase_delay(holes_cut, 2.0 * PI * frequency / sample_rate);
        let round_trip = (loop_periods(mouthpiece, conical, stopped, flare, settings.diameter, harmonic, jet_ratio) * period - lag).clamp(8.0, MAX_LOOP);
        let apex = if !conical {0.0} else if is_lips(mouthpiece) {round_trip * (0.03 + 0.06 * settings.position)} else {round_trip * (0.34 + 0.14 * settings.position)};
        let rail = 0.5 * (round_trip - apex);
        let jet_length = if mouthpiece == VESSEL {0.5 * period * (1.0 + 0.3 * (settings.stiffness - 0.5))} else {1.5 * period * jet_ratio};
        let targets = (rail, apex, jet_length.clamp(2.0, MAX_LOOP));
        if self.lengths.0 == 0.0 {
            self.lengths = targets;
        }
        let shaped_velocity = if settings.curve == 0.5 {self.velocity} else {powf(self.velocity, powf(2.0, (0.5 - settings.curve) * 4.0))};
        let (attack_scale, accent_scale, tongues) = match settings.articulation {
            SOFT => (3.0, 0.0, 1),
            HARD => (0.4, 2.2, 1),
            3 => (0.4, 2.0, 2),
            4 => (0.4, 2.0, 3),
            _ => (1.0, 1.0, 1)
        };
        if self.age == 0.0 {
            self.accent_rise = settings.velocity * shaped_velocity * accent_scale;
        }
        let smooth = 1.0 - expf(-1.0 / (0.004 * sample_rate));
        let attack = 1.0 - expf(-1.0 / ((settings.attack * attack_scale).max(0.001) * sample_rate));
        let release = 1.0 - expf(-1.0 / (settings.release.max(0.001) * sample_rate));
        let accent_decay = 1.0 - expf(-1.0 / (0.08 * sample_rate));
        let accent_rise = 1.0 - expf(-1.0 / (0.008 * sample_rate));
        let breath_smooth = 1.0 - expf(-1.0 / (0.01 * sample_rate));
        let target_breath = settings.breath * (1.0 - settings.velocity * (1.0 - shaped_velocity) * 0.8);
        let bell_cut = 1.0 - expf(-2.0 * PI * (500.0 * powf(2.0, settings.bell * 5.2)).min(0.45 * sample_rate) / sample_rate);
        let vent_cut = 1.0 - expf(-2.0 * PI * 0.6 * frequency / sample_rate);
        let noise_cut = 1.0 - expf(-2.0 * PI * 2400.0 / sample_rate);
        let rough_cut = 1.0 - expf(-2.0 * PI * 70.0 / sample_rate);
        let loss = (0.99 - 0.22 * settings.loss - 0.03 * (settings.diameter - 0.5)).min(0.995);
        let radiate = 0.3 + 0.5 * (settings.diameter - 0.5);
        let diameter_gain = 1.0 / (0.28 + 1.68 * settings.diameter - 0.48 * settings.diameter * settings.diameter);
        let (flare_stations, flare_gain, flare_cut): (&[f32], f32, f32) = match flare {
            HYBRID => (&[0.62], 0.32, 1.0 - expf(-2.0 * PI * 1.3 * frequency / sample_rate)),
            FLARED => (&[0.3, 0.62], 0.22, 1.0 - expf(-2.0 * PI * 0.9 * frequency / sample_rate)),
            _ => (&[], 0.0, 0.0)
        };
        let reflection = if is_lips(mouthpiece) || stopped {loss} else {-loss};
        let top_reflection = if is_lips(mouthpiece) {0.97} else {-0.97};
        let (reed_offset, reed_slope) = reed_table(mouthpiece, settings.stiffness);
        let reed_close = (1.0 - reed_offset) / -reed_slope;
        let partial = if bugle {harmonic as f32} else {harmonic as f32 + libm::roundf(settings.overblow * harmonic as f32)};
        let lip_frequency = frequency * partial / harmonic as f32 * powf(2.0, (settings.stiffness - 0.5) * 0.1);
        let resonance = if mouthpiece == VESSEL {frequency} else {lip_frequency};
        let bandwidth = if mouthpiece == VESSEL {0.02} else {LIP_BANDWIDTH};
        let lip_angle = 2.0 * PI * resonance.min(0.45 * sample_rate) / sample_rate;
        let lip_radius = expf(-PI * resonance * bandwidth / sample_rate);
        let lip_target = (0.5 * (1.0 - lip_radius * lip_radius), -2.0 * lip_radius * cosf(lip_angle), lip_radius * lip_radius);
        let lip_from = if self.lip_coefficients.0 == 0.0 {lip_target} else {self.lip_coefficients};
        self.lip_coefficients = lip_target;
        let norm = if is_reed(mouthpiece) {0.9 / reed_close} else {1.0};
        let vent = if is_reed(mouthpiece) && settings.overblow >= 0.5 {VENT} else {0.0};
        let vib_rate = settings.rate * (1.0 + 0.04 * self.drift);
        let vib_step = vib_rate / sample_rate;
        let delay_on = settings.delay;
        let noise_amount = settings.noise;
        let width = settings.width;
        let pan_left = (1.0 - self.pan).min(1.0);
        let pan_right = (1.0 + self.pan).min(1.0);
        let growl = settings.growl;
        let growl_step = 0.5 * frequency / sample_rate;
        let flutter = settings.flutter;
        let reed_step = frequency / sample_rate;
        let click_decay = expf(-1.0 / (0.004 * sample_rate));
        let thump_decay = expf(-1.0 / (0.04 * sample_rate));
        let thump_step = 95.0 / sample_rate;
        let clicks = settings.clicks * 0.3;
        let mute = if is_lips(mouthpiece) {settings.mute} else {0};
        let (mute_cut, mute_damp) = match mute {
            STRAIGHT => (svf_cut(700.0, sample_rate), 1.6),
            CUP => (svf_cut(900.0, sample_rate), 1.8),
            HARMON => (svf_cut(1200.0 + 1800.0 * settings.wah, sample_rate), 0.3),
            WAH => (svf_cut(350.0 + 2200.0 * settings.wah, sample_rate), 0.5),
            _ => (0.0, 1.0)
        };
        let formant_on = mouthpiece == DIDGE;
        let formant_cut = svf_cut(250.0 * powf(2.0, settings.formant * 3.3), sample_rate);
        let mut peak = 0.0f32;
        for index in 0..len {
            let along = (index + 1) as f32 / len as f32;
            let lip_gain = lip_from.0 + (lip_target.0 - lip_from.0) * along;
            let lip_a1 = lip_from.1 + (lip_target.1 - lip_from.1) * along;
            let lip_a2 = lip_from.2 + (lip_target.2 - lip_from.2) * along;
            self.age += 1.0 / sample_rate;
            if self.age > delay_on && self.gate {
                self.vib_ramp = (self.vib_ramp + 3.0 / sample_rate).min(1.0);
            }
            self.vib_phase += vib_step;
            if self.vib_phase >= 1.0 {
                self.vib_phase -= 1.0;
            }
            let vib = sinf(2.0 * PI * self.vib_phase) * self.vib_ramp * settings.vibrato;
            let bend = 1.0 + vib * 0.012 * vib_pitch;
            self.lengths.0 += (targets.0 - self.lengths.0) * smooth;
            self.lengths.1 += (targets.1 - self.lengths.1) * smooth;
            self.lengths.2 += (targets.2 - self.lengths.2) * smooth;
            self.breath_live += (target_breath - self.breath_live) * breath_smooth;
            let slot = (self.age / TONGUE) as i32;
            let stopping = tongues > 1 && self.gate && slot + 1 < tongues && (slot + 1) as f32 * TONGUE - self.age < 0.02;
            if tongues > 1 && slot > self.tongue && slot < tongues {
                self.tongue = slot;
                self.accent_rise = settings.velocity * shaped_velocity * accent_scale;
            }
            if self.gate && !stopping {
                self.breath += (self.breath_live - self.breath) * attack;
            } else {
                self.breath -= self.breath * if stopping {0.004} else {release};
            }
            let rising = self.accent_rise * accent_rise;
            self.accent_rise -= rising;
            self.accent += rising - self.accent * accent_decay;
            let white = self.noise();
            self.noise_lp += noise_cut * (white - self.noise_lp);
            let turbulent = 1.0 + noise_amount * turbulence * 1.4 * self.noise_lp;
            let mut level = self.breath * (1.0 + 0.35 * self.accent) * (1.0 + vib * 0.18 * vib_breath) * turbulent;
            if growl > 0.0 {
                self.growl_phase += growl_step;
                if self.growl_phase >= 1.0 {
                    self.growl_phase -= 1.0;
                }
                self.rough += rough_cut * (white - self.rough);
                level *= (1.0 + growl * (0.35 * sinf(2.0 * PI * self.growl_phase) + 10.0 * self.rough)).max(0.0);
            }
            if flutter > 0.0 {
                self.flutter_phase += (22.0 + 4.0 * self.noise_lp) / sample_rate;
                if self.flutter_phase >= 1.0 {
                    self.flutter_phase -= 1.0;
                }
                level *= 1.0 - flutter * 0.7 * (0.5 + 0.5 * sinf(2.0 * PI * self.flutter_phase));
            }
            let radiated = if mouthpiece == VESSEL {
                let mouth = blow(level, 0.85, 1.2);
                self.jet.push(mouth - 0.5 * self.vessel.0);
                let jet = self.jet.read(self.lengths.2 / bend + 1.0);
                let drive = (jet * (jet * jet - 1.0)).clamp(-1.0, 1.0) + SEED * white * self.breath;
                let resonator = 3.0 * lip_gain * (drive - self.vessel_in.1) - lip_a1 * self.vessel.0 - lip_a2 * self.vessel.1;
                self.vessel_in = (drive, self.vessel_in.0);
                self.vessel = (resonator, self.vessel.0);
                resonator * 0.15
            } else {
                let rail = self.lengths.0 / bend;
                let x = self.down.read(libm::floorf(rail).max(1.0));
                self.holes_lp += holes_cut * (x - self.holes_lp);
                self.up.push(reflection * self.holes_lp);
                let radiated = x - self.holes_lp + radiate * x;
                let up_len = rail + (rail - libm::floorf(rail).max(1.0));
                // lows turn back where the tube widens, highs travel on to the bell
                for (station, at) in flare_stations.iter().enumerate() {
                    let distance = (at * rail).max(2.0);
                    let tap_down = distance as usize;
                    let tap_up = ((up_len - distance) as usize).max(1);
                    let wave = *self.down.tap(tap_down);
                    let state = if station == 0 {&mut self.flare_lp.0} else {&mut self.flare_lp.1};
                    *state += flare_cut * (wave - *state);
                    let turned = flare_gain * *state;
                    *self.down.tap(tap_down) -= turned;
                    *self.up.tap(tap_up) -= turned;
                }
                if vent > 0.0 {
                    let distance = if self.conical {(0.2 * round_trip - 0.5 * self.lengths.1).max(2.0)} else {rail / 3.0};
                    let tap_down = (distance as usize).max(1);
                    let tap_up = ((up_len - distance) as usize).max(1);
                    let pressure = *self.down.tap(tap_down) + *self.up.tap(tap_up);
                    self.vent_lp += vent_cut * (pressure - self.vent_lp);
                    let leak = vent * 0.5 * self.vent_lp;
                    *self.down.tap(tap_down) -= leak;
                    *self.up.tap(tap_up) -= leak;
                }
                let b = self.up.read(up_len + 1.0) + SEED * white * self.breath;
                let a = if self.conical {top_reflection * self.top.read((self.lengths.1 / bend).max(1.0))} else {0.0};
                let h = if self.conical {0.5 * (a + b)} else {b};
                let out = match mouthpiece {
                    JET | END => {
                        let mouth = blow(level, 0.85, 1.2);
                        self.jet.push(mouth - 0.5 * h);
                        let jet = self.jet.read(self.lengths.2 / bend + 1.0);
                        (jet * (jet * jet - 1.0)).clamp(-1.0, 1.0) + 0.5 * h
                    }
                    REED | DOUBLE => {
                        let mouth = blow(level, 0.6 * reed_close, 0.95 * reed_close);
                        let difference = h - mouth;
                        let rho = (reed_offset + reed_slope * difference).clamp(-1.0, 1.0);
                        mouth + difference * rho
                    }
                    FREE => {
                        self.reed_phase += reed_step * bend;
                        if self.reed_phase >= 1.0 {
                            self.reed_phase -= 1.0;
                        }
                        let swing = sinf(2.0 * PI * self.reed_phase).max(0.0);
                        1.5 * blow(level, 0.15, 1.0) * swing * swing + 0.35 * h
                    }
                    _ => {
                        let mouth = level * 1.0;
                        let drive = mouth - h;
                        let force = lip_gain * (drive - self.lip_in.1) - lip_a1 * self.lip.0 - lip_a2 * self.lip.1;
                        self.lip_in = (drive, self.lip_in.0);
                        self.lip = (force, self.lip.0);
                        let opening = (LIP_REST - LIP_SENSITIVITY * force).clamp(0.0, 1.0);
                        let area = opening * opening;
                        area * mouth + (1.0 - area) * h
                    }
                };
                let out = if is_reed(mouthpiece) {out} else {
                    let blocked = out - self.loop_dc.0 + 0.9995 * self.loop_dc.1;
                    self.loop_dc = (out, blocked);
                    blocked
                };
                if self.conical {
                    let flow = h - out;
                    self.top.push(b - flow);
                    self.down.push(a - flow);
                } else {
                    self.down.push(out);
                }
                radiated
            };
            self.bell_lp += bell_cut * (radiated - self.bell_lp);
            let mut shaped = self.bell_lp;
            if mute != 0 {
                let high = shaped - self.mute.0 - mute_damp * self.mute.1;
                self.mute.1 += mute_cut * high;
                self.mute.0 += mute_cut * self.mute.1;
                shaped = match mute {
                    STRAIGHT => high + 0.6 * self.mute.1,
                    CUP => 0.8 * self.mute.0 + 0.4 * self.mute.1,
                    HARMON => 0.5 * self.mute.1,
                    _ => 0.5 * self.mute.0 + 0.8 * self.mute.1
                };
            }
            if formant_on {
                let high = shaped - self.formant.0 - 0.4 * self.formant.1;
                self.formant.1 += formant_cut * high;
                self.formant.0 += formant_cut * self.formant.1;
                shaped = 0.6 * shaped + 0.5 * self.formant.1;
            }
            let tone = shaped - self.out_dc.0 + 0.997 * self.out_dc.1;
            self.out_dc = (shaped, tone);
            self.air.0 += 0.35 * (self.noise() - self.air.0);
            self.air.1 += 0.35 * (self.noise() - self.air.1);
            let breath_air = noise_amount * air_gain * 0.05 * self.breath * (1.0 + 0.15 * vib * vib_breath);
            let center = self.noise_lp * breath_air * (1.0 - width);
            let mut sound = tone * out_gain * norm * if mouthpiece == VESSEL {1.0} else {diameter_gain} * if is_jet(mouthpiece) {0.3 + 0.9 * self.breath} else {1.0};
            if clicks > 0.0 {
                self.thump_phase += thump_step;
                sound += clicks * (0.25 * (white - self.noise_lp) * self.click + 0.4 * sinf(2.0 * PI * self.thump_phase) * self.thump);
                self.click *= click_decay;
                self.thump *= thump_decay;
            }
            let out_left = (sound + center + self.air.0 * breath_air * width) * pan_left;
            let out_right = (sound + center + self.air.1 * breath_air * width) * pan_right;
            left[index] += out_left;
            right[index] += out_right;
            peak = peak.max(fabsf(out_left)).max(fabsf(out_right));
        }
        self.level = self.breath;
        if !self.gate && self.breath < SILENCE && peak < SILENCE {
            self.silent += 1;
            if self.silent > SILENT_CHUNKS {
                self.active = false;
            }
        } else {
            self.silent = 0;
        }
        if !(peak < 1.0e4) {
            self.active = false;
        }
        self.active
    }
}
