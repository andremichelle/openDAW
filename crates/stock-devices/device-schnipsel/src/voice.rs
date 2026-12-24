//! One part's sound: a sample read at a changing speed, a filter and two envelopes.

use dsp::svf::{Svf, SvfCoefficients};
use math::Pcm;

/// The knobs a motion sequence can move, in the order of the packed words.
pub const KNOBS: usize = 11;
pub const START: usize = 0;
pub const LENGTH: usize = 1;
pub const HI_CUT: usize = 2;
pub const SPEED: usize = 3;
pub const PITCH_INT: usize = 4;
pub const PITCH_ATTACK: usize = 5;
pub const PITCH_DECAY: usize = 6;
pub const LEVEL: usize = 7;
pub const PAN: usize = 8;
pub const ATTACK: usize = 9;
pub const DECAY: usize = 10;

pub type Knobs = [f32; KNOBS];
pub const DEFAULTS: Knobs = [0.0, 1.0, 1.0, 0.0, 0.0, 0.0, 0.4, 0.8, 0.0, 0.0, 1.0];

const CONTROL: usize = 16;
const PITCH_RANGE: f32 = 36.0;
const LOWEST_CUT: f32 = 60.0;
const CUT_OCTAVES: f32 = 8.4;
const FADE_SECONDS: f32 = 0.004;
const SMOOTH_SECONDS: f32 = 0.002;
const SILENT: f32 = 0.0001;

fn attack_seconds(unit: f32) -> f32 {unit * unit * 2.0}
fn decay_seconds(unit: f32) -> f32 {0.004 * libm::expf(unit * 6.2)}

/// Rises to 1 and falls again, a decay at its end stays.
fn envelope(time: f32, attack: f32, decay: f32) -> f32 {
    let attack = attack_seconds(attack);
    if time < attack {return time / attack;}
    if decay >= 0.9995 {return 1.0;}
    libm::expf(-(time - attack) / decay_seconds(decay))
}

#[derive(Clone, Copy)]
pub struct Trigger {
    pub velocity: f32,
    pub backwards: bool,
    pub looped: bool,
    /// Seconds of silence before the sample.
    pub delay: f32,
    /// Counts up over all parts, the lowest is the oldest.
    pub order: u32,
    /// The note that holds a loop, none for a step.
    pub note: Option<u32>
}

pub struct Voice {
    trigger: Trigger,
    active: bool,
    fresh: bool,
    fading: bool,
    fade: f32,
    position: f64,
    begin: f64,
    end: f64,
    time: f32,
    filters: [Svf; 2],
    gains: [f32; 2],
    // what sounded last, faded out under a new start
    last: [f32; 2],
    rest: [f32; 2]
}

impl Default for Voice {
    fn default() -> Self {Self::new()}
}

impl Voice {
    pub fn new() -> Self {
        Self {
            trigger: Trigger {velocity: 0.0, backwards: false, looped: false, delay: 0.0, order: 0, note: None},
            active: false, fresh: false, fading: false, fade: 0.0, position: 0.0, begin: 0.0, end: 0.0, time: 0.0,
            filters: [Svf::default(); 2], gains: [0.0; 2], last: [0.0; 2], rest: [0.0; 2]
        }
    }

    pub fn is_active(&self) -> bool {self.active || self.rest[0].abs() + self.rest[1].abs() > SILENT}
    pub fn is_playing(&self) -> bool {self.active && !self.fading}
    pub fn order(&self) -> u32 {self.trigger.order}

    pub fn start(&mut self, trigger: Trigger) {
        self.rest = [self.rest[0] + self.last[0], self.rest[1] + self.last[1]];
        self.last = [0.0; 2];
        self.trigger = trigger;
        self.active = true;
        self.fresh = true;
        self.fading = false;
        self.fade = 1.0;
        self.time = -trigger.delay;
        self.filters = [Svf::default(); 2];
    }

    pub fn fade_out(&mut self) {self.fading = true;}

    /// Letting go of a key ends the loop it started.
    pub fn release(&mut self, note: u32) {
        if self.trigger.looped && self.trigger.note == Some(note) {self.fade_out();}
    }

    fn finish(&mut self) {
        self.active = false;
        self.rest = [self.rest[0] + self.last[0], self.rest[1] + self.last[1]];
        self.last = [0.0; 2];
    }

    /// Ends a voice whose sample is gone.
    pub fn stop(&mut self) {if self.active {self.finish();}}

