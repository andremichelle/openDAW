//! The Atem device: parameter binding, the voice pool (mono with legato glide, or poly) and the output stage.

use abi::{float_value, int_value, Block, EventRecord, Instrument, ParamValue, EVENT_CHOKE, EVENT_NOTE_ON};
use dsp::midi_to_hz_base;
use dsp::simple_limiter::SimpleLimiter;
use math::value_mapping::{Decibel, Exponential, Linear, LinearInteger};

use crate::voice::Voice;

pub const VOICES: usize = 6;
const STACK: usize = 16;
const SCRATCH: usize = 128;
const NO_KEY: u32 = u32::MAX;
const CLIP_KNEE: f32 = 0.8;
const BROADCAST_VALUES: u32 = 3;

const MOUTHPIECE_MAPPING: LinearInteger = LinearInteger {min: 0, max: 7};
const BORE_MAPPING: LinearInteger = LinearInteger {min: 0, max: 4};
const ARTICULATION_MAPPING: LinearInteger = LinearInteger {min: 0, max: 4};
const MUTE_MAPPING: LinearInteger = LinearInteger {min: 0, max: 4};
const SWITCH_MAPPING: LinearInteger = LinearInteger {min: 0, max: 1};
const DRONE_NOTE_MAPPING: LinearInteger = LinearInteger {min: 24, max: 72};
const INTERVAL_MAPPING: LinearInteger = LinearInteger {min: 0, max: 2};
const TUNING_MAPPING: LinearInteger = LinearInteger {min: 0, max: 6};
const ROOT_MAPPING: LinearInteger = LinearInteger {min: 0, max: 11};
const HARMONIC_MAPPING: LinearInteger = LinearInteger {min: 1, max: 8};
const VOICING_MAPPING: LinearInteger = LinearInteger {min: 0, max: 1};
const ATTACK_MAPPING: Exponential = Exponential {min: 0.002, max: 2.0};
const RELEASE_MAPPING: Exponential = Exponential {min: 0.005, max: 3.0};
const RATE_MAPPING: Exponential = Exponential {min: 1.0, max: 12.0};
const DELAY_MAPPING: Linear = Linear {min: 0.0, max: 2.0};
const UNIPOLAR: Linear = Linear::unipolar();
const VOLUME_MAPPING: Decibel = Decibel::default_volume();

pub mod param {
    pub const MOUTHPIECE: usize = 0;
    pub const BREATH: usize = 1;
    pub const NOISE: usize = 2;
    pub const STIFFNESS: usize = 3;
    pub const OVERBLOW: usize = 4;
    pub const VELOCITY: usize = 5;
    pub const ATTACK: usize = 6;
    pub const RELEASE: usize = 7;
    pub const BORE: usize = 8;
    pub const POSITION: usize = 9;
    pub const HARMONIC: usize = 10;
    pub const HOLES: usize = 11;
    pub const BELL: usize = 12;
    pub const LOSS: usize = 13;
    pub const VIBRATO: usize = 14;
    pub const RATE: usize = 15;
    pub const DELAY: usize = 16;
    pub const DETUNE: usize = 17;
    pub const VOICING: usize = 18;
    pub const GLIDE: usize = 19;
    pub const WIDTH: usize = 20;
    pub const VOLUME: usize = 21;
    pub const GROWL: usize = 22;
    pub const FLUTTER: usize = 23;
    pub const ARTICULATION: usize = 24;
    pub const SCOOP: usize = 25;
    pub const FALL: usize = 26;
    pub const CURVE: usize = 27;
    pub const CLICKS: usize = 28;
    pub const MUTE: usize = 29;
    pub const WAH: usize = 30;
    pub const BUGLE: usize = 31;
    pub const FORMANT: usize = 32;
    pub const DRONE: usize = 33;
    pub const DRONE_NOTE: usize = 34;
    pub const DRONE_INTERVAL: usize = 35;
    pub const TUNING: usize = 36;
    pub const ROOT: usize = 37;
    pub const SHADE: usize = 38;
    pub const DIAMETER: usize = 39;
    pub const VIBRATO_TYPE: usize = 40;
    pub const COUNT: usize = 41;
}

