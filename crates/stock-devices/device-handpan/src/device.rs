//! The device around the tones: parameters, scales, notes, the hands that play by themselves and the room.

use abi::{Block, BlockFlags, EventRecord, FieldValue, ParamValue, EVENT_CHOKE, EVENT_NOTE_ON};
use dsp::drone_room::DroneRoom;
use dsp::resonator::{Resonator, ResonatorCoefficients};
use opendrum_device::Mapping;
use crate::hands::{Hands, FIELDS};
use crate::tone::{Kind, Params, Tone, CONTROL};

/// Notes that are not on the instrument sound in their own pitch.
const MELODY: usize = 10;
const TONES: usize = FIELDS + MELODY;
/// The lowest tone, a D.
const BASE: f32 = 146.83;
/// The keys that strike the fields from low to high.
const FIRST_KEY: u32 = 36;
const UNIT: Mapping = Mapping::Linear(0.0, 1.0);
/// Level, whether it plays by itself and the level of each field for the editor.
const SHOWN: usize = 2 + FIELDS;
// no box field: a hand that wakes it, delivered only by `override_device_field`
const HAND_FIELD: u16 = 90;

/// Semitones above the lowest tone. WASM CONTRACT: the scales of HandpanScales.ts
const SCALES: [[u8; FIELDS]; 6] = [
    [0, 7, 8, 10, 12, 14, 15, 17, 19],
    [0, 7, 10, 12, 14, 15, 17, 19, 22],
    [0, 2, 3, 7, 10, 12, 14, 15, 19],
    [0, 7, 10, 12, 15, 17, 19, 22, 24],
    [0, 5, 7, 9, 11, 12, 14, 16, 19],
    [0, 7, 8, 11, 12, 14, 15, 17, 19]
];
/// Pure intervals, so the overtones of all fields meet.
const PURE: [f32; 12] = [
    1.0, 16.0 / 15.0, 9.0 / 8.0, 6.0 / 5.0, 5.0 / 4.0, 4.0 / 3.0, 45.0 / 32.0, 3.0 / 2.0, 8.0 / 5.0, 5.0 / 3.0, 16.0 / 9.0, 15.0 / 8.0
];
/// The middle, then around it from side to side.
const PANNING: [f32; FIELDS] = [0.0, -0.2, 0.2, -0.45, 0.45, -0.45, 0.45, -0.2, 0.2];

#[derive(Clone, Copy, PartialEq)]
enum Target {Volume, Pitch, Drone, Kind, Scale, Touch, Ring, Shimmer, Body, Pace, Reverb}

// WASM CONTRACT: the field keys and ranges of schema.json
const PARAMS: [(u16, Mapping, Target); 11] = [
    (10, Mapping::Linear(-36.0, 6.0), Target::Volume),
    (11, Mapping::Linear(-12.0, 12.0), Target::Pitch),
    (12, UNIT, Target::Drone),
    (13, Mapping::Index(2), Target::Kind),
    (14, Mapping::Index(6), Target::Scale),
    (20, UNIT, Target::Touch),
    (21, UNIT, Target::Ring),
    (22, UNIT, Target::Shimmer),
    (23, UNIT, Target::Body),
    (30, UNIT, Target::Pace),
    (50, UNIT, Target::Reverb)
];

pub struct State {
    tones: [Tone; TONES],
    params: Params,
    scale: usize,
    pitch: f32,
    // the air inside, which every strike pushes
    air: Resonator,
    air_coefficients: ResonatorCoefficients,
    body: f32,
    hands: Hands,
    pace: f32,
    drone: bool,
    // after a transport stop it waits until something wakes it
    resting: bool,
    started: bool,
    gain: f32,
    reverb_mix: f32,
    ids: [u32; PARAMS.len()],
    hand_id: u32,
    broadcast: u32,
    sample_rate: f32,
    room: DroneRoom
}

impl State {
    fn plays(&self) -> bool {self.drone && !self.resting}

    fn tune(&mut self) {
        let base = BASE * libm::exp2f(self.pitch / 12.0);
        for field in 0..FIELDS {
            let steps = SCALES[self.scale][field] as usize;
            self.tones[field].set_pitch(base * PURE[steps % 12] * (1 << (steps / 12)) as f32, PANNING[field]);
        }
        let air = match self.params.kind {Kind::Pan => 88.0, Kind::Tongue => 112.0};
        self.air_coefficients = ResonatorCoefficients::new(air, 0.35, self.sample_rate);
    }

    fn apply_params(&mut self) {for tone in self.tones.iter_mut() {tone.set_params(self.params);}}

    fn silence(&mut self) {
        for tone in self.tones.iter_mut() {tone.silence();}
        self.air.reset();
        self.hands.rest();
        self.room.clear();
    }

    fn strike(&mut self, field: usize, velocity: f32) {
        // the middle is large, it moves more air
        let weight = if field == 0 {1.2} else {1.0};
        self.tones[field].strike(velocity * weight);
        self.air.strike(velocity * self.body * if field == 0 {0.13} else {0.04});
        let steps = SCALES[self.scale];
        for other in 0..FIELDS {
            if other == field {continue;}
            // an octave or a fifth away it answers, the rest hardly does
            let apart = steps[other].abs_diff(steps[field]) % 12;
            let kin = match apart {0 => 1.0, 5 | 7 => 0.55, _ => 0.12};
            self.tones[other].answer(velocity * self.body * kin * 0.16);
        }
    }

