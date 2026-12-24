//! The device around bodies and sequencer: parameters, fields, events, the hands of the editor, the room.

use abi::{int_value, Block, BlockFlags, EventRecord, FieldValue, ParamValue, EVENT_CHOKE, EVENT_NOTE_ON};
use dsp::freeverb::FreeVerb;
use math::random::Mulberry32;
use math::value_mapping::LinearInteger;
use opendrum_device::Mapping;
use crate::body::{Body, Kind, Params, Shape, CONTROL};
use crate::pattern::{Pattern, StepEvent, PATTERN_COUNT, VOICES};

const PATTERN_MAPPING: LinearInteger = LinearInteger {min: 0, max: PATTERN_COUNT as i32 - 1};
const UNIT: Mapping = Mapping::Linear(0.0, 1.0);
const SEMITONES: Mapping = Mapping::Linear(-12.0, 12.0);
/// The keys of the eight, every other key plays a bowl in its own pitch.
const FIRST_KEY: u32 = 36;
const MELODY: usize = 8;
const BODIES: usize = VOICES + MELODY;
const REVERB_SECONDS: f32 = 8.0;
const REVERB_GAIN: f32 = 5.0;
const PLAIN: f32 = 0.55;
const RUB: f32 = 0.75;

// WASM CONTRACT: the order of KlangkreisVoices.ts
const SHAPES: [Shape; VOICES] = [
    Shape {kind: Kind::Bowl, frequency: 130.81, ring: 30.0, swell: 1.7, panning: -0.35},
    Shape {kind: Kind::Bowl, frequency: 196.0, ring: 24.0, swell: 2.1, panning: 0.0},
    Shape {kind: Kind::Bowl, frequency: 329.63, ring: 17.0, swell: 2.8, panning: 0.35},
    Shape {kind: Kind::Bowl, frequency: 392.0, ring: 15.0, swell: 3.1, panning: 0.4},
    Shape {kind: Kind::Bowl, frequency: 440.0, ring: 14.0, swell: 3.4, panning: 0.6},
    Shape {kind: Kind::Bowl, frequency: 587.33, ring: 12.0, swell: 3.8, panning: 0.65},
    Shape {kind: Kind::Gong, frequency: 65.41, ring: 20.0, swell: 1.5, panning: -0.6},
    Shape {kind: Kind::Cymbals, frequency: 2093.0, ring: 9.0, swell: 3.5, panning: 0.7}
];

/// What a parameter sets.
#[derive(Clone, Copy, PartialEq)]
enum Target {Volume, PatternIndex, Pace, Pitch, Beating, Decay, Mallet, Reverb, Human, Tune(usize), Level(usize)}

const GLOBALS: usize = 9;
const PARAMS: usize = GLOBALS + VOICES * 2;

// WASM CONTRACT: the field keys and ranges of schema.json
const fn param(index: usize) -> (u16, Mapping, Target) {
    match index {
        0 => (10, Mapping::Linear(-36.0, 6.0), Target::Volume),
        1 => (11, Mapping::Index(PATTERN_COUNT as i32), Target::PatternIndex),
        2 => (12, Mapping::Index(4), Target::Pace),
        3 => (13, SEMITONES, Target::Pitch),
        4 => (14, UNIT, Target::Beating),
        5 => (15, UNIT, Target::Decay),
        6 => (16, UNIT, Target::Mallet),
        7 => (17, UNIT, Target::Reverb),
        8 => (18, UNIT, Target::Human),
        _ if index < GLOBALS + VOICES => (20 + (index - GLOBALS) as u16, SEMITONES, Target::Tune(index - GLOBALS)),
        _ => (30 + (index - GLOBALS - VOICES) as u16, UNIT, Target::Level(index - GLOBALS - VOICES))
    }
}
const PATTERNS: u16 = 60;
const STEPS: u16 = 1;
// no box fields: how fast the editor rubs each voice, and a hand on all of them, delivered only by `override_device_field`
const RUB_FIELDS: u16 = 90;
const DAMP_FIELD: u16 = 98;

pub struct State {
    bodies: [Body; BODIES],
    params: Params,
    tunes: [f32; VOICES],
    levels: [f32; VOICES],
    gain: f32,
    pace: usize,
    human: f32,
    reverb_mix: f32,
    pattern: Pattern,
    // the stick of the editor, that of the sequence and where they are on their way to them
    hands: [f32; VOICES],
    rubbed: [f32; VOICES],
    speeds: [f32; VOICES],
    next_melody: usize,
    chance: Mulberry32,
    ids: [u32; PARAMS],
    pattern_id: u32,
    steps_ids: [u32; PATTERN_COUNT],
    rub_ids: [u32; VOICES],
    damp_id: u32,
    step_broadcast: u32,
    level_broadcast: u32,
    sample_rate: f32,
    // samples until the room has died away
    reverb_left: usize,
    reverb: FreeVerb
}