// WASM CONTRACT: AtemDeviceBox field keys (studio-boxes)
const PARAM_FIELDS: [u16; param::COUNT] = [10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31,
    32, 33, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50];

// cents from equal temperament per step above the root: equal, just, pythagorean, shruti, maqam rast, maqam bayati, turkish (Arel-Ezgi-Uzdilek)
const TUNINGS: [[f32; 12]; 7] = [
    [0.0; 12],
    [0.0, 11.7, 3.9, 15.6, -13.7, -2.0, -9.8, 2.0, 13.7, -15.6, 17.6, -11.7],
    [0.0, -9.8, 3.9, -5.9, 7.8, -2.0, 11.7, 2.0, -7.8, 5.9, -3.9, 9.8],
    [0.0, -9.8, 3.9, -5.9, -13.7, -2.0, -9.8, 2.0, -7.8, -15.6, -3.9, -11.7],
    [0.0, 0.0, 0.0, 0.0, -50.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, -50.0],
    [0.0, 0.0, -50.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0],
    [0.0, -9.4, 3.8, -5.7, -15.1, -2.0, -11.3, 2.0, -7.5, 5.7, -3.8, -11.3]
];
// semitones of the drone pipes: the root, a fifth above, an octave below
const DRONE_INTERVALS: [[i32; 2]; 3] = [[0, 0], [0, 7], [0, -12]];

pub const MONO: i32 = 0;
pub const POLY: i32 = 1;

pub struct Settings {
    pub mouthpiece: i32,
    pub breath: f32,
    pub noise: f32,
    pub stiffness: f32,
    pub overblow: f32,
    pub velocity: f32,
    pub attack: f32,
    pub release: f32,
    pub bore: i32,
    pub position: f32,
    pub harmonic: i32,
    pub holes: f32,
    pub bell: f32,
    pub loss: f32,
    pub vibrato: f32,
    pub rate: f32,
    pub delay: f32,
    pub detune: f32,
    pub voicing: i32,
    pub glide: f32,
    pub width: f32,
    pub gain: f32,
    pub growl: f32,
    pub flutter: f32,
    pub articulation: i32,
    pub scoop: f32,
    pub fall: f32,
    pub curve: f32,
    pub clicks: f32,
    pub mute: i32,
    pub wah: f32,
    pub bugle: i32,
    pub formant: f32,
    pub drone: f32,
    pub drone_note: i32,
    pub drone_interval: i32,
    pub tuning: i32,
    pub root: i32,
    pub shade: f32,
    pub diameter: f32,
    pub vibrato_type: f32,
    pub base: f32
}

impl Settings {
    pub const DEFAULT: Settings = Settings {
        mouthpiece: 1, breath: 0.7, noise: 0.82, stiffness: 0.52, overblow: 0.3, velocity: 0.81, attack: 0.015,
        release: 0.028, bore: 0, position: 0.27, harmonic: 2, holes: 0.67, bell: 0.3, loss: 0.44, vibrato: 1.0,
        rate: 3.8, delay: 0.24, detune: 0.28, voicing: POLY, glide: 0.28, width: 0.61, gain: 0.5011872, growl: 0.0,
        flutter: 0.0, articulation: 1, scoop: 0.0, fall: 0.0, curve: 0.5, clicks: 0.0, mute: 0, wah: 0.5, bugle: 0,
        formant: 0.5, drone: 0.0, drone_note: 38, drone_interval: 1, tuning: 0, root: 0, shade: 0.0, diameter: 0.5, vibrato_type: 0.5, base: 440.0
    };
}

#[derive(Clone, Copy)]
struct Held {
    key: u32,
    frequency: f32,
    velocity: f32
}

pub struct State {
    voices: [Voice; VOICES],
    drones: [Voice; 2],
    drone_on: bool,
    pub settings: Settings,
    held: [Held; STACK],
    held_count: usize,
    now: u64,
    dc: [(f32, f32); 2],
    limiter: SimpleLimiter,
    sample_rate: f32,
    ids: [u32; param::COUNT],
    broadcast: u32
}

impl State {
    pub fn init_in_place(&mut self, sample_rate: f32) {
        self.sample_rate = sample_rate;
        for (index, voice) in self.voices.iter_mut().chain(self.drones.iter_mut()).enumerate() {
            voice.init(sample_rate, 0x9e37_79b9u32.wrapping_mul(index as u32 + 1));
        }
        self.settings = Settings::DEFAULT;
        self.limiter.prepare(sample_rate);
        self.clear_runtime();
    }

