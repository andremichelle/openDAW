//! One note of the four instruments: a small sound machine under an envelope.

use dsp::capacitor_envelope::{Envelope, Times};
use dsp::toy_tones::{Machine, Tone, KNOBS};

/// Samples between two updates of what moves.
const CONTROL: usize = 16;

/// What an instrument sounds like now.
pub struct MelodyTone {
    pub knobs: [f32; KNOBS],
    pub times: Times
}

pub struct Note {
    /// 0 for a step
    pub id: u32,
    pub hertz: f32,
    pub loud: f32,
    pub seconds: f32,
    /// where it slides in from and the seconds it takes
    pub slide: Option<(f32, f32)>,
    /// octaves it is bent away at first
    pub bend: f32
}

#[derive(Clone, Copy, Default)]
pub struct MelodyVoice {
    pub id: u32,
    active: bool,
    tone: Tone,
    envelope: Envelope,
    hertz: f32,
    // octaves away from it
    away: f32,
    back: f32,
    loud: f32,
    level: f32,
    left: f32,
    pub age: f32,
    stopping: bool,
    gate: bool
}

impl MelodyVoice {
    pub fn start(machine: Machine, knobs: &[f32; KNOBS], note: &Note, seed: u32) -> Self {
        let (away, back) = match note.slide {
            Some((from, seconds)) if from > 0.0 => (libm::log2f(from / note.hertz), seconds),
            _ => (note.bend, 0.07)
        };
        let mut voice = Self {
            id: note.id, active: true, tone: Tone::new(machine, seed, knobs), hertz: note.hertz, away, back,
            loud: note.loud * (0.3 + 0.7 * note.loud), left: note.seconds, gate: true, ..Self::default()
        };
        voice.envelope.start();
        voice
    }

    pub fn is_active(&self) -> bool {self.active}
    pub fn is_held(&self) -> bool {self.active && self.gate && !self.stopping}
    pub fn hertz(&self) -> f32 {self.hertz * libm::exp2f(self.away)}

    pub fn release(&mut self) {
        self.gate = false;
        self.envelope.release();
    }

    /// Ends it at once, without a click.
    pub fn stop(&mut self) {self.stopping = true;}

    /// Adds its sound.
    pub fn render(&mut self, tone: &MelodyTone, sample_rate: f32, left: &mut [f32], right: &mut [f32]) {
        for (left, right) in left.chunks_mut(CONTROL).zip(right.chunks_mut(CONTROL)) {
            let seconds = left.len() as f32 / sample_rate;
            self.left -= seconds;
            if self.gate && self.left <= 0.0 {self.release();}
            let envelope = self.envelope.advance(seconds, &tone.times, 1.0);
            let level = if self.stopping {self.level * 0.8} else {envelope * self.loud};
            self.tone.render(self.hertz(), &tone.knobs, sample_rate, [self.level, level], left, right);
            self.away *= libm::expf(-seconds / (self.back * 0.4));
            self.level = level;
            self.age += seconds;
            if self.stopping && level < 1.0e-3 || self.envelope.is_idle() {
                self.active = false;
                return;
            }
        }
    }
}
