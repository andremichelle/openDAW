//! The voices: decaying sines for the drums, filtered noise for snare, clap and maracas, six squares for the metal.
//! Every channel is monophonic, a new hit cuts the ringing one without a click.

use core::f32::consts::TAU;
use dsp::noise::WhiteNoise;
use dsp::svf::{Svf, SvfCoefficients};
use opendrum::common::square;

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

const METAL: [f32; 6] = [205.3, 304.4, 369.6, 522.7, 540.0, 800.0];
const SILENCE: f32 = 0.0001;

#[derive(Clone, Copy)]
pub struct Params {
    pub level: [f32; CHANNELS],
    pub kick_tune: f32,
    pub kick_tone: f32,
    pub kick_decay: f32,
    pub snare_tone: f32,
    pub snare_snappy: f32,
    /// Low, mid and high tom in semitones.
    pub tom_tune: [f32; 3],
    pub cymbal_tone: f32,
    pub cymbal_decay: f32,
    pub open_decay: f32
}

impl Default for Params {
    fn default() -> Self {
        Self {
            level: [0.75; CHANNELS], kick_tune: 0.0, kick_tone: 0.4, kick_decay: 0.5, snare_tone: 0.5, snare_snappy: 0.5,
            tom_tune: [0.0; 3], cymbal_tone: 0.5, cymbal_decay: 0.5, open_decay: 0.5
        }
    }
}

/// A level that falls by the same ratio every sample.
#[derive(Clone, Copy, Default)]
struct Fall {level: f32, ratio: f32}

impl Fall {
    /// `time` is the seconds to 1/e.
    fn new(level: f32, time: f32, sample_rate: f32) -> Self {
        Self {level, ratio: libm::expf(-1.0 / (time * sample_rate))}
    }

    #[inline]
    fn next(&mut self) -> f32 {
        let level = self.level;
        self.level *= self.ratio;
        level
    }
}

#[derive(Clone, Copy, Default)]
struct Channel {
    active: bool,
    /// Conga, clave or maracas instead of tom, rim or clap.
    second: bool,
    velocity: f32,
    elapsed: u32,
    phases: [f32; 2],
    falls: [Fall; 4],
    frequency: f32,
    noise: WhiteNoise,
    filters: [Svf; 2],
    last: f32,
    tail: f32
}

impl Channel {
    #[inline]
    fn sine(&mut self, index: usize, step: f32) -> f32 {
        let value = libm::sinf(self.phases[index] * TAU);
        self.phases[index] += step;
        if self.phases[index] >= 1.0 {self.phases[index] -= 1.0;}
        value
    }

    fn is_faded(&self) -> bool {
        self.falls.iter().all(|fall| fall.level < SILENCE) && libm::fabsf(self.tail) < SILENCE
    }
}

pub struct Voices {
    sample_rate: f32,
    channels: [Channel; CHANNELS],
    metal: [f32; 6],
    tail_ratio: f32,
    hits: u32,
    clap: SvfCoefficients,
    maracas: SvfCoefficients,
    snare: SvfCoefficients,
    tom: SvfCoefficients,
    rim: SvfCoefficients,
    bell: SvfCoefficients,
    metal_low: SvfCoefficients,
    metal_high: SvfCoefficients,
    hat: SvfCoefficients
}

impl Voices {
    pub fn new(sample_rate: f32) -> Self {
        let filter = |cutoff: f32, q: f32| SvfCoefficients::new(cutoff, q, sample_rate);
        Self {
            sample_rate, channels: [Channel::default(); CHANNELS], metal: [0.0; 6],
            tail_ratio: libm::expf(-1.0 / (0.001 * sample_rate)), hits: 0,
            clap: filter(1100.0, 1.4), maracas: filter(6500.0, 0.7), snare: filter(1800.0, 0.7), tom: filter(500.0, 0.7),
            rim: filter(500.0, 0.7), bell: filter(1400.0, 0.9), metal_low: filter(3440.0, 1.6),
            metal_high: filter(8000.0, 1.6), hat: filter(7500.0, 0.8)
        }
    }

    pub fn is_silent(&self) -> bool {self.channels.iter().all(|channel| !channel.active)}