    fn clear_runtime(&mut self) {
        for voice in self.voices.iter_mut().chain(self.drones.iter_mut()) {
            voice.kill();
        }
        self.drone_on = false;
        self.held_count = 0;
        self.dc = [(0.0, 0.0); 2];
        self.limiter.clear();
    }

    pub fn voice(&self, index: usize) -> &Voice {&self.voices[index]}

    pub fn sounding(&self) -> usize {self.voices.iter().filter(|voice| voice.active).count()}

    pub fn drones_sounding(&self) -> usize {self.drones.iter().filter(|voice| voice.active).count()}

    pub fn tuned(&self, pitch: f32) -> f32 {
        let step = ((libm::roundf(pitch) as i32 - self.settings.root) % 12 + 12) % 12;
        pitch + TUNINGS[self.settings.tuning.clamp(0, 6) as usize][step as usize] / 100.0
    }

    fn update_drones(&mut self) {
        let playing = self.settings.drone > 0.0 && self.voices.iter().any(|voice| voice.gate);
        if playing == self.drone_on {
            return;
        }
        self.drone_on = playing;
        if !playing {
            for drone in &mut self.drones {
                drone.release();
            }
            return;
        }
        let intervals = DRONE_INTERVALS[self.settings.drone_interval.clamp(0, 2) as usize];
        let count = if self.settings.drone_interval == 0 {1} else {2};
        for drone in self.drones[count..].iter_mut() {
            drone.release();
        }
        for index in 0..count {
            let pitch = self.tuned((self.settings.drone_note + intervals[index]) as f32);
            let frequency = midi_to_hz_base(pitch, abi::base_frequency());
            let pan = if count == 1 {0.0} else if index == 0 {-0.3} else {0.3};
            self.drones[index].start(NO_KEY, frequency, 0.7, pan * self.settings.width, self.now, &self.settings);
        }
    }

    pub fn note_on(&mut self, key: u32, frequency: f32, velocity: f32) {
        self.now += 1;
        if self.settings.voicing == MONO {
            if self.held_count == STACK {
                self.held.copy_within(1.., 0);
                self.held_count -= 1;
            }
            self.held[self.held_count] = Held {key, frequency, velocity};
            self.held_count += 1;
            let legato = self.held_count > 1;
            for voice in self.voices[1..].iter_mut() {
                voice.release();
            }
            let first = &mut self.voices[0];
            if legato && first.active && first.gate {
                first.glide_to(key, frequency, velocity);
            } else {
                first.start(key, frequency, velocity, 0.0, self.now, &self.settings);
            }
            return;
        }
        let index = self.voices.iter().position(|voice| !voice.active)
            .or_else(|| self.oldest(|voice| !voice.gate))
            .or_else(|| self.oldest(|_| true))
            .unwrap_or(0);
        let spread = (((key as f32 * 0.618_034) % 1.0) * 2.0 - 1.0) * self.settings.width * 0.5;
        self.voices[index].start(key, frequency, velocity, spread, self.now, &self.settings);
    }

    fn oldest(&self, accept: impl Fn(&Voice) -> bool) -> Option<usize> {
        self.voices.iter().enumerate().filter(|(_, voice)| accept(voice))
            .min_by_key(|(_, voice)| voice.started).map(|(index, _)| index)
    }

    pub fn note_off(&mut self, key: u32) {
        if self.settings.voicing == MONO {
            let Some(position) = self.held[..self.held_count].iter().position(|held| held.key == key) else {
                return;
            };
            self.held.copy_within(position + 1..self.held_count, position);
            self.held_count -= 1;
            let voice = &mut self.voices[0];
            if voice.key != key {
                return;
            }
            if self.held_count > 0 {
                let back = self.held[self.held_count - 1];
                voice.glide_to(back.key, back.frequency, back.velocity);
            } else {
                voice.release();
            }
            return;
        }
        for voice in &mut self.voices {
            if voice.key == key && voice.gate {
                voice.release();
            }
        }
    }

