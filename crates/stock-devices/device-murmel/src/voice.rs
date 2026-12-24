//! One note: a sound machine under an envelope.

use core::cell::Cell;
use abi::{Block, EventRecord};
use dsp::capacitor_envelope::{Envelope, Times};
use voicing::Voice;
use dsp::toy_tones::{Machine, Tone, KNOBS};

/// Samples between two updates of what moves.
const CONTROL: usize = 16;

pub struct Params {
    pub sample_rate: f32,
    pub machine: Machine,
    /// the knobs as the wobble moves them now
    pub knobs: [f32; KNOBS],
    pub times: Times,
    /// octaves the wobble bends all notes
    pub bend: f32,
    /// counts the notes, no two begin alike
    pub notes: Cell<u32>
}

#[derive(Clone, Copy, Default)]
pub struct ToyVoice {
    tone: Tone,
    envelope: Envelope,
    knobs: [f32; KNOBS],
    frequency: f32,
    loud: f32,
    level: f32,
    gate: bool,
    stopping: bool
}

impl ToyVoice {
    pub fn level(&self) -> f32 {self.envelope.value()}
}

impl Voice for ToyVoice {
    type Shared = Params;

    fn start(&mut self, event: &EventRecord, frequency: f32, gain: f32, _spread: f32, _unison: usize, params: &Params) {
        params.notes.set(params.notes.get().wrapping_add(1));
        *self = Self {
            tone: Tone::new(params.machine, params.notes.get(), &params.knobs), knobs: params.knobs, frequency, gate: true,
            loud: gain * (0.25 + 0.75 * event.velocity * event.velocity), ..Self::default()
        };
        self.envelope.start();
    }

    fn stop(&mut self) {
        self.gate = false;
        self.envelope.release();
    }

    fn force_stop(&mut self) {
        self.gate = false;
        self.stopping = true;
    }

    fn start_glide(&mut self, target_frequency: f32, _glide_duration: f64) {self.frequency = target_frequency;}

    fn gate(&self) -> bool {self.gate}

    fn current_frequency(&self) -> f32 {self.frequency}

    fn process(&mut self, output: [&mut [f32]; 2], _block: &Block, params: &Params) -> bool {
        let [left, right] = output;
        let frequency = self.frequency * libm::exp2f(params.bend);
        for (left, right) in left.chunks_mut(CONTROL).zip(right.chunks_mut(CONTROL)) {
            for (knob, target) in self.knobs.iter_mut().zip(params.knobs) {*knob += (target - *knob) * 0.15;}
            let envelope = self.envelope.advance(left.len() as f32 / params.sample_rate, &params.times, 1.0);
            let level = if self.stopping {self.level * 0.8} else {envelope * self.loud};
            self.tone.render(frequency, &self.knobs, params.sample_rate, [self.level, level], left, right);
            self.level = level;
            // cut without a click
            if self.stopping && level < 1.0e-3 || self.envelope.is_idle() {return true;}
        }
        false
    }
}
