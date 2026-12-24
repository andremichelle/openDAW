//! The sound: three oscillators through one resonant low pass and one amplifier, moved by an envelope and an LFO.

use dsp::osc::{BandLimitedOscillator, ClassicWaveform};
use dsp::svf::{Svf, SvfCoefficients};

pub const OSCILLATORS: usize = 3;
pub const ALL: u32 = 0b111;

const LOWEST: f32 = 27.5;
const GLIDE_SECONDS: f32 = 0.035;
const FADE_SECONDS: f32 = 0.002;
const EG_OCTAVES: f32 = 6.0;
const LFO_OCTAVES: f32 = 3.0;
const LFO_SEMITONES: f32 = 12.0;
const MIX: f32 = 0.33;
const INPUT_DRIVE: f32 = 1.6;
const OUTPUT_GAIN: f32 = 0.75;
const SILENT: f32 = 0.0001;
const CONTROL: usize = 16;

#[derive(Clone, Copy)]
pub struct Params {
    pub peak: f32,
    pub cutoff: f32,
    pub attack: f32,
    pub decay: f32,
    pub eg_int: f32,
    pub lfo_rate: f32,
    pub lfo_int: f32,
    pub pitch: [f32; OSCILLATORS],
    pub square: [bool; OSCILLATORS],
    pub mute: [bool; OSCILLATORS],
    pub lfo_amp: bool,
    pub lfo_pitch: bool,
    pub lfo_cutoff: bool,
    pub lfo_square: bool,
    pub sustain: bool,
    pub amp_eg: bool
}

impl Default for Params {
    fn default() -> Self {
        Self {
            peak: 0.35, cutoff: 0.45, attack: 0.0, decay: 0.45, eg_int: 0.35, lfo_rate: 0.45, lfo_int: 0.0, pitch: [0.0, 0.1, -12.0],
            square: [false; OSCILLATORS], mute: [false; OSCILLATORS], lfo_amp: false, lfo_pitch: false, lfo_cutoff: true,
            lfo_square: false, sustain: false, amp_eg: true
        }
    }
}

#[derive(Clone, Copy)]
struct Oscillator {
    wave: BandLimitedOscillator,
    note: f32,
    target: f32,
    /// Seconds until the gate closes.
    gate: f32,
    sounding: bool,
    level: f32
}

pub struct Voice {
    sample_rate: f32,
    oscillators: [Oscillator; OSCILLATORS],
    envelope: f32,
    rising: bool,
    // the amplifier when the envelope does not move it
    open: f32,
    lfo: f32,
    cutoff: f32,
    filter: Svf
}

fn exponential(unit: f32, min: f32, max: f32) -> f32 {min * libm::powf(max / min, unit)}

impl Voice {
    pub fn new(sample_rate: f32) -> Self {
        let oscillator = Oscillator {
            wave: BandLimitedOscillator::new(sample_rate), note: 0.0, target: 0.0, gate: 0.0, sounding: false, level: 0.0
        };
        Self {
            sample_rate, oscillators: [oscillator; OSCILLATORS], envelope: 0.0, rising: false, open: 0.0, lfo: 0.0, cutoff: 0.0,
            filter: Svf::default()
        }
    }

    pub fn is_silent(&self) -> bool {!self.rising && !self.is_gated() && self.envelope < SILENT && self.open < SILENT}

    fn is_gated(&self) -> bool {self.oscillators.iter().any(|oscillator| oscillator.gate > 0.0)}

    /// Plays `note` (semitones above A0) on the oscillators of `mask` for `gate` seconds. Legato glides there and
    /// leaves the envelope and the LFO running.
    pub fn trigger(&mut self, mask: u32, note: f32, gate: f32, legato: bool, params: &Params) {
        let legato = legato && !self.is_silent();
        // what only rang out ends with the new note
        if !legato {
            for (index, oscillator) in self.oscillators.iter_mut().enumerate() {
                if mask >> index & 1 == 0 && oscillator.gate <= 0.0 {oscillator.sounding = false;}
            }
        }
        for oscillator in self.oscillators.iter_mut().enumerate().filter(|(index, _)| mask >> index & 1 == 1).map(|(_, value)| value) {
            oscillator.target = note;
            if !legato || !oscillator.sounding {oscillator.note = note;}
            oscillator.gate = gate;
            oscillator.sounding = true;
        }
        if legato {return;}
        self.rising = true;
        if params.lfo_square {self.lfo = 0.0;}
    }

