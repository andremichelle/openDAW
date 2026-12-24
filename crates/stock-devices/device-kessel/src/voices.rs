//! The voices: every channel is played by the openDrum engine of its kind, set to what opendrum-lab measured on the hardware.
//! Every channel is monophonic, a new hit cuts the ringing one without a click.

use opendrum::bell::{Bell, BellParams};
use opendrum::clap::{Clap, ClapParams};
use opendrum::cymbal::{Cymbal, CymbalParams};
use opendrum::hat::{Hat, HatParams};
use opendrum::kick::{Kick, KickParams};
use opendrum::rim::{Rim, RimParams};
use opendrum::shaker::{Shaker, ShakerParams};
use opendrum::snare::{Snare, SnareParams};
use opendrum::tom::{Tom, TomParams};

pub const CHANNELS: usize = 11;

pub const KICK: usize = 0;
pub const SNARE: usize = 1;
pub const LOW: usize = 2;
pub const MID: usize = 3;
pub const HIGH: usize = 4;
pub const RIM: usize = 5;
pub const CLAP: usize = 6;
pub const BELL: usize = 7;
pub const CYMBAL: usize = 8;
pub const OPEN: usize = 9;
pub const CLOSED: usize = 10;

const TOMS: usize = 3;
/// The most samples rendered at once.
const CHUNK: usize = 128;
// only the kick's rumble follows the tempo, and this one has none
const BPM: f32 = 120.0;
// an accent is as much louder as it says
const VELOCITY: f32 = 1.0;
// balances the channels at equal levels
const GAINS: [f32; CHANNELS] = [1.05, 1.1, 0.85, 0.85, 0.85, 0.75, 0.95, 0.85, 0.7, 0.85, 0.85];
const SECOND_GAINS: [f32; CHANNELS] = [1.05, 1.1, 0.72, 0.75, 0.7, 0.75, 0.65, 0.85, 0.7, 0.85, 0.85];
const JOIN_SECONDS: f32 = 0.001;

#[derive(Clone, Copy)]
pub struct Params {
    pub level: [f32; CHANNELS],
    pub kick_tune: f32,
    pub kick_tone: f32,
    pub kick_decay: f32,
    pub snare_tone: f32,
    pub snare_snappy: f32,
    /// Low, mid and high tom in semitones.
    pub tom_tune: [f32; TOMS],
    pub cymbal_tone: f32,
    pub cymbal_decay: f32,
    pub open_decay: f32
}

impl Default for Params {
    fn default() -> Self {
        Self {
            level: [0.75; CHANNELS], kick_tune: 0.0, kick_tone: 0.4, kick_decay: 0.5, snare_tone: 0.5, snare_snappy: 0.5,
            tom_tune: [0.0; TOMS], cymbal_tone: 0.5, cymbal_decay: 0.5, open_decay: 0.5
        }
    }
}

fn exponential(unit: f32, min: f32, max: f32) -> f32 {min * libm::powf(max / min, unit)}
fn semitones(value: f32) -> f32 {libm::exp2f(value / 12.0)}
fn squared(value: f32) -> f32 {value * value}

impl Params {
    fn kick(&self) -> KickParams {
        KickParams {
            tune: 50.0 * semitones(self.kick_tune), pitch: 26.8 + 3.4 * self.kick_tone, sweep: 0.0025, drift: 5.0,
            decay: exponential(self.kick_decay, 0.11, 3.6), click: 0.02 + 0.5 * squared(self.kick_tone),
            tone: exponential(self.kick_tone, 1000.0, 3000.0), skin: 0.15, velocity: VELOCITY, ..KickParams::default()
        }
    }

    fn snare(&self) -> SnareParams {
        SnareParams {
            tune: 172.0, ratio: 1.974, balance: 0.1 + 0.6 * self.snare_tone, pitch: 3.0, sweep: 0.004, decay: 0.21,
            level: if self.snare_snappy < 0.01 {opendrum::snare::LEVEL_OFF} else {-14.0 + 13.0 * self.snare_snappy},
            wire_decay: 0.16 + 0.12 * self.snare_snappy, width: 0.35, curve: -0.3, click: 0.1 + 0.2 * self.snare_tone, tone: 4500.0,
            velocity: VELOCITY, ..SnareParams::default()
        }
    }