    pub fn release_all(&mut self) {
        self.held_count = 0;
        for voice in &mut self.voices {
            voice.release();
            voice.key = NO_KEY;
        }
    }

    fn broadcast(&self, level: f32) {
        let slot = abi::broadcast_ptr(self.broadcast);
        if slot == 0 {
            return;
        }
        let values = unsafe {core::slice::from_raw_parts_mut(slot as *mut f32, BROADCAST_VALUES as usize)};
        values[0] = self.voices.iter().filter(|voice| voice.active).map(|voice| voice.level).fold(0.0, f32::max);
        values[1] = level;
        values[2] = self.sounding() as f32;
    }
}

pub fn handle(state: &mut State, event: &EventRecord) {
    if event.kind == EVENT_NOTE_ON {
        let pitch = state.tuned(event.pitch as f32) + event.cent / 100.0;
        let frequency = midi_to_hz_base(pitch, abi::base_frequency());
        state.note_on(event.id, frequency, event.velocity);
    } else if event.kind == EVENT_CHOKE {
        state.release_all();
    } else {
        state.note_off(event.id);
    }
}

#[inline]
fn soft_clip(input: f32) -> f32 {
    let magnitude = input.abs();
    if magnitude <= CLIP_KNEE {
        return input;
    }
    let bent = CLIP_KNEE + (1.0 - CLIP_KNEE) * libm::tanhf((magnitude - CLIP_KNEE) / (1.0 - CLIP_KNEE));
    bent.copysign(input)
}

#[inline]
fn dc_block(state: &mut (f32, f32), input: f32) -> f32 {
    let output = input - state.0 + 0.995 * state.1;
    *state = (input, output);
    output
}

pub fn render(state: &mut State, output: [&mut [f32]; 2]) {
    let [out_left, out_right] = output;
    let length = out_left.len().min(out_right.len());
    let mut done = 0;
    let mut peak = 0.0f32;
    state.settings.base = abi::base_frequency();
    state.update_drones();
    while done < length {
        let chunk = (length - done).min(SCRATCH);
        let mut left = [0.0f32; SCRATCH];
        let mut right = [0.0f32; SCRATCH];
        for voice in &mut state.voices {
            voice.render(&mut left[..chunk], &mut right[..chunk], &state.settings);
        }
        if state.drones.iter().any(|drone| drone.active) {
            let mut drone_left = [0.0f32; SCRATCH];
            let mut drone_right = [0.0f32; SCRATCH];
            for drone in &mut state.drones {
                drone.render(&mut drone_left[..chunk], &mut drone_right[..chunk], &state.settings);
            }
            let level = state.settings.drone * 0.6;
            for sample in 0..chunk {
                left[sample] += drone_left[sample] * level;
                right[sample] += drone_right[sample] * level;
            }
        }
        for sample in 0..chunk {
            left[sample] = dc_block(&mut state.dc[0], left[sample]);
            right[sample] = dc_block(&mut state.dc[1], right[sample]);
        }
        state.limiter.replace(&mut left, &mut right, 0, chunk);
        let gain = state.settings.gain;
        for sample in 0..chunk {
            let (value_left, value_right) = (soft_clip(left[sample]) * gain, soft_clip(right[sample]) * gain);
            out_left[done + sample] += value_left;
            out_right[done + sample] += value_right;
            peak = peak.max(value_left.abs()).max(value_right.abs());
        }
        done += chunk;
    }
    state.broadcast(peak);
}