    pub fn trigger(&mut self, index: usize, second: bool, velocity: f32, params: &Params) {
        let rate = self.sample_rate;
        self.hits = self.hits.wrapping_add(1);
        // the closed hat closes the open one
        if index == CLOSED && self.channels[OPEN].active {
            for fall in self.channels[OPEN].falls.iter_mut() {fall.ratio = libm::expf(-1.0 / (0.004 * rate));}
        }
        let hits = self.hits;
        let channel = &mut self.channels[index];
        let tail = channel.last;
        *channel = Channel {active: true, second, velocity, tail, last: tail, ..Channel::default()};
        channel.noise.reset(hits.wrapping_mul(0x9E37_79B9));
        let fall = |level: f32, time: f32| Fall::new(level, time, rate);
        let semitones = |value: f32| libm::exp2f(value / 12.0);
        match index {
            KICK => {
                channel.frequency = 49.0 * semitones(params.kick_tune);
                channel.falls = [fall(1.0, 0.035 * libm::powf(16.0, params.kick_decay)), Fall::new(1.0, 0.007, rate),
                    fall(0.15 + params.kick_tone, 0.0015), Fall::default()];
            }
            SNARE => channel.falls = [
                fall(1.0 - 0.7 * params.snare_tone, 0.055), fall(0.3 + 0.7 * params.snare_tone, 0.032),
                fall(params.snare_snappy, 0.035 + 0.06 * params.snare_snappy), Fall::default()
            ],
            LOW | MID | HIGH => {
                let slot = index - LOW;
                let base = if second {[185.0, 275.0, 405.0]} else {[88.0, 131.0, 184.0]};
                let time = if second {[0.075, 0.058, 0.042]} else {[0.15, 0.115, 0.09]};
                channel.frequency = base[slot] * semitones(params.tom_tune[slot]);
                channel.falls = [fall(1.0, time[slot]), Fall::new(if second {0.05} else {0.35}, 0.03, rate),
                    fall(if second {0.0} else {0.12}, 0.07), Fall::default()];
            }
            RIM => channel.falls = if second {[fall(1.0, 0.016), Fall::default(), Fall::default(), Fall::default()]}
                else {[fall(1.0, 0.006), fall(0.8, 0.009), Fall::default(), Fall::default()]},
            // the claps restart the first fall while they last, the second is the room
            CLAP => channel.falls = if second {[fall(1.0, 0.016), Fall::default(), Fall::default(), Fall::default()]}
                else {[fall(1.0, 0.004), fall(0.22, 0.09), Fall::default(), Fall::default()]},
            BELL => channel.falls = [fall(0.6, 0.012), fall(0.5, 0.12), Fall::default(), Fall::default()],
            CYMBAL => {
                let time = 0.12 * libm::powf(7.0, params.cymbal_decay);
                channel.falls = [fall(1.0 - 0.8 * params.cymbal_tone, time), fall(0.2 + 0.8 * params.cymbal_tone, time * 0.6),
                    fall(0.8, 0.03), Fall::default()];
            }
            OPEN => channel.falls = [fall(1.0, 0.05 * libm::powf(7.0, params.open_decay)), Fall::default(), Fall::default(), Fall::default()],
            _ => channel.falls = [fall(1.0, 0.018), Fall::default(), Fall::default(), Fall::default()]
        }
    }

    /// Adds every sounding channel to `output`.
    pub fn process(&mut self, params: &Params, output: &mut [f32]) {
        for index in KICK..=CLAP {
            if self.channels[index].active {self.process_drum(index, GAINS[index] * squared(params.level[index]), output);}
        }
        if self.channels[BELL..].iter().any(|channel| channel.active) {self.process_metal(params, output);}
        for channel in self.channels.iter_mut() {
            if channel.active && channel.is_faded() {*channel = Channel::default();}
        }
    }

