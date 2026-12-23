//! The device around voices and sequencer: parameters, pattern fields, events, audio.

use abi::{int_value, Block, BlockFlags, EventRecord, FieldValue, ParamValue, EVENT_CHOKE, EVENT_NOTE_ON};
use math::value_mapping::LinearInteger;
use opendrum_device::Mapping;
use crate::pattern::{channel_of, Kit, Pattern, PATTERN_COUNT};
use crate::voices::{Params, Voices, CHANNELS};

const CHUNK: usize = 128;
const PATTERN_MAPPING: LinearInteger = LinearInteger {min: 0, max: PATTERN_COUNT as i32 - 1};
const UNIT: Mapping = Mapping::Linear(0.0, 1.0);
const TOM_TUNE: Mapping = Mapping::Linear(-7.0, 7.0);
const SOUND: Mapping = Mapping::Index(2);

/// What a parameter sets.
#[derive(Clone, Copy, PartialEq)]
enum Target {
    Accent, Volume, PatternIndex, Level(usize), Second(usize),
    KickTune, KickTone, KickDecay, SnareTone, SnareSnappy, TomTune(usize), CymbalTone, CymbalDecay, OpenDecay
}

// WASM CONTRACT: the field keys and ranges of schema.json
const PARAMS: [(u16, Mapping, Target); 30] = [
    (10, UNIT, Target::Accent), (11, Mapping::Linear(-36.0, 6.0), Target::Volume), (12, Mapping::Index(16), Target::PatternIndex),
    (20, UNIT, Target::Level(0)), (21, Mapping::Linear(-12.0, 12.0), Target::KickTune), (22, UNIT, Target::KickTone), (23, UNIT, Target::KickDecay),
    (24, UNIT, Target::Level(1)), (25, UNIT, Target::SnareTone), (26, UNIT, Target::SnareSnappy),
    (27, UNIT, Target::Level(2)), (28, TOM_TUNE, Target::TomTune(0)), (29, SOUND, Target::Second(2)),
    (30, UNIT, Target::Level(3)), (31, TOM_TUNE, Target::TomTune(1)), (32, SOUND, Target::Second(3)),
    (33, UNIT, Target::Level(4)), (34, TOM_TUNE, Target::TomTune(2)), (35, SOUND, Target::Second(4)),
    (36, UNIT, Target::Level(5)), (37, SOUND, Target::Second(5)),
    (38, UNIT, Target::Level(6)), (39, SOUND, Target::Second(6)),
    (40, UNIT, Target::Level(7)),
    (41, UNIT, Target::Level(8)), (42, UNIT, Target::CymbalTone), (43, UNIT, Target::CymbalDecay),
    (44, UNIT, Target::Level(9)), (45, UNIT, Target::OpenDecay),
    (46, UNIT, Target::Level(10))
];
const PATTERNS: u16 = 60;
const LENGTH: u16 = 1;
const STEPS: u16 = 2;
const GROOVE_POINTER: [u16; 1] = [70];

pub struct State {
    voices: Voices,
    params: Params,
    kit: Kit,
    gain: f32,
    pattern: Pattern,
    sample_rate: f32,
    ids: [u32; PARAMS.len()],
    pattern_id: u32,
    length_ids: [u32; PATTERN_COUNT],
    steps_ids: [u32; PATTERN_COUNT],
    step_broadcast: u32,
    groove: abi::GrooveFollower
}

pub struct Device;

impl abi::Instrument for Device {
    type State = State;

    const GENERATES: bool = true;

    fn init(state: &mut State, sample_rate: f32) {
        state.voices = Voices::new(sample_rate);
        state.params = Params::default();
        state.kit = Kit {accent: 0.6, second: [false; CHANNELS]};
        state.gain = 1.0;
        state.pattern = Pattern::new();
        state.sample_rate = sample_rate;
        for (index, (key, _, target)) in PARAMS.iter().enumerate() {
            state.ids[index] = abi::bind_parameter(&[*key]);
            if *target == Target::PatternIndex {state.pattern_id = state.ids[index];}
        }
        for pattern in 0..PATTERN_COUNT {
            state.length_ids[pattern] = abi::observe_field(&[PATTERNS, pattern as u16, LENGTH]);
            state.steps_ids[pattern] = abi::observe_field(&[PATTERNS, pattern as u16, STEPS]);
        }
        state.step_broadcast = abi::bind_broadcast_int_array(&[0], 1);
        state.groove = abi::GrooveFollower::observe(&GROOVE_POINTER);
    }