    pub fn release(&mut self, mask: u32) {
        for (index, oscillator) in self.oscillators.iter_mut().enumerate() {
            if mask >> index & 1 == 1 {oscillator.gate = 0.0;}
        }
    }

    /// Adds mono to `output`.
    pub fn process(&mut self, params: &Params, output: &mut [f32]) {
        let rate = self.sample_rate;
        let step = 1.0 / rate;
        let block = CONTROL as f32;
        let glide = 1.0 - libm::expf(-block / (GLIDE_SECONDS * rate));
        let fade = step / FADE_SECONDS;
        let attack = step / exponential(params.attack, 0.002, 1.5);
        let decay = libm::expf(-1.0 / (exponential(params.decay, 0.02, 2.0) * rate));
        let lfo_step = exponential(params.lfo_rate, 0.1, 40.0) * step * block;
        let q = exponential(params.peak, 0.6, 14.0);
        // a strong peak takes level from the rest, as the filter of this kind does
        let gain = OUTPUT_GAIN / (1.0 + params.peak * 0.8);
        for chunk in output.chunks_mut(CONTROL) {
            let frames = chunk.len();
            let triangle = 1.0 - 4.0 * libm::fabsf(self.lfo - 0.5);
            let wave = if params.lfo_square {if self.lfo < 0.5 {1.0} else {-1.0}} else {triangle} * params.lfo_int;
            self.lfo += lfo_step;
            self.lfo -= libm::floorf(self.lfo);
            let bend = if params.lfo_pitch {wave * params.lfo_int * LFO_SEMITONES} else {0.0};
            let tremolo = if params.lfo_amp {1.0 - (params.lfo_int - wave) * 0.5} else {1.0};
            let mut mix = [0.0; CONTROL];
            for (index, oscillator) in self.oscillators.iter_mut().enumerate() {
                oscillator.note += (oscillator.target - oscillator.note) * glide;
                let open = if oscillator.sounding && !params.mute[index] {1.0} else {0.0};
                if open == 0.0 && oscillator.level == 0.0 {continue;}
                let frequency = LOWEST * libm::powf(2.0, (oscillator.note + params.pitch[index] + bend) / 12.0);
                let waveform = if params.square[index] {ClassicWaveform::Square} else {ClassicWaveform::Saw};
                let mut wave = [0.0; CONTROL];
                oscillator.wave.generate(&mut wave, frequency.min(rate * 0.4), waveform, 0, frames);
                for (sum, value) in mix.iter_mut().zip(wave) {
                    oscillator.level += (open - oscillator.level).clamp(-fade, fade);
                    *sum += value * oscillator.level * MIX;
                }
            }
            let gated = self.is_gated();
            for oscillator in &mut self.oscillators {oscillator.gate -= step * frames as f32;}
            let octaves = params.eg_int * self.envelope * EG_OCTAVES + if params.lfo_cutoff {wave * LFO_OCTAVES} else {0.0};
            let target = exponential(params.cutoff, 40.0, 9000.0) * libm::powf(2.0, octaves);
            // the first note starts at its cutoff
            self.cutoff = if self.cutoff == 0.0 {target} else {self.cutoff + (target - self.cutoff) * 0.5};
            let coefficients = SvfCoefficients::new(self.cutoff.min(18_000.0), q, rate);
            for (output, value) in chunk.iter_mut().zip(mix) {
                if self.rising {
                    self.envelope += attack;
                    if self.envelope >= 1.0 {
                        self.envelope = 1.0;
                        self.rising = false;
                    }
                } else if !(params.sustain && gated) {
                    self.envelope *= decay;
                }
                self.open += (if gated {1.0} else {0.0} - self.open).clamp(-fade, fade);
                let amp = if params.amp_eg {self.envelope} else {self.open};
                let filtered = self.filter.process(libm::tanhf(value * INPUT_DRIVE), &coefficients).low;
                *output += libm::tanhf(filtered) * amp * tremolo * gain;
            }
        }
        if self.is_silent() {
            self.envelope = 0.0;
            self.cutoff = 0.0;
            self.filter.reset();
            for oscillator in &mut self.oscillators {
                oscillator.sounding = false;
                oscillator.level = 0.0;
            }
        }
    }
}