    fn tom(&self, slot: usize, conga: bool) -> TomParams {
        let tuned = semitones(self.tom_tune[slot]);
        let base = TomParams {velocity: VELOCITY, ..TomParams::default()};
        if conga {
            TomParams {
                tune: [200.6, 281.3, 412.6][slot] * tuned, pitch: 1.0, sweep: 0.01, decay: [0.57, 0.3, 0.27][slot],
                noise: -48.0, ..base
            }
        } else {
            TomParams {
                tune: [89.2, 136.0, 188.2][slot] * tuned, pitch: 5.0, sweep: 0.012, drift: 1.0, decay: [0.65, 0.42, 0.33][slot],
                noise: -30.0, noise_decay: 0.25, ..base
            }
        }
    }

    fn rim(&self, claves: bool) -> RimParams {
        let base = RimParams {velocity: VELOCITY, ..RimParams::default()};
        if claves {RimParams {tune: 2422.0, ratio: 1.02, balance: 0.0, ring: 0.09, ring_high: 0.03, decay: 0.05, drive: 0.0, click: 0.0, cut: 900.0, ..base}}
        else {RimParams {tune: 476.0, ..base}}
    }

    fn clap(&self) -> ClapParams {ClapParams {velocity: VELOCITY, ..ClapParams::default()}}
    fn shaker(&self) -> ShakerParams {ShakerParams {velocity: VELOCITY, ..ShakerParams::default()}}
    fn bell(&self) -> BellParams {BellParams {velocity: VELOCITY, ..BellParams::default()}}

    fn cymbal(&self) -> CymbalParams {
        CymbalParams {tone: self.cymbal_tone, decay: exponential(self.cymbal_decay, 0.35, 2.6), velocity: VELOCITY, ..CymbalParams::default()}
    }

    fn open(&self) -> HatParams {HatParams {decay: exponential(self.open_decay, 0.12, 1.2), velocity: VELOCITY, ..HatParams::default()}}
    fn closed(&self) -> HatParams {HatParams {decay: 0.07, velocity: VELOCITY, ..HatParams::default()}}
}

/// Leads what a cut hit had reached over to the new one.
#[derive(Clone, Copy, Default)]
struct Join {begins: bool, last: f32, rest: f32}

impl Join {
    fn process(&mut self, ratio: f32, samples: &mut [f32]) {
        if self.begins {
            self.rest = self.last - samples[0];
            self.begins = false;
        }
        for value in samples.iter_mut() {
            *value += self.rest;
            self.rest *= ratio;
        }
        self.last = samples[samples.len() - 1];
    }
}

pub struct Voices {
    sample_rate: f32,
    joins: [Join; CHANNELS],
    kick: Kick,
    snare: Snare,
    toms: [Tom; TOMS],
    rim: Rim,
    clap: Clap,
    shaker: Shaker,
    bell: Bell,
    cymbal: Cymbal,
    open: Hat,
    closed: Hat,
    /// Conga instead of tom, claves instead of rim, as last hit.
    second: [bool; CHANNELS]
}

impl Voices {
    pub fn new(sample_rate: f32) -> Self {
        Self {
            sample_rate, joins: [Join::default(); CHANNELS], kick: Kick::new(sample_rate), snare: Snare::new(sample_rate), toms: core::array::from_fn(|_| Tom::new(sample_rate)),
            rim: Rim::new(sample_rate), clap: Clap::new(sample_rate), shaker: Shaker::new(sample_rate), bell: Bell::new(sample_rate),
            cymbal: Cymbal::new(sample_rate), open: Hat::new(sample_rate), closed: Hat::new(sample_rate), second: [false; CHANNELS]
        }
    }