    fn field_changed(state: &mut State, id: u32, value: FieldValue) {
        match value {
            FieldValue::Int(length) => if let Some(index) = state.length_ids.iter().position(|bound| *bound == id) {
                state.pattern.set_length(index, length.max(1) as usize);
            },
            FieldValue::Ints(words) => if let Some(index) = state.steps_ids.iter().position(|bound| *bound == id) {
                state.pattern.set_steps(index, words);
            },
            _ => {}
        }
    }

    fn generate_events(state: &mut State, from: f64, to: f64, flags: BlockFlags, out: &mut [EventRecord]) -> usize {
        let straight = state.groove.straight(from, to, flags.discontinuous());
        let groove = state.groove;
        let pattern_id = state.pattern_id;
        // only automation selects at a step, a stored selection waits for the bar
        let select = |position: f64| abi::parameter_at(pattern_id, position)
            .filter(|value| matches!(value, ParamValue::Unit(_) | ParamValue::Modulated {..}))
            .map(|value| int_value(value, &PATTERN_MAPPING).max(0) as usize);
        let count = state.pattern.generate((from, to), straight, &state.kit, |position| groove.warp(position), select, flags, out);
        let slot = abi::broadcast_ptr(state.step_broadcast);
        if slot != 0 {
            unsafe {*(slot as *mut i32) = state.pattern.step();}
        }
        count
    }

    fn process_audio(state: &mut State, output: [&mut [f32]; 2], _block: &Block) {
        if state.voices.is_silent() {return;}
        let [left, right] = output;
        for (left, right) in left.chunks_mut(CHUNK).zip(right.chunks_mut(CHUNK)) {
            let mut mono = [0.0; CHUNK];
            state.voices.process(&state.params, &mut mono[..left.len()]);
            for (index, value) in mono[..left.len()].iter().enumerate() {
                left[index] += *value * state.gain;
                right[index] += *value * state.gain;
            }
        }
    }

    fn handle_event(state: &mut State, event: &EventRecord) {
        match event.kind {
            EVENT_NOTE_ON => if let Some((channel, second)) = channel_of(event.pitch) {
                state.voices.trigger(channel, second, event.velocity, &state.params);
            },
            EVENT_CHOKE => state.voices = Voices::new(state.sample_rate),
            // a hit rings out
            _ => {}
        }
    }

    fn reset(state: &mut State) {
        state.voices = Voices::new(state.sample_rate);
        state.pattern.reset();
    }

    fn parameter_changed(state: &mut State, id: u32, value: ParamValue) {
        let Some(index) = state.ids.iter().position(|bound| *bound == id) else {return;};
        let (_, mapping, target) = PARAMS[index];
        let params = &mut state.params;
        let real = mapping.value(value);
        match target {
            Target::Accent => state.kit.accent = real,
            Target::Volume => state.gain = libm::powf(10.0, real / 20.0),
            Target::PatternIndex => match value {
                ParamValue::Unit(_) | ParamValue::Modulated {..} => state.pattern.set_index(real.max(0.0) as usize),
                _ => state.pattern.request_index(real.max(0.0) as usize)
            },
            Target::Level(channel) => params.level[channel] = real,
            Target::Second(channel) => state.kit.second[channel] = real > 0.5,
            Target::KickTune => params.kick_tune = real,
            Target::KickTone => params.kick_tone = real,
            Target::KickDecay => params.kick_decay = real,
            Target::SnareTone => params.snare_tone = real,
            Target::SnareSnappy => params.snare_snappy = real,
            Target::TomTune(slot) => params.tom_tune[slot] = real,
            Target::CymbalTone => params.cymbal_tone = real,
            Target::CymbalDecay => params.cymbal_decay = real,
            Target::OpenDecay => params.open_decay = real
        }
    }
}
