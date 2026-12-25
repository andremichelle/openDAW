//! The device around the choir: parameters, notes, the finger of the editor, the wandering overtone and the room.

use abi::{Block, BlockFlags, EventRecord, FieldValue, ParamValue, EVENT_CHOKE, EVENT_NOTE_OFF, EVENT_NOTE_ON};
use dsp::drone_room::DroneRoom;
use math::random::Mulberry32;
use opendrum_device::Mapping;
use crate::choir::{Breath, Choir};
use crate::singer::{Song, CONTROL};

/// The C below middle C. WASM CONTRACT: the hertz of ObertongesangPage.ts
pub const BASE: f32 = 130.81;
/// The drone and the notes.
const TONES: usize = 6;
const DRONE: usize = 0;
const UNIT: Mapping = Mapping::Linear(0.0, 1.0);
/// The overtones a wandering tongue likes, they make a pentatonic scale. WASM CONTRACT: the golden ones of ObertongesangField.ts
const LIKED: [f32; 8] = [4.0, 5.0, 6.0, 8.0, 9.0, 10.0, 12.0, 16.0];
/// Further up it is no whistle anymore.
const HIGHEST: f32 = 2700.0;

#[derive(Clone, Copy, PartialEq)]
enum Target {Volume, Pitch, Vowel, Open, Overtone, Focus, Wander, Chant, Size, Throat, Press, Trill, Air, Swell, Decay, Breath, BreathTime, Reverb, Drone}

// WASM CONTRACT: the field keys and ranges of schema.json
const PARAMS: [(u16, Mapping, Target); 19] = [
    (10, Mapping::Linear(-36.0, 6.0), Target::Volume),
    (11, Mapping::Linear(-12.0, 12.0), Target::Pitch),
    (12, UNIT, Target::Drone),
    (20, UNIT, Target::Vowel),
    (21, UNIT, Target::Open),
    (22, Mapping::Linear(4.0, 16.0), Target::Overtone),
    (23, UNIT, Target::Focus),
    (24, UNIT, Target::Wander),
    (25, UNIT, Target::Chant),
    (30, UNIT, Target::Size),
    (31, UNIT, Target::Throat),
    (32, UNIT, Target::Air),
    (33, UNIT, Target::Press),
    (34, UNIT, Target::Trill),
    (40, UNIT, Target::Swell),
    (41, UNIT, Target::Decay),
    (42, UNIT, Target::Breath),
    (43, Mapping::Exponential(4.0, 40.0), Target::BreathTime),
    (50, UNIT, Target::Reverb)
];
// no box field: a finger on the picture, delivered only by `override_device_field`
const HAND_FIELD: u16 = 90;
/// Level, playing, vowel, open, overtone and breath for the editor.
const SHOWN: usize = 6;

#[derive(Clone, Copy)]
struct Tone {
    // of the note that holds it
    id: Option<u32>,
    frequency: f32,
    velocity: f32,
    level: f32
}

pub struct State {
    choirs: [Choir; TONES],
    tones: [Tone; TONES],
    gain: f32,
    pitch: f32,
    vowel: f32,
    open: f32,
    overtone: f32,
    focus: f32,
    wander: f32,
    chant: f32,
    size: f32,
    throat: f32,
    press: f32,
    trill: f32,
    air: f32,
    swell: f32,
    decay: f32,
    breath: f32,
    breath_seconds: f32,
    reverb_mix: f32,
    drone: bool,
    hand: bool,
    // after a transport stop the drone waits until something wakes it
    resting: bool,
    started: bool,
    // on their way to what is set
    shown_vowel: f32,
    shown_open: f32,
    shown_overtone: f32,
    lungs: f32,
    // the overtone it wandered to and the seconds until the next
    wandered: usize,
    waiting: f32,
    random: Mulberry32,
    ids: [u32; PARAMS.len()],
    hand_id: u32,
    broadcast: u32,
    sample_rate: f32,
    room: DroneRoom
}

impl State {
    fn drones(&self) -> bool {self.hand || (self.drone && !self.resting)}

    fn tuned(&self) -> f32 {BASE * libm::exp2f(self.pitch / 12.0)}

    fn silence(&mut self) {
        for choir in self.choirs.iter_mut() {choir.silence();}
        for tone in self.tones.iter_mut() {
            tone.id = None;
            tone.level = 0.0;
        }
        self.room.clear();
    }