pub fn apply_parameter(state: &mut State, index: usize, value: ParamValue) {
    if index == param::VOICING {
        let voicing = int_value(value, &VOICING_MAPPING);
        if voicing != state.settings.voicing {
            state.release_all();
            state.settings.voicing = voicing;
        }
        return;
    }
    if index == param::DRONE_NOTE || index == param::DRONE_INTERVAL {
        if index == param::DRONE_NOTE {
            state.settings.drone_note = int_value(value, &DRONE_NOTE_MAPPING).clamp(24, 72);
        } else {
            state.settings.drone_interval = int_value(value, &INTERVAL_MAPPING).clamp(0, 2);
        }
        state.drone_on = false;
        return;
    }
    let settings = &mut state.settings;
    match index {
        param::MOUTHPIECE => settings.mouthpiece = int_value(value, &MOUTHPIECE_MAPPING).clamp(0, 7),
        param::BREATH => settings.breath = float_value(value, &UNIPOLAR),
        param::NOISE => settings.noise = float_value(value, &UNIPOLAR),
        param::STIFFNESS => settings.stiffness = float_value(value, &UNIPOLAR),
        param::OVERBLOW => settings.overblow = float_value(value, &UNIPOLAR),
        param::VELOCITY => settings.velocity = float_value(value, &UNIPOLAR),
        param::ATTACK => settings.attack = float_value(value, &ATTACK_MAPPING),
        param::RELEASE => settings.release = float_value(value, &RELEASE_MAPPING),
        param::BORE => settings.bore = int_value(value, &BORE_MAPPING).clamp(0, 4),
        param::POSITION => settings.position = float_value(value, &UNIPOLAR),
        param::HARMONIC => settings.harmonic = int_value(value, &HARMONIC_MAPPING).clamp(1, 8),
        param::HOLES => settings.holes = float_value(value, &UNIPOLAR),
        param::BELL => settings.bell = float_value(value, &UNIPOLAR),
        param::LOSS => settings.loss = float_value(value, &UNIPOLAR),
        param::VIBRATO => settings.vibrato = float_value(value, &UNIPOLAR),
        param::RATE => settings.rate = float_value(value, &RATE_MAPPING),
        param::DELAY => settings.delay = float_value(value, &DELAY_MAPPING),
        param::DETUNE => settings.detune = float_value(value, &UNIPOLAR),
        param::GLIDE => settings.glide = float_value(value, &UNIPOLAR),
        param::WIDTH => settings.width = float_value(value, &UNIPOLAR),
        param::VOLUME => settings.gain = dsp::db_to_gain(float_value(value, &VOLUME_MAPPING)),
        param::GROWL => settings.growl = float_value(value, &UNIPOLAR),
        param::FLUTTER => settings.flutter = float_value(value, &UNIPOLAR),
        param::ARTICULATION => settings.articulation = int_value(value, &ARTICULATION_MAPPING).clamp(0, 4),
        param::SCOOP => settings.scoop = float_value(value, &UNIPOLAR),
        param::FALL => settings.fall = float_value(value, &UNIPOLAR),
        param::CURVE => settings.curve = float_value(value, &UNIPOLAR),
        param::CLICKS => settings.clicks = float_value(value, &UNIPOLAR),
        param::MUTE => settings.mute = int_value(value, &MUTE_MAPPING).clamp(0, 4),
        param::WAH => settings.wah = float_value(value, &UNIPOLAR),
        param::BUGLE => settings.bugle = int_value(value, &SWITCH_MAPPING).clamp(0, 1),
        param::FORMANT => settings.formant = float_value(value, &UNIPOLAR),
        param::DRONE => settings.drone = float_value(value, &UNIPOLAR),
        param::TUNING => settings.tuning = int_value(value, &TUNING_MAPPING).clamp(0, 6),
        param::SHADE => settings.shade = float_value(value, &UNIPOLAR),
        param::DIAMETER => settings.diameter = float_value(value, &UNIPOLAR),
        param::VIBRATO_TYPE => settings.vibrato_type = float_value(value, &UNIPOLAR),
        param::ROOT => settings.root = int_value(value, &ROOT_MAPPING).clamp(0, 11),
        _ => {}
    }
}

pub struct Device;

impl Instrument for Device {
    type State = State;

    fn init(state: &mut State, sample_rate: f32) {
        state.init_in_place(sample_rate);
        for index in 0..param::COUNT {
            state.ids[index] = abi::bind_parameter(&[PARAM_FIELDS[index]]);
        }
        state.broadcast = abi::bind_broadcast(&[0], BROADCAST_VALUES);
    }

    fn handle_event(state: &mut State, event: &EventRecord) {
        handle(state, event);
    }

    fn process_audio(state: &mut State, output: [&mut [f32]; 2], _block: &Block) {
        render(state, output);
    }

    fn parameter_changed(state: &mut State, id: u32, value: ParamValue) {
        if let Some(index) = state.ids.iter().position(|bound| *bound == id) {
            apply_parameter(state, index, value);
        }
    }

    fn reset(state: &mut State) {
        state.clear_runtime();
    }
}
