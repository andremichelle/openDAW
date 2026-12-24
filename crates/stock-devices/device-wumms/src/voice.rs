//! The sound: a resonator falling from Bend to Pitch as measured drums do (evenly in Hz, then a slow rest), a pulse on its
//! attack, drive and a tone filter.

use dsp::svf::{Svf, SvfCoefficients};
use opendrum::common::{drive_makeup, Drive, DRIVE_BIAS};

/// The knobs a motion sequence can move, in the order of the packed words.
pub const KNOBS: usize = 9;
pub const PITCH: usize = 0;
pub const BEND: usize = 1;
pub const TIME: usize = 2;
pub const COLOUR: usize = 3;
pub const LEVEL: usize = 4;
pub const ATTACK: usize = 5;
pub const DECAY: usize = 6;
pub const DRIVE: usize = 7;
pub const TONE: usize = 8;

/// Pitch in semitones above A0, the others 0 to 1.
pub type Knobs = [f32; KNOBS];
pub const DEFAULTS: Knobs = [8.0, 0.45, 0.2, 0.55, 0.35, 0.0, 0.5, 0.25, 0.85];

const LOWEST: f32 = 27.5;
const BEND_OCTAVES: f32 = 5.0;
const REVERSE_OCTAVES: f32 = 2.5;
// the last bit of the fall takes longer
const DRIFT_OCTAVES: f32 = 0.12;
const DRIFT_TIMES: f32 = 8.0;
const DRIVE_DECIBEL: f32 = 36.0;
const PULSE_SECONDS: f32 = 0.0015;
const PULSE_GAIN: f32 = 1.4;
const PULSE_TAIL: f32 = 0.03;
const GLIDE_SECONDS: f32 = 0.03;
const DECLICK_SECONDS: f32 = 0.0015;
// the filter bends the sine a little, as a resonator at its limit does
const BODY_BEND: f32 = 1.2;
const OUTPUT_GAIN: f32 = 0.65;
const DC_BLOCK: f32 = 5.0;
const SILENT: f32 = 0.0001;
const CONTROL: usize = 16;
const CHUNK: usize = 128;

/// How a hit starts.
#[derive(Clone, Copy, Debug)]
pub struct Hit {
    /// Semitones above the pitch knob.
    pub note: f32,
    pub velocity: f32,
    /// Seconds the gate stays open, infinite until released.
    pub gate: f32,
    /// Glides to the note and leaves the envelopes running.
    pub legato: bool,
    pub reverse: bool
}

pub struct Voice {
    sample_rate: f32,
    phase: f32,
    note: f32,
    target: f32,
    velocity: f32,
    reverse: bool,
    amp: f32,
    rising: bool,
    bend: f32,
    drift: f32,
    gate: f32,
    pulse: f32,
    residue: f32,
    last: f32,
    pulse_filter: Svf,
    tone_filter: Svf,
    drive: Drive
}

fn exponential(unit: f32, min: f32, max: f32) -> f32 {min * libm::powf(max / min, unit)}
fn saturate(value: f32) -> f32 {libm::tanhf(value * BODY_BEND) / libm::tanhf(BODY_BEND)}

impl Voice {
    pub fn new(sample_rate: f32) -> Self {
        Self {
            sample_rate, phase: 0.0, note: 0.0, target: 0.0, velocity: 0.0, reverse: false, amp: 0.0, rising: false, bend: 0.0, drift: 0.0,
            gate: 0.0, pulse: 0.0, residue: 0.0, last: 0.0, pulse_filter: Svf::default(), tone_filter: Svf::default(),
            drive: Drive::new(DC_BLOCK)
        }
    }

    pub fn is_silent(&self) -> bool {
        !self.rising && self.amp < SILENT && self.pulse <= 0.0 && self.residue.abs() < SILENT
    }

    pub fn trigger(&mut self, hit: Hit) {
        let legato = hit.legato && !self.is_silent();
        self.target = hit.note;
        self.gate = hit.gate;
        if legato {return;}
        self.velocity = hit.velocity;
        self.reverse = hit.reverse;
        self.note = hit.note;
        self.bend = 1.0;
        self.drift = 1.0;
        self.rising = true;
        self.amp = 0.0;
        // the new hit starts at zero, what sounded before fades from where it was
        self.residue += self.last;
        self.last = 0.0;
        self.phase = 0.0;
        self.pulse = PULSE_SECONDS + PULSE_TAIL;
    }