    fn sing(&mut self, id: u32, pitch: f32, velocity: f32) {
        // the notes are as far from equal steps as the chosen frequency is
        let key = 69.0 + 12.0 * libm::log2f(self.tuned() / 440.0);
        let frequency = 440.0 * libm::exp2f((pitch + key - libm::roundf(key) - 69.0) / 12.0);
        // the quietest that nobody holds
        let cost = |index: usize| self.tones[index].level + if self.tones[index].id.is_some() {100.0} else {0.0};
        let mut chosen = DRONE + 1;
        for index in DRONE + 1..TONES {if cost(index) < cost(chosen) {chosen = index;}}
        if self.choirs[chosen].is_silent() {self.choirs[chosen].silence();}
        self.tones[chosen] = Tone {id: Some(id), frequency, velocity, level: self.tones[chosen].level};
    }

    /// The overtone the tongue goes to, by itself when it wanders.
    fn next_overtone(&mut self, seconds: f32) -> f32 {
        if self.wander == 0.0 {
            self.waiting = 0.0;
            self.wandered = nearest(self.overtone);
            return self.overtone;
        }
        self.waiting -= seconds;
        if self.waiting <= 0.0 {
            // sometimes a rest twice as long, a melody needs some air
            self.waiting = 6.0 * libm::powf(0.09, self.wander) * [1.0, 1.0, 2.0, 0.5][(self.random.uniform() * 4.0) as usize & 3];
            let home = nearest(self.overtone) as i32;
            let step = [-2, -1, -1, 1, 1, 2][(self.random.uniform() * 6.0) as usize % 6];
            let next = self.wandered as i32 + step;
            // not further than two from where the finger put it
            self.wandered = (if (next - home).abs() > 2 {self.wandered as i32 - step.signum()} else {next}).clamp(0, LIKED.len() as i32 - 1) as usize;
        }
        LIKED[self.wandered]
    }
}

fn nearest(overtone: f32) -> usize {
    let mut best = 0;
    for (index, liked) in LIKED.iter().enumerate() {if (liked - overtone).abs() < (LIKED[best] - overtone).abs() {best = index;}}
    best
}

pub struct Device;

impl abi::Instrument for Device {
    type State = State;

    const GENERATES: bool = true;

    fn init(state: &mut State, sample_rate: f32) {
        for (index, choir) in state.choirs.iter_mut().enumerate() {choir.init(index as u32, sample_rate);}
        state.tones = [Tone {id: None, frequency: BASE, velocity: 1.0, level: 0.0}; TONES];
        state.gain = 1.0;
        state.vowel = 0.25;
        state.open = 0.8;
        state.overtone = 8.0;
        state.focus = 0.65;
        state.size = 0.5;
        state.air = 0.2;
        state.swell = swell_of(0.5);
        state.decay = decay_of(0.5);
        state.breath = 0.5;
        state.breath_seconds = 14.0;
        state.reverb_mix = 0.45;
        state.resting = true;
        state.shown_vowel = state.vowel;
        state.shown_open = state.open;
        state.shown_overtone = state.overtone;
        state.lungs = 0.15;
        state.random.set_seed(934);
        state.sample_rate = sample_rate;
        state.room.init(sample_rate);
        for (id, (key, ..)) in state.ids.iter_mut().zip(PARAMS) {*id = abi::bind_parameter(&[key]);}
        state.hand_id = abi::observe_field(&[HAND_FIELD]);
        state.broadcast = abi::bind_broadcast(&[1], SHOWN as u32);
    }

    fn field_changed(state: &mut State, id: u32, value: FieldValue) {
        // the editor's live values arrive as floats
        let FieldValue::Float(value) = value else {return;};
        if id != state.hand_id {return;}
        state.hand = value > 0.0;
        if state.hand {state.resting = false;}
    }

    // no events, only the start of the transport matters
    fn generate_events(state: &mut State, _from: f64, _to: f64, flags: BlockFlags, _out: &mut [EventRecord]) -> usize {
        if flags.has(BlockFlags::TRANSPORTING | BlockFlags::PLAYING) {state.resting = false;}
        0
    }