    fn play(&mut self, pitch: f32, velocity: f32) {
        // the notes are as far from equal steps as the chosen frequency is
        let key = 69.0 + 12.0 * libm::log2f(BASE * libm::exp2f(self.pitch / 12.0) / 440.0);
        let mut chosen = FIELDS;
        for index in FIELDS..TONES {if self.tones[index].loudness() < self.tones[chosen].loudness() {chosen = index;}}
        let tone = &mut self.tones[chosen];
        tone.silence();
        tone.set_pitch(440.0 * libm::exp2f((pitch + key - libm::roundf(key) - 69.0) / 12.0), PANNING[chosen % FIELDS]);
        tone.strike(velocity);
        self.air.strike(velocity * self.body * 0.04);
    }
}

pub struct Device;

impl abi::Instrument for Device {
    type State = State;

    const GENERATES: bool = true;

    fn init(state: &mut State, sample_rate: f32) {
        state.params = Params {kind: Kind::Pan, touch: 0.35, ring: 0.5, shimmer: 0.35};
        for (index, tone) in state.tones.iter_mut().enumerate() {tone.init(index as u32 + 1, state.params, sample_rate);}
        state.sample_rate = sample_rate;
        state.scale = 0;
        state.pitch = 0.0;
        state.air.reset();
        state.body = 0.5;
        state.hands.init();
        state.pace = 0.35;
        state.drone = false;
        state.resting = true;
        state.started = false;
        state.gain = 1.0;
        state.reverb_mix = 0.35;
        state.room.init(sample_rate);
        state.tune();
        for (id, (key, ..)) in state.ids.iter_mut().zip(PARAMS) {*id = abi::bind_parameter(&[key]);}
        state.hand_id = abi::observe_field(&[HAND_FIELD]);
        state.broadcast = abi::bind_broadcast(&[1], SHOWN as u32);
    }

    fn field_changed(state: &mut State, id: u32, value: FieldValue) {
        // the editor's live values arrive as floats
        let FieldValue::Float(value) = value else {return;};
        if id == state.hand_id && value > 0.0 {state.resting = false;}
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
            if state.plays() {
                if let Some(touch) = state.hands.next(frames as f32 / state.sample_rate, state.pace) {
                    state.strike(touch.field, touch.velocity);
                    if let Some(second) = touch.second {state.strike(second, touch.velocity * 0.8);}
                }
            }
            let mut dry = [[0.0f32; CONTROL]; 2];
            let [dry_left, dry_right] = &mut dry;
            let (dry_left, dry_right) = (&mut dry_left[..frames], &mut dry_right[..frames]);
            let mut sounding = false;
            for tone in state.tones.iter_mut() {
                if tone.is_silent() {continue;}
                sounding = true;
                tone.process(1.0, dry_left, dry_right);
            }
            if state.air.amplitude() > 1.0e-5 {
                sounding = true;
                for (left, right) in dry_left.iter_mut().zip(dry_right.iter_mut()) {
                    let air = state.air.process(0.0, &state.air_coefficients);
                    *left += air;
                    *right += air;
                }
            }
            state.room.process([&*dry_left, &*dry_right], sounding, state.reverb_mix, state.gain, [left, right]);
        }
        let slot = abi::broadcast_ptr(state.broadcast);
        if slot != 0 {
            let slots = unsafe {core::slice::from_raw_parts_mut(slot as *mut f32, SHOWN)};
            slots[0] = state.tones.iter().fold(0.0, |loudest, tone| tone.loudness().max(loudest));
            slots[1] = if state.plays() {1.0} else {0.0};
            for (slot, tone) in slots[2..].iter_mut().zip(state.tones.iter()) {*slot = tone.loudness();}
        }
    }

    // a tone rings on when its key is let go
    fn handle_event(state: &mut State, event: &EventRecord) {
        match event.kind {
            EVENT_NOTE_ON if (FIRST_KEY..FIRST_KEY + FIELDS as u32).contains(&event.pitch) =>
                state.strike((event.pitch - FIRST_KEY) as usize, event.velocity),
            EVENT_NOTE_ON => state.play(event.pitch as f32 + event.cent / 100.0, event.velocity),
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
            if state.started && drone && !state.drone {
                state.resting = false;
                state.hands.rest();
            }
            state.drone = drone;
            return;
        }
        let real = mapping.value(value);
        match target {
            Target::Volume => state.gain = libm::powf(10.0, real / 20.0),
            Target::Pitch => {state.pitch = real; state.tune();}
            Target::Scale => {state.scale = (real as usize).min(SCALES.len() - 1); state.tune();}
            Target::Kind => {
                state.params.kind = if real < 0.5 {Kind::Pan} else {Kind::Tongue};
                state.apply_params();
                state.tune();
            }
            Target::Touch => {state.params.touch = real; state.apply_params();}
            Target::Ring => {state.params.ring = real; state.apply_params();}
            Target::Shimmer => {state.params.shimmer = real; state.apply_params();}
            Target::Body => state.body = real,
            Target::Pace => state.pace = real,
            Target::Reverb => state.reverb_mix = real,
            Target::Drone => {}
        }
    }
}