impl State {
    fn apply_params(&mut self) {
        for (index, body) in self.bodies.iter_mut().enumerate() {
            let tune = self.tunes.get(index).copied().unwrap_or(0.0);
            body.set_params(Params {transpose: self.params.transpose + tune, ..self.params});
        }
    }

    fn silence(&mut self) {
        for body in self.bodies.iter_mut() {body.silence();}
        self.rubbed = [0.0; VOICES];
        self.speeds = [0.0; VOICES];
        if self.reverb_left > 0 {self.reverb.clear();}
        self.reverb_left = 0;
    }

    fn play_step(&mut self, step: StepEvent) {
        for voice in 0..VOICES {
            self.rubbed[voice] = if step.rubs(voice) {if step.is_accent(voice) {1.0} else {RUB}} else {0.0};
            if !step.strikes(voice) {continue;}
            let velocity = if step.is_accent(voice) {1.0} else {PLAIN};
            // a loose hand is late now and then and never hits twice alike
            let late = self.chance.uniform() * self.human * 0.07 * self.sample_rate;
            let weaker = 1.0 - self.chance.uniform() * self.human * 0.5;
            self.bodies[voice].strike(velocity * weaker, late as usize);
        }
    }

    fn play_key(&mut self, pitch: u32, cent: f32, velocity: f32) {
        if (FIRST_KEY..FIRST_KEY + VOICES as u32).contains(&pitch) {
            return self.bodies[(pitch - FIRST_KEY) as usize].strike(velocity, 0);
        }
        let body = &mut self.bodies[VOICES + self.next_melody];
        self.next_melody = (self.next_melody + 1) % MELODY;
        body.silence();
        body.set_frequency(440.0 * libm::exp2f((pitch as f32 + cent / 100.0 - 69.0) / 12.0));
        body.strike(velocity, 0);
    }
}

pub struct Device;

impl abi::Instrument for Device {
    type State = State;

    const GENERATES: bool = true;

    fn init(state: &mut State, sample_rate: f32) {
        for (index, body) in state.bodies.iter_mut().enumerate() {
            let shape = SHAPES.get(index).copied().unwrap_or(Shape {panning: 0.0, ..SHAPES[2]});
            body.init(shape, sample_rate);
        }
        state.params = Params::default();
        state.tunes = [0.0; VOICES];
        state.levels = [0.75; VOICES];
        state.gain = 1.0;
        state.pace = 1;
        state.human = 0.2;
        state.reverb_mix = 0.35;
        state.pattern = Pattern::new();
        state.hands = [0.0; VOICES];
        state.rubbed = [0.0; VOICES];
        state.speeds = [0.0; VOICES];
        state.next_melody = 0;
        state.chance = Mulberry32::new(0x4b4c_414e);
        state.sample_rate = sample_rate;
        state.reverb_left = 0;
        state.reverb.init(sample_rate);
        state.reverb.room_size = 0.85;
        state.reverb.damp = 0.35;
        for index in 0..PARAMS {
            let (key, _, target) = param(index);
            state.ids[index] = abi::bind_parameter(&[key]);
            if target == Target::PatternIndex {state.pattern_id = state.ids[index];}
        }
        for pattern in 0..PATTERN_COUNT {state.steps_ids[pattern] = abi::observe_field(&[PATTERNS, pattern as u16, STEPS]);}
        for voice in 0..VOICES {state.rub_ids[voice] = abi::observe_field(&[RUB_FIELDS + voice as u16]);}
        state.damp_id = abi::observe_field(&[DAMP_FIELD]);
        state.step_broadcast = abi::bind_broadcast_int_array(&[0], 2);
        state.level_broadcast = abi::bind_broadcast(&[1], VOICES as u32);
    }

    fn field_changed(state: &mut State, id: u32, value: FieldValue) {
        match value {
            // the editor's live values arrive as floats
            FieldValue::Float(value) if id == state.damp_id => if value > 0.0 {
                for body in state.bodies.iter_mut() {body.damp();}
            },
            FieldValue::Float(value) => if let Some(voice) = state.rub_ids.iter().position(|bound| *bound == id) {
                state.hands[voice] = value.clamp(0.0, 1.0);
            },
            FieldValue::Ints(words) => if let Some(index) = state.steps_ids.iter().position(|bound| *bound == id) {
                state.pattern.set_steps(index, words);
            },
            _ => {}
        }
    }