    fn place(&mut self, knobs: &Knobs, frames: usize) {
        let total = frames as f64;
        self.begin = (knobs[START] as f64 * total).min(total - 1.0).max(0.0);
        self.end = (self.begin + (knobs[LENGTH] as f64 * total).max(1.0)).min(total);
        self.position = if self.trigger.backwards {self.end} else {self.begin};
        self.fresh = false;
    }

    /// Adds the part to `output`. `rate` is the sample's rate over the output's.
    pub fn process<T: Pcm>(&mut self, knobs: &Knobs, muted: bool, planes: [&[T]; 2], rate: f32, sample_rate: f32, output: [&mut [f32]; 2]) {
        let [left, right] = output;
        let smooth = 1.0 - libm::expf(-1.0 / (SMOOTH_SECONDS * sample_rate));
        let fade = 1.0 / (FADE_SECONDS * sample_rate);
        for (left, right) in left.chunks_mut(CONTROL).zip(right.chunks_mut(CONTROL)) {
            let sounding = self.active && self.time >= 0.0;
            if sounding && self.fresh {
                if planes[0].is_empty() {self.finish();} else {
                    self.place(knobs, planes[0].len());
                    self.gains = self.targets(knobs, muted);
                }
            }
            let bend = knobs[PITCH_INT] * envelope(self.time.max(0.0), knobs[PITCH_ATTACK], knobs[PITCH_DECAY]) * PITCH_RANGE;
            let speed = rate as f64 * libm::exp2f((knobs[SPEED] + bend) / 12.0) as f64;
            let speed = if self.trigger.backwards {-speed} else {speed};
            let open = knobs[HI_CUT] >= 0.9995;
            let cut = SvfCoefficients::new(LOWEST_CUT * libm::exp2f(knobs[HI_CUT] * CUT_OCTAVES), 0.707, sample_rate);
            let targets = self.targets(knobs, muted);
            for (left, right) in left.iter_mut().zip(right.iter_mut()) {
                if self.active && sounding {
                    let mut values = self.read(planes);
                    for (index, value) in values.iter_mut().enumerate() {
                        let low = self.filters[index].process(*value, &cut).low;
                        if !open {*value = low;}
                        self.gains[index] += (targets[index] - self.gains[index]) * smooth;
                        *value *= self.gains[index] * self.fade;
                    }
                    self.last = values;
                    *left += values[0];
                    *right += values[1];
                    if self.fading {self.fade -= fade;}
                    self.advance(speed);
                    if self.fade <= 0.0 {
                        self.active = false;
                        self.last = [0.0; 2];
                    }
                }
                *left += self.rest[0];
                *right += self.rest[1];
                self.rest = [self.rest[0] * (1.0 - smooth), self.rest[1] * (1.0 - smooth)];
            }
            self.time += left.len() as f32 / sample_rate;
            // a sound that has died away makes room
            if self.active && self.time > attack_seconds(knobs[ATTACK]) && envelope(self.time, knobs[ATTACK], knobs[DECAY]) < SILENT {self.finish();}
        }
    }

    fn targets(&self, knobs: &Knobs, muted: bool) -> [f32; 2] {
        if muted {return [0.0; 2];}
        let gain = knobs[LEVEL] * knobs[LEVEL] * self.trigger.velocity * envelope(self.time.max(0.0) + SMOOTH_SECONDS * 0.2, knobs[ATTACK], knobs[DECAY]);
        [gain * (1.0 - knobs[PAN]).min(1.0), gain * (1.0 + knobs[PAN]).min(1.0)]
    }

    fn read<T: Pcm>(&self, planes: [&[T]; 2]) -> [f32; 2] {
        let index = self.position as usize;
        let blend = (self.position - index as f64) as f32;
        planes.map(|plane| {
            let at = |index: usize| plane.get(index).map_or(0.0, |value| value.to_f32());
            at(index) + (at(index + 1) - at(index)) * blend
        })
    }

    fn advance(&mut self, speed: f64) {
        self.position += speed;
        let length = self.end - self.begin;
        if self.position < self.end && self.position >= self.begin {return;}
        // the first sample of a reversed one sits on its end
        if speed < 0.0 && self.position >= self.begin {return;}
        if self.trigger.looped {
            let offset = (self.position - self.begin) % length;
            self.position = self.begin + if offset < 0.0 {offset + length} else {offset};
        } else {
            self.finish();
        }
    }
}
