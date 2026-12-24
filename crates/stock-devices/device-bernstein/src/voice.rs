//! One voice: oscillators of a model, high pass, filter, two envelopes, and the small faults of its own.

use core::cell::{Cell, RefCell};
use abi::{Block, EventRecord};
use dsp::capacitor_envelope::{Envelope, Times};
use dsp::glide::Glide;
use dsp::shape_oscillator::{Oscillator, Wave};
use dsp::tape_effects::saturate;
use dsp::RENDER_QUANTUM;
use math::random::Mulberry32;
use voicing::Voice;
use crate::filter::{Filter, HighPass, Model, Setting};

/// Samples between two updates of the modulation.
const CONTROL: usize = 8;
/// The voices run this much faster than the output.
pub const OVERSAMPLING: usize = 2;
pub const BUS: usize = RENDER_QUANTUM * OVERSAMPLING;
const OSCILLATORS: usize = 9;
const SWARM: [f32; 7] = [0.0, -1.0, 1.0, -0.63, 0.59, -0.21, 0.24];

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Oscillators {Three, Pulse, Swarm}

#[derive(Clone, Copy)]
pub struct Lfo {
    pub shape: i32,
    pub rate: f32,
    pub phase: f32,
    pub turns: u32
}

impl Lfo {
    /// Its value `seconds` from now and `shift` turns further, -1 to 1.
    pub fn at(&self, seconds: f32, shift: f32) -> f32 {
        let phase = self.phase + self.rate * seconds + shift;
        let turn = libm::floorf(phase);
        let phase = phase - turn;
        match self.shape {
            0 => libm::sinf(phase * core::f32::consts::TAU),
            1 => 1.0 - 4.0 * ((phase + 0.25) % 1.0 - 0.5).abs(),
            2 => 1.0 - 2.0 * phase,
            3 => if phase < 0.5 {1.0} else {-1.0},
            _ => Mulberry32::new((self.turns + turn as u32).wrapping_mul(2_654_435_769)).uniform() * 2.0 - 1.0
        }
    }

    pub fn advance(&mut self, seconds: f32) {
        self.phase += self.rate * seconds;
        let turns = libm::floorf(self.phase);
        self.phase -= turns;
        self.turns = self.turns.wrapping_add(turns as u32);
    }
}

pub struct Params {
    pub sample_rate: f32,
    pub oscillators: Oscillators,
    pub octaves: [f32; 3],
    pub tunes: [f32; 3],
    pub shapes: [f32; 3],
    pub levels: [f32; 3],
    pub noise: f32,
    pub sync: bool,
    pub sweep: f32,
    /// how far the first bends the others
    pub cross: f32,
    pub ring: f32,
    pub feedback: f32,
    pub high_pass: f32,
    pub model: Model,
    pub cutoff: f32,
    pub resonance: f32,
    pub drive: f32,
    pub character: f32,
    pub filter_envelope: f32,
    pub filter_keys: f32,
    pub filter_velocity: f32,
    pub velocity: f32,
    pub amp: Times,
    pub filter: Times,
    pub lfos: [Lfo; 2],
    pub lfo_delay: f32,
    pub lfo_pitch: f32,
    pub lfo_shapes: f32,
    pub lfo_filter: f32,
    pub lfo_volume: f32,
    pub detune: f32,
    pub width: f32,
    pub drift: f32,
    /// where the voices add up, at their own rate
    pub bus: RefCell<[[f32; BUS]; 2]>,
    /// counts the notes, each begins with other faults
    pub notes: Cell<u32>
}

/// What differs from voice to voice and from note to note, -1 to 1.
#[derive(Clone, Copy, Default)]
struct Faults {
    tunes: [f32; 3],
    cutoff: f32,
    time: f32,
    panning: f32,
    wander: f32
}

#[derive(Clone, Copy, Default)]
pub struct AnalogVoice {
    oscillators: [Oscillator; OSCILLATORS],
    levels: [f32; OSCILLATORS],
    noise_level: f32,
    noise: Mulberry32,
    high_pass: HighPass,
    filter: Filter,
    // the tangents of both cutoffs at the last update
    gains: [f32; 2],
    cutoff: f32,
    amp: Envelope,
    filter_envelope: Envelope,
    level: f32,
    // the last output of the filter, for its feedback
    output: f32,
    glide: Glide,
    faults: Faults,
    age: f32,
    key: f32,
    velocity: f32,
    gain: f32,
    spread: f32,
    gate: bool,
    stopping: bool
}

#[derive(Clone, Copy)]
struct Tone {increment: f32, wave: Wave, level: f32, synced: bool}

const SILENT: Tone = Tone {increment: 0.0, wave: Wave::SAW, level: 0.0, synced: false};

impl AnalogVoice {
    pub fn envelopes(&self) -> [f32; 2] {[self.amp.value(), self.filter_envelope.value()]}

    /// The cutoff in Hz as it is moved now.
    pub fn cutoff(&self, params: &Params) -> f32 {
        libm::atanf(self.gains[1]) * params.sample_rate * OVERSAMPLING as f32 / core::f32::consts::PI
    }