    fn generate_events(state: &mut State, from: f64, to: f64, flags: BlockFlags, out: &mut [EventRecord]) -> usize {
        let pattern_id = state.pattern_id;
        // only automation selects at a step, a stored selection waits for the bar
        let select = |position: f64| abi::parameter_at(pattern_id, position)
            .filter(|value| matches!(value, ParamValue::Unit(_) | ParamValue::Modulated {..}))
            .map(|value| int_value(value, &PATTERN_MAPPING).max(0) as usize);
        let count = state.pattern.generate((from, to), (1 << state.pace) as f64, select, flags, out);
        if state.pattern.step() < 0 {state.rubbed = [0.0; VOICES];}
        let slot = abi::broadcast_ptr(state.step_broadcast);
        if slot != 0 {
            unsafe {
                *(slot as *mut i32) = state.pattern.step();
                *(slot as *mut i32).add(1) = state.pattern.index() as i32;
            }
        }
        count
    }

    fn process_audio(state: &mut State, output: [&mut [f32]; 2], _block: &Block) {
        let [left, right] = output;
        for (left, right) in left.chunks_mut(CONTROL).zip(right.chunks_mut(CONTROL)) {
            let frames = left.len();
            let mut dry = [[0.0f32; CONTROL]; 2];
            let mut sounding = false;
            for (index, body) in state.bodies.iter_mut().enumerate() {
                let (speed, level) = if index < VOICES {
                    // the stick gets going and stops, it does not jump
                    let target = state.hands[index].max(state.rubbed[index]);
                    let speed = &mut state.speeds[index];
                    *speed += (target - *speed) * 0.02;
                    if *speed < 0.01 {*speed = 0.0;}
                    (if target == 0.0 {0.0} else {*speed}, state.levels[index])
                } else {
                    (0.0, 0.75)
                };
                if speed == 0.0 && body.is_silent() {continue;}
                sounding = true;
                let [dry_left, dry_right] = &mut dry;
                body.process(speed, level * level * 1.8, &mut dry_left[..frames], &mut dry_right[..frames]);
            }
            if sounding {state.reverb_left = (REVERB_SECONDS * state.sample_rate) as usize;}
            if state.reverb_left == 0 {continue;}
            state.reverb_left = state.reverb_left.saturating_sub(frames);
            state.reverb.dry_gain = 1.0 - state.reverb_mix * 0.5;
            state.reverb.wet_gain = state.reverb_mix * REVERB_GAIN;
            let mut mixed = [[0.0f32; CONTROL]; 2];
            let [mixed_left, mixed_right] = &mut mixed;
            state.reverb.process(&dry[0], &dry[1], mixed_left, mixed_right, 0, frames);
            for index in 0..frames {
                left[index] += limit(mixed_left[index]) * state.gain;
                right[index] += limit(mixed_right[index]) * state.gain;
            }
        }
        let slot = abi::broadcast_ptr(state.level_broadcast);
        if slot != 0 {
            let slots = unsafe {core::slice::from_raw_parts_mut(slot as *mut f32, VOICES)};
            for (slot, body) in slots.iter_mut().zip(&state.bodies) {*slot = body.loudness();}
        }
    }

    fn handle_event(state: &mut State, event: &EventRecord) {
        match event.kind {
            EVENT_NOTE_ON => match StepEvent::unpack(event.pitch) {
                Some(step) => state.play_step(step),
                None => state.play_key(event.pitch, event.cent, event.velocity)
            },
            EVENT_CHOKE => state.silence(),
            _ => {}
        }
    }

    fn reset(state: &mut State) {
        state.silence();
        state.pattern.reset();
    }

    fn parameter_changed(state: &mut State, id: u32, value: ParamValue) {
        let Some(index) = state.ids.iter().position(|bound| *bound == id) else {return;};
        let (_, mapping, target) = param(index);
        let real = mapping.value(value);
        match target {
            Target::Volume => state.gain = libm::powf(10.0, real / 20.0),
            Target::PatternIndex => match value {
                ParamValue::Unit(_) | ParamValue::Modulated {..} => state.pattern.set_index(real.max(0.0) as usize),
                _ => state.pattern.request_index(real.max(0.0) as usize)
            },
            Target::Pace => state.pace = (real as usize).min(3),
            Target::Reverb => state.reverb_mix = real,
            Target::Human => state.human = real,
            Target::Level(voice) => state.levels[voice] = real,
            Target::Pitch => {state.params.transpose = real; state.apply_params();}
            Target::Beating => {state.params.beating = real; state.apply_params();}
            Target::Decay => {state.params.decay = real; state.apply_params();}
            Target::Mallet => {state.params.mallet = real; state.apply_params();}
            Target::Tune(voice) => {state.tunes[voice] = real; state.apply_params();}
        }
    }
}

/// Leaves quiet sound alone and bends what gets too loud, never over one.
fn limit(value: f32) -> f32 {
    const KNEE: f32 = 0.6;
    let size = value.abs();
    if size <= KNEE {return value;}
    let over = (size - KNEE) / (1.0 - KNEE);
    libm::copysignf(KNEE + (1.0 - KNEE) * over / (1.0 + over), value)
}