    pub fn release(&mut self) {self.gate = 0.0;}

    /// Adds mono to `output`. `octaves` raises the pitch, `sustain` keeps the level while the gate is open.
    pub fn process(&mut self, knobs: &Knobs, octaves: f32, sustain: bool, output: &mut [f32]) {
        for chunk in output.chunks_mut(CHUNK) {self.process_chunk(knobs, octaves, sustain, chunk);}
    }

    fn process_chunk(&mut self, knobs: &Knobs, octaves: f32, sustain: bool, output: &mut [f32]) {
        let rate = self.sample_rate;
        let step = 1.0 / rate;
        let falling = |seconds: f32| libm::expf(-1.0 / (seconds * rate));
        let bend_octaves = if self.reverse {-REVERSE_OCTAVES} else {BEND_OCTAVES} * knobs[BEND];
        // how much higher the hit starts, less one
        let bend_ratio = libm::exp2f(bend_octaves) - 1.0;
        let bend_seconds = exponential(knobs[TIME], 0.004, 0.35);
        let bend_fall = falling(bend_seconds);
        let drift_fall = falling((bend_seconds * DRIFT_TIMES).min(0.4));
        let drift_octaves = DRIFT_OCTAVES * (bend_octaves * 0.5).clamp(-1.0, 1.0);
        let attack = step / exponential(knobs[ATTACK], 0.0005, 0.3);
        let decay = falling(exponential(knobs[DECAY], 0.02, 1.5));
        let glide = 1.0 - libm::expf(-(CONTROL as f32) / (GLIDE_SECONDS * rate));
        let declick = falling(DECLICK_SECONDS);
        let colour = SvfCoefficients::new(exponential(knobs[COLOUR], 250.0, 9000.0), 1.0, rate);
        let pulse_gain = knobs[LEVEL] * PULSE_GAIN;
        let level = libm::sqrtf(self.velocity);
        let mut dry = [0.0; CHUNK];
        let frames = output.len();
        for control in dry[..frames].chunks_mut(CONTROL) {
            self.note += (self.target - self.note) * glide;
            let pitch = (knobs[PITCH] + self.note) / 12.0 + octaves + drift_octaves * self.drift;
            let increment = (LOWEST * libm::powf(2.0, pitch) * (1.0 + bend_ratio * self.bend) * step).min(0.45);
            for sample in control.iter_mut() {
                self.phase += increment;
                if self.phase >= 1.0 {self.phase -= 1.0;}
                self.bend *= bend_fall;
                self.drift *= drift_fall;
                if self.rising {
                    self.amp += attack;
                    if self.amp >= 1.0 {
                        self.amp = 1.0;
                        self.rising = false;
                    }
                } else if !(sustain && self.gate > 0.0) {
                    self.amp *= decay;
                }
                self.gate -= step;
                let mut pulse = 0.0;
                if self.pulse > 0.0 {
                    let input = if self.pulse > PULSE_TAIL {1.0} else {0.0};
                    pulse = self.pulse_filter.process(input, &colour).low * pulse_gain;
                    self.pulse -= step;
                }
                let value = (saturate(libm::sinf(self.phase * core::f32::consts::TAU)) * self.amp + pulse) * level;
                self.residue *= declick;
                self.last = value;
                *sample = value + self.residue;
            }
        }
        let drive = knobs[DRIVE] * DRIVE_DECIBEL;
        let mut driven = [0.0; CHUNK];
        self.drive.process(drive, DRIVE_BIAS, rate, &dry[..frames], &mut driven[..frames]);
        let gain = drive_makeup(drive) * level * OUTPUT_GAIN;
        let tone = SvfCoefficients::new(exponential(knobs[TONE], 120.0, 18_000.0), 0.707, rate);
        for (output, value) in output.iter_mut().zip(&driven[..frames]) {
            *output += self.tone_filter.process(*value, &tone).low * gain;
        }
        if self.is_silent() {
            self.amp = 0.0;
            self.residue = 0.0;
            self.pulse_filter.reset();
        }
    }
}