    fn process_audio(state: &mut State, output: [&mut [f32]; 2], _block: &Block) {
        state.started = true;
        let [left, right] = output;
        for (left, right) in left.chunks_mut(CONTROL).zip(right.chunks_mut(CONTROL)) {
            let frames = left.len();
            let seconds = frames as f32 / state.sample_rate;
            let follow = |time: f32| 1.0 - libm::expf(-seconds / time);
            state.lungs += seconds / state.breath_seconds;
            state.lungs -= libm::floorf(state.lungs);
            let overtone = state.next_overtone(seconds);
            state.shown_overtone += (overtone - state.shown_overtone) * follow(0.045);
            state.shown_vowel += (state.vowel - state.shown_vowel) * follow(0.05);
            state.shown_open += (state.open - state.shown_open) * follow(0.05);
            let breath = Breath {place: state.lungs, depth: state.breath, chant: state.chant};
            let drones = state.drones();
            let tuned = state.tuned();
            let mut dry = [[0.0f32; CONTROL]; 2];
            let [dry_left, dry_right] = &mut dry;
            let (dry_left, dry_right) = (&mut dry_left[..frames], &mut dry_right[..frames]);
            let mut sounding = false;
            for (index, (tone, choir)) in state.tones.iter_mut().zip(state.choirs.iter_mut()).enumerate() {
                let wanted = if index == DRONE {drones} else {tone.id.is_some()};
                let target = if wanted {0.35 + 0.65 * tone.velocity} else {0.0};
                tone.level += (target - tone.level) * follow(if wanted {state.swell} else {state.decay});
                if !wanted && tone.level < 2.0e-4 {tone.level = 0.0;}
                if tone.level == 0.0 && choir.is_silent() {continue;}
                if index == DRONE {tone.frequency += (tuned - tone.frequency) * follow(0.08);}
                sounding = true;
                choir.process(Song {
                    frequency: tone.frequency,
                    level: tone.level,
                    vowel: state.shown_vowel,
                    open: state.shown_open,
                    overtone: state.shown_overtone.min(HIGHEST / tone.frequency).max(2.0),
                    focus: state.focus,
                    throat: state.throat,
                    press: state.press,
                    trill: state.trill,
                    air: state.air
                }, state.size, breath, dry_left, dry_right);
            }
            state.room.process([&*dry_left, &*dry_right], sounding, state.reverb_mix, state.gain, [left, right]);
        }
        let slot = abi::broadcast_ptr(state.broadcast);
        if slot != 0 {
            let slots = unsafe {core::slice::from_raw_parts_mut(slot as *mut f32, SHOWN)};
            let mut loudest = 0;
            for index in 1..TONES {if state.choirs[index].loudness() > state.choirs[loudest].loudness() {loudest = index;}}
            let loudness = state.choirs[loudest].loudness();
            let (vowel, open) = if loudness > 0.0 {state.choirs[loudest].mouth()} else {(state.shown_vowel, state.shown_open)};
            slots.copy_from_slice(&[loudness, if state.drones() {1.0} else {0.0}, vowel, open, state.shown_overtone, state.lungs]);
        }
    }

    fn handle_event(state: &mut State, event: &EventRecord) {
        match event.kind {
            EVENT_NOTE_ON => state.sing(event.id, event.pitch as f32 + event.cent / 100.0, event.velocity),
            EVENT_NOTE_OFF => for tone in state.tones.iter_mut() {
                if tone.id == Some(event.id) {tone.id = None;}
            },
            EVENT_CHOKE => state.silence(),
            _ => {}
        }
    }

    fn reset(state: &mut State) {
        state.silence();
        state.resting = true;
    }

    fn parameter_changed(state: &mut State, id: u32, value: ParamValue) {
        let Some(index) = state.ids.iter().position(|bound| *bound == id) else {return;};
        let (_, mapping, target) = PARAMS[index];
        if target == Target::Drone {
            let drone = abi::bool_value(value);
            // a project that opens stays silent, a hand on it wakes it
            if state.started && drone && !state.drone {state.resting = false;}
            state.drone = drone;
            return;
        }
        let real = mapping.value(value);
        match target {
            Target::Volume => state.gain = libm::powf(10.0, real / 20.0),
            Target::Pitch => state.pitch = real,
            Target::Vowel => state.vowel = real,
            Target::Open => state.open = real,
            Target::Overtone => state.overtone = real,
            Target::Focus => state.focus = real,
            Target::Wander => state.wander = real,
            Target::Chant => state.chant = real,
            Target::Size => state.size = real,
            Target::Throat => state.throat = real,
            Target::Press => state.press = real,
            Target::Trill => state.trill = real,
            Target::Air => state.air = real,
            Target::Swell => state.swell = swell_of(real),
            Target::Decay => state.decay = decay_of(real),
            Target::Breath => state.breath = real,
            Target::BreathTime => state.breath_seconds = real.max(1.0),
            Target::Reverb => state.reverb_mix = real,
            Target::Drone => {}
        }
    }
}

/// From a quick start to about ten seconds until the tone is there.
fn swell_of(knob: f32) -> f32 {0.04 * libm::powf(80.0, knob)}

fn decay_of(knob: f32) -> f32 {0.06 * libm::powf(50.0, knob)}