    // the oscillators of the model at `frequency`, `lfo` moves their shapes and `sweep` raises the second
    fn tones(&self, params: &Params, frequency: f32, lfo: [f32; 3], sweep: f32) -> [Tone; OSCILLATORS] {
        let mut tones = [SILENT; OSCILLATORS];
        let rate = params.sample_rate * OVERSAMPLING as f32;
        let tone = |octaves: f32, wave: Wave, level: f32| Tone {
            increment: (frequency * libm::exp2f(octaves) / rate).clamp(1.0e-6, 0.4), wave, level, synced: false
        };
        let wander = |index: usize| {
            let slow = libm::sinf(self.age * (0.9 + index as f32 * 0.37 + self.faults.wander * 0.3) + index as f32 * 2.1);
            params.drift * (self.faults.tunes[index] * 9.0 + slow * 3.5) / 1200.0
        };
        let pitch = |index: usize| params.octaves[index] + params.tunes[index] / 12.0 + wander(index);
        let shape = |index: usize| params.shapes[index] + lfo[index] * params.lfo_shapes * 0.3;
        match params.oscillators {
            Oscillators::Three => for index in 0..3 {
                let raised = if index == 1 {sweep} else {0.0};
                tones[index] = tone(pitch(index) + raised, Wave::from_shape(shape(index)), params.levels[index]);
                tones[index].synced = index == 1 && params.sync;
            },
            Oscillators::Pulse => {
                let width = 0.5 - params.shapes[0] * 0.44 - (lfo[0] * 0.5 + 0.5) * params.lfo_shapes * (0.44 - params.shapes[0] * 0.44);
                let wave = Wave {triangle: 0.0, saw: params.levels[0], pulse: params.levels[1], width: width.clamp(0.04, 0.5)};
                tones[0] = tone(pitch(0), wave, 1.0);
                tones[1] = tone(pitch(0) - 1.0, Wave::SQUARE, params.levels[2]);
            }
            Oscillators::Swarm => {
                let spread = params.shapes[0] * params.shapes[0] * 70.0 * (1.0 + lfo[0] * params.lfo_shapes * 0.6) / 1200.0;
                for (index, offset) in SWARM.iter().enumerate() {
                    let level = if index == 0 {0.55} else {0.38};
                    tones[index] = tone(pitch(0) + offset * spread, Wave::SAW, params.levels[0] * level);
                }
                tones[7] = tone(pitch(0) - 1.0, Wave::SQUARE, params.levels[1]);
                tones[8] = tone(pitch(0) + 1.0, Wave::SAW, params.levels[2] * 0.7);
            }
        }
        tones
    }