    /// Makes one engine after the other ready, all at once are too large for the stack.
    pub fn reset(&mut self, sample_rate: f32) {
        self.sample_rate = sample_rate;
        self.joins = [Join::default(); CHANNELS];
        self.kick = Kick::new(sample_rate);
        self.snare = Snare::new(sample_rate);
        for tom in self.toms.iter_mut() {*tom = Tom::new(sample_rate);}
        self.rim = Rim::new(sample_rate);
        self.clap = Clap::new(sample_rate);
        self.shaker = Shaker::new(sample_rate);
        self.bell = Bell::new(sample_rate);
        self.cymbal = Cymbal::new(sample_rate);
        self.open = Hat::new(sample_rate);
        self.closed = Hat::new(sample_rate);
        self.second = [false; CHANNELS];
    }

    pub fn is_silent(&self) -> bool {
        self.kick.is_silent() && self.snare.is_silent() && self.toms.iter().all(|tom| tom.is_silent()) && self.rim.is_silent()
            && self.clap.is_silent() && self.shaker.is_silent() && self.bell.is_silent() && self.cymbal.is_silent()
            && self.open.is_silent() && self.closed.is_silent()
    }

    pub fn trigger(&mut self, index: usize, second: bool, velocity: f32, params: &Params) {
        self.second[index] = second;
        self.joins[index].begins = true;
        match index {
            KICK => self.kick.note_on(0, velocity, 0.0, &params.kick()),
            SNARE => self.snare.note_on(0, velocity, 0.0, &params.snare()),
            LOW | MID | HIGH => self.toms[index - LOW].note_on(0, velocity, 0.0, &params.tom(index - LOW, second)),
            RIM => self.rim.note_on(0, velocity, 0.0, &params.rim(second)),
            CLAP if second => {
                self.clap.choke();
                self.shaker.note_on(0, velocity, 0.0, &params.shaker());
            }
            CLAP => {
                self.shaker.choke();
                self.clap.note_on(0, velocity, 0.0, &params.clap());
            }
            BELL => self.bell.note_on(0, velocity, 0.0, &params.bell()),
            CYMBAL => self.cymbal.note_on(0, velocity, 0.0, &params.cymbal()),
            OPEN => self.open.note_on(0, velocity, 0.0, &params.open()),
            _ => {
                // the closed hat closes the open one
                self.open.choke();
                self.closed.note_on(0, velocity, 0.0, &params.closed());
            }
        }
    }

    /// Adds every sounding channel to `output`.
    pub fn process(&mut self, params: &Params, output: &mut [f32]) {
        for chunk in output.chunks_mut(CHUNK) {self.process_chunk(params, chunk);}
    }

    fn process_chunk(&mut self, params: &Params, output: &mut [f32]) {
        let mut rendered = [0.0; CHUNK];
        let rendered = &mut rendered[..output.len()];
        let ratio = libm::expf(-1.0 / (JOIN_SECONDS * self.sample_rate));
        let gain = |index: usize, second: bool| (if second {SECOND_GAINS[index]} else {GAINS[index]}) * squared(params.level[index]);
        macro_rules! add {
            ($engine:expr, $channel:expr, $second:expr, $params:expr $(, $bpm:expr)?) => {
                if $engine.is_silent() {
                    if !$second {self.joins[$channel] = Join::default();}
                } else {
                    $engine.process(&$params, $($bpm,)? rendered);
                    if $second == self.second[$channel] {self.joins[$channel].process(ratio, rendered);}
                    let gain = gain($channel, $second);
                    for (sum, value) in output.iter_mut().zip(rendered.iter()) {*sum += *value * gain;}
                }
            };
        }
        add!(self.kick, KICK, false, params.kick(), BPM);
        add!(self.snare, SNARE, false, params.snare());
        for (slot, tom) in self.toms.iter_mut().enumerate() {
            let second = self.second[LOW + slot];
            add!(tom, LOW + slot, second, params.tom(slot, second));
        }
        let claves = self.second[RIM];
        add!(self.rim, RIM, claves, params.rim(claves));
        add!(self.clap, CLAP, false, params.clap());
        add!(self.shaker, CLAP, true, params.shaker());
        add!(self.bell, BELL, false, params.bell());
        add!(self.cymbal, CYMBAL, false, params.cymbal());
        add!(self.open, OPEN, false, params.open());
        add!(self.closed, CLOSED, false, params.closed());
    }
}