    fn process_drum(&mut self, index: usize, gain: f32, output: &mut [f32]) {
        let rate = self.sample_rate;
        let tail_ratio = self.tail_ratio;
        let (clap, maracas, snare, tom, rim) = (self.clap, self.maracas, self.snare, self.tom, self.rim);
        let gap = (0.0105 * rate) as u32;
        let channel = &mut self.channels[index];
        for value in output.iter_mut() {
            let raw = match index {
                KICK => {
                    let bend = channel.falls[1].next();
                    let step = channel.frequency * (1.0 + 2.2 * bend) / rate;
                    let body = channel.sine(0, step) * channel.falls[0].next();
                    let click = channel.noise.next() * 0.3 + 0.7;
                    // a soft ceiling thickens the loud start
                    libm::tanhf(1.4 * body) * 0.8 + click * channel.falls[2].next() * 0.7
                }
                SNARE => {
                    let low = channel.sine(0, 182.0 / rate) * channel.falls[0].next();
                    let high = channel.sine(1, 332.0 / rate) * channel.falls[1].next();
                    let noise = channel.noise.next() * channel.falls[2].next();
                    0.6 * (low + high) + 0.9 * channel.filters[0].process(noise, &snare).high
                }
                LOW | MID | HIGH => {
                    let step = channel.frequency * (1.0 + channel.falls[1].next()) / rate;
                    let body = channel.sine(0, step) * channel.falls[0].next();
                    let noise = channel.noise.next() * channel.falls[2].next();
                    body + channel.filters[0].process(noise, &tom).low
                }
                RIM if channel.second => channel.sine(0, 2500.0 / rate) * channel.falls[0].next(),
                RIM => {
                    let ring = channel.sine(0, 1667.0 / rate) * channel.falls[0].next() + channel.sine(1, 455.0 / rate) * channel.falls[1].next();
                    channel.filters[0].process(libm::tanhf(2.5 * ring), &rim).high
                }
                _ if channel.second => {
                    let rise = (channel.elapsed as f32 / (0.006 * rate)).min(1.0);
                    let noise = channel.noise.next() * channel.falls[0].next() * rise;
                    channel.filters[0].process(noise, &maracas).high
                }
                _ => {
                    // three claps, the last one falls slower
                    if channel.elapsed > 0 && channel.elapsed <= gap * 3 && channel.elapsed % gap == 0 {
                        let last = channel.elapsed == gap * 3;
                        let peak = channel.falls[1].level / 0.22 * libm::expf(channel.elapsed as f32 / (0.09 * rate));
                        channel.falls[0] = Fall::new(peak, if last {0.02} else {0.004}, rate);
                    }
                    let level = channel.falls[0].next() + channel.falls[1].next();
                    let noise = channel.noise.next();
                    channel.filters[0].process(noise, &clap).band * level
                }
            };
            channel.elapsed = channel.elapsed.saturating_add(1);
            channel.last = raw * channel.velocity + channel.tail;
            channel.tail *= tail_ratio;
            *value += channel.last * gain;
        }
    }

    // cowbell, cymbal and both hats share the six oscillators, like the hardware
    fn process_metal(&mut self, params: &Params, output: &mut [f32]) {
        let rate = self.sample_rate;
        let steps = METAL.map(|frequency| frequency / rate);
        let gain = |index: usize| GAINS[index] * squared(params.level[index]);
        let gains = [gain(BELL), gain(CYMBAL), gain(OPEN), gain(CLOSED)];
        for value in output.iter_mut() {
            let mut bank = [0.0; 6];
            for index in 0..6 {
                bank[index] = square(self.metal[index], steps[index]);
                self.metal[index] += steps[index];
                if self.metal[index] >= 1.0 {self.metal[index] -= 1.0;}
            }
            let metal = bank.iter().sum::<f32>() / 6.0;
            for (slot, channel) in self.channels[BELL..].iter_mut().enumerate() {
                if !channel.active {continue;}
                let raw = match slot + BELL {
                    BELL => {
                        let level = channel.falls[0].next() + channel.falls[1].next();
                        channel.filters[0].process((bank[4] + bank[5]) * 0.5, &self.bell).band * level
                    }
                    CYMBAL => {
                        let low = channel.filters[0].process(metal, &self.metal_low).band;
                        let high = channel.filters[1].process(metal, &self.metal_high).high;
                        low * (channel.falls[0].next() + channel.falls[2].next()) + high * channel.falls[1].next()
                    }
                    _ => {
                        let high = channel.filters[0].process(metal, &self.metal_high).band;
                        channel.filters[1].process(high, &self.hat).high * channel.falls[0].next()
                    }
                };
                channel.last = raw * channel.velocity + channel.tail;
                channel.tail *= self.tail_ratio;
                *value += channel.last * gains[slot];
            }
        }
    }
}

// balances the channels at equal levels
const GAINS: [f32; CHANNELS] = [1.0, 0.75, 0.8, 0.75, 0.7, 0.6, 1.0, 0.9, 1.0, 1.6, 1.6];

fn squared(value: f32) -> f32 {value * value}