    // `CONTROL` samples or less, true when it has ended
    fn render(&mut self, params: &Params, setting: &Setting, bpm: f32, offset: usize, left: &mut [f32], right: &mut [f32]) -> bool {
        let frames = left.len() / OVERSAMPLING;
        let seconds = frames as f32 / params.sample_rate;
        let from_start = offset as f32 / params.sample_rate;
        let rate = params.sample_rate * OVERSAMPLING as f32;
        let scale = libm::exp2f(self.faults.time * params.drift * 0.35);
        self.age += seconds;
        let amp = self.amp.advance(seconds, &params.amp, scale);
        let envelope = self.filter_envelope.advance(seconds, &params.filter, scale);
        let fade_in = if params.lfo_delay <= 0.0 {1.0} else {(self.age / params.lfo_delay).min(1.0)};
        let [first, second] = &params.lfos;
        let vibrato = first.at(from_start, 0.0) * fade_in * params.lfo_pitch * params.lfo_pitch;
        let moved = core::array::from_fn(|index| first.at(from_start, index as f32 * 0.29) * fade_in);
        let slow = second.at(from_start, 0.0);
        self.glide.advance(bpm, params.sample_rate, 0, frames);
        let detune = self.spread * params.detune / 1200.0;
        let frequency = self.glide.current_frequency() as f32 * libm::exp2f(vibrato + detune);
        let tones = self.tones(params, frequency, moved, envelope * params.sweep * 3.0);
        // the knob glides, the envelope is as fast as it is
        self.cutoff += (params.cutoff - self.cutoff) * 0.08;
        let octaves = self.cutoff + envelope * params.filter_envelope * 6.0 + slow * params.lfo_filter * 3.0
            + self.key * params.filter_keys + (self.velocity - 1.0) * params.filter_velocity * 3.0 + self.faults.cutoff * params.drift * 0.25;
        let tangent = |hertz: f32| libm::tanf(core::f32::consts::PI * (hertz / rate).min(0.23));
        let targets = [tangent(params.high_pass), tangent(libm::exp2f(octaves).clamp(16.0, 20_000.0))];
        if self.gains[1] == 0.0 {self.gains = targets;}
        let tremolo = 1.0 - params.lfo_volume * (0.5 - 0.5 * slow);
        let loud = 1.0 - params.velocity * (1.0 - self.velocity);
        let target = if self.stopping {self.level * 0.85} else {amp * tremolo * loud * loud * self.gain};
        let steps = 1.0 / left.len() as f32;
        let (cross, ring) = if params.oscillators == Oscillators::Three {(params.cross * params.cross * 4.0, params.ring)} else {(0.0, 0.0)};
        let feedback = params.feedback * 1.6;
        let level_step = (target - self.level) * steps;
        let gain_steps = [(targets[0] - self.gains[0]) * steps, (targets[1] - self.gains[1]) * steps];
        for (level, tone) in self.levels.iter_mut().zip(&tones) {*level += (tone.level - *level) * 0.08;}
        self.noise_level += (params.noise - self.noise_level) * 0.08;
        let panning = (if self.spread == 0.0 {self.faults.panning * 0.5} else {self.spread}) * params.width;
        let (gain_left, gain_right) = (libm::sqrtf(0.5 - panning * 0.5), libm::sqrtf(0.5 + panning * 0.5));
        for (left, right) in left.iter_mut().zip(right.iter_mut()) {
            let mut sum = saturate(self.output) * feedback;
            let mut turned = None;
            let mut first = 0.0;
            for (index, tone) in tones.iter().enumerate() {
                let needed = index == 0 || self.levels[index] >= 1.0e-4 || index == 1 && ring > 0.0;
                if tone.increment == 0.0 || !needed {continue;}
                let bend = (1.0 + first * cross).max(0.01);
                let (value, turn) = self.oscillators[index].next((tone.increment * bend).min(0.45), &tone.wave, if tone.synced {turned} else {None});
                if index == 0 {
                    turned = turn;
                    first = value;
                } else if index == 1 {
                    sum += first * value * ring;
                }
                sum += value * self.levels[index];
            }
            if self.noise_level > 1.0e-4 {sum += (self.noise.uniform() * 2.0 - 1.0) * self.noise_level;}
            self.level += level_step;
            self.gains[0] += gain_steps[0];
            self.gains[1] += gain_steps[1];
            let thin = self.high_pass.process(sum * 0.5, self.gains[0]);
            self.output = self.filter.process(thin, self.gains[1], setting);
            let output = self.output * self.level;
            *left += output * gain_left;
            *right += output * gain_right;
        }
        self.level = target;
        self.gains = targets;
        // cut without a click
        self.stopping && target < 1.0e-3 || self.amp.is_idle()
    }
}

impl Voice for AnalogVoice {
    type Shared = Params;

    fn start(&mut self, event: &EventRecord, frequency: f32, gain: f32, spread: f32, _unison: usize, params: &Params) {
        let note = params.notes.get().wrapping_add(1);
        params.notes.set(note);
        let mut random = Mulberry32::new(note.wrapping_mul(7919));
        let mut fault = || random.uniform() * 2.0 - 1.0;
        let faults = Faults {tunes: [fault(), fault(), fault()], cutoff: fault(), time: fault(), panning: fault(), wander: fault()};
        // free running, so no two notes begin alike
        let oscillators = core::array::from_fn(|_| Oscillator::new((fault() * 0.5 + 0.5).clamp(0.0, 0.999)));
        *self = Self {
            faults, oscillators, noise: random, spread, gain, cutoff: params.cutoff, velocity: event.velocity, gate: true,
            key: libm::log2f(frequency / 261.63), noise_level: params.noise, ..Self::default()
        };
        self.levels = self.tones(params, frequency, [0.0; 3], 0.0).map(|tone| tone.level);
        self.glide.init(frequency as f64);
        self.amp.start();
        self.filter_envelope.start();
    }

    fn stop(&mut self) {
        self.gate = false;
        self.amp.release();
        self.filter_envelope.release();
    }

    fn force_stop(&mut self) {
        self.gate = false;
        self.stopping = true;
    }

    fn start_glide(&mut self, target_frequency: f32, glide_duration: f64) {
        self.key = libm::log2f(target_frequency / 261.63);
        self.glide.glide_to(target_frequency as f64, glide_duration);
    }

    fn gate(&self) -> bool {self.gate}

    fn current_frequency(&self) -> f32 {self.glide.current_frequency() as f32}

    /// Adds to the bus of the params, `output` only tells how many samples.
    fn process(&mut self, output: [&mut [f32]; 2], block: &Block, params: &Params) -> bool {
        let frames = output[0].len();
        let mut bus = params.bus.borrow_mut();
        let [left, right] = &mut *bus;
        let setting = Setting::new(params.model, params.resonance, params.character, params.drive);
        let size = CONTROL * OVERSAMPLING;
        let chunks = left[..frames * OVERSAMPLING].chunks_mut(size).zip(right[..frames * OVERSAMPLING].chunks_mut(size));
        for (index, (left, right)) in chunks.enumerate() {
            if self.render(params, &setting, block.bpm, index * CONTROL, left, right) {return true;}
        }
        false
    }
}
