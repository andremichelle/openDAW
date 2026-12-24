//! A track: its knobs, its notes and what they pass before the mix.

use dsp::capacitor_envelope::Times;
use dsp::svf::{Svf, SvfCoefficients};
use dsp::tape_effects::saturate;
use dsp::toy_tones::{Machine, KNOBS};
use crate::drum::{DrumTone, Drums};
use crate::melody::{MelodyTone, MelodyVoice, Note};

pub const TRACKS: usize = 8;
pub const KICK: usize = 0;
pub const BASS: usize = 4;
pub const MELODY: usize = 5;
pub const ARP: usize = 6;
pub const CHORD: usize = 7;

const NOTES: usize = 9;
/// Notes that may sound before the oldest makes room.
const ROOM: usize = 6;

#[derive(Default)]
pub struct Track {
    pub sound: usize,
    pub knobs: [f32; KNOBS],
    pub attack: f32,
    pub decay: f32,
    pub dark: f32,
    pub dirt: f32,
    pub octave: i32,
    pub hall: f32,
    pub echo: f32,
    pub pan: f32,
    pub level: f32,
    /// more reverb, until the next step
    pub throw: f32,
    /// the loudest since the last look
    pub peak: f32,
    pub count: u32,
    last_hertz: f32,
    notes: [MelodyVoice; NOTES],
    filters: [Svf; 2]
}

impl Track {
    /// Whether a note sounds.
    pub fn is_active(&self) -> bool {self.notes.iter().any(MelodyVoice::is_active)}

    /// What its drum sounds like now.
    pub fn drum(&self) -> DrumTone {DrumTone {sound: self.sound, knobs: self.knobs, attack: self.attack, decay: self.decay}}

    pub fn count_hit(&mut self) {self.count = self.count.wrapping_add(1);}

    /// `again` is true for the first of what begins at once.
    pub fn play(&mut self, note: Note, again: bool) {
        if again {self.count = self.count.wrapping_add(1);}
        let held = self.notes.iter().filter(|voice| voice.is_active()).count();
        if held >= ROOM {
            let oldest = self.notes.iter_mut().filter(|voice| voice.is_active()).max_by(|first, second| first.age.total_cmp(&second.age));
            if let Some(voice) = oldest {voice.stop();}
        }
        let free = self.notes.iter().position(|voice| !voice.is_active()).unwrap_or(self.count as usize % NOTES);
        let machine = Machine::from_index(self.sound as i32);
        self.notes[free] = MelodyVoice::start(machine, &self.knobs, &note, self.count.wrapping_mul(31).wrapping_add(free as u32));
        self.last_hertz = note.hertz;
    }

    /// The pitch of the last note, 0 before the first.
    pub fn last_hertz(&self) -> f32 {self.last_hertz}

    /// How many notes a hand holds.
    pub fn held(&self) -> usize {self.notes.iter().filter(|voice| voice.is_held()).count()}

    pub fn release(&mut self, id: u32) {
        for voice in self.notes.iter_mut().filter(|voice| voice.id == id && voice.is_held()) {voice.release();}
    }

    pub fn silence(&mut self) {
        self.notes = Default::default();
        self.filters = Default::default();
        self.throw = 0.0;
        self.peak = 0.0;
        self.last_hertz = 0.0;
    }

    fn times(&self) -> Times {
        Times {
            attack: 0.002 * libm::exp2f(self.attack * 10.0), decay: 0.09 * libm::exp2f(self.decay * 6.0),
            sustain: self.decay * 0.9, release: 0.07 * libm::exp2f(self.decay * 6.0)
        }
    }

    /// Writes its sound, before level and place, at most `CHUNK` samples. The first tracks are the drums.
    pub fn render(&mut self, drums: Option<(&mut Drums, usize, f32)>, sample_rate: f32, left: &mut [f32], right: &mut [f32]) {
        left.fill(0.0);
        right.fill(0.0);
        if let Some((drums, drum, bpm)) = drums {
            drums.render(drum, &self.drum(), bpm, sample_rate, left);
            right.copy_from_slice(left);
        }
        let tone = MelodyTone {knobs: self.knobs, times: self.times()};
        for voice in self.notes.iter_mut().filter(|voice| voice.is_active()) {voice.render(&tone, sample_rate, left, right);}
        let drive = 1.0 + self.dirt * self.dirt * 14.0;
        let gain = 1.0 / libm::powf(drive, 0.55);
        let setting = SvfCoefficients::new((18_000.0 * libm::exp2f(-self.dark * 7.2)).min(sample_rate * 0.42), 0.75, sample_rate);
        for (side, samples) in [left, right].into_iter().enumerate() {
            for sample in samples.iter_mut() {
                if self.dirt > 0.01 {*sample = saturate(*sample * drive) * gain;}
                if self.dark > 0.01 {*sample = self.filters[side].process(*sample, &setting).low;}
                self.peak = self.peak.max(sample.abs());
            }
        }
    }
}
