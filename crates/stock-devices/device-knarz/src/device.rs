//! The device around voice and sequencer: parameters, sequence fields, events, audio.

use abi::{bool_value, int_value, Block, BlockFlags, EventRecord, FieldValue, ParamValue, EVENT_CHOKE, EVENT_NOTE_OFF, EVENT_NOTE_ON};
use dsp::held_notes::HeldNotes;
use math::value_mapping::LinearInteger;
use opendrum_device::Mapping;
use crate::pattern::{Pattern, StepEvent, PATTERN_COUNT};
use crate::voice::{Params, Voice, ALL, OSCILLATORS};

const CHUNK: usize = 128;
const PATTERN_MAPPING: LinearInteger = LinearInteger {min: 0, max: PATTERN_COUNT as i32 - 1};
const UNIT: Mapping = Mapping::Linear(0.0, 1.0);
const PITCH: Mapping = Mapping::Linear(-12.0, 12.0);
const WAVE: Mapping = Mapping::Index(2);
/// The key of the lowest note, A0.
const LOWEST_KEY: i32 = 21;

/// What a parameter sets.
#[derive(Clone, Copy, PartialEq)]
enum Target {
    Volume, PatternIndex, Peak, Cutoff, Attack, Decay, EgInt, LfoRate, LfoInt, Pitch(usize), Wave(usize), Mute(usize), Group,
    LfoAmp, LfoPitch, LfoCutoff, LfoWave, Sustain, AmpEg
}

// WASM CONTRACT: the field keys and ranges of schema.json
const PARAMS: [(u16, Mapping, Target); 25] = [
    (11, Mapping::Linear(-36.0, 6.0), Target::Volume), (12, Mapping::Index(8), Target::PatternIndex),
    (21, UNIT, Target::Peak), (22, UNIT, Target::Cutoff), (23, UNIT, Target::Attack), (24, UNIT, Target::Decay),
    (25, UNIT, Target::EgInt), (26, UNIT, Target::LfoRate), (27, UNIT, Target::LfoInt),
    (28, PITCH, Target::Pitch(0)), (29, PITCH, Target::Pitch(1)), (30, PITCH, Target::Pitch(2)),
    (31, WAVE, Target::Wave(0)), (32, WAVE, Target::Wave(1)), (33, WAVE, Target::Wave(2)),
    (34, UNIT, Target::Mute(0)), (35, UNIT, Target::Mute(1)), (36, UNIT, Target::Mute(2)), (37, Mapping::Index(3), Target::Group),
    (38, UNIT, Target::LfoAmp), (39, UNIT, Target::LfoPitch), (40, UNIT, Target::LfoCutoff), (41, WAVE, Target::LfoWave),
    (42, UNIT, Target::Sustain), (43, UNIT, Target::AmpEg)
];
const PATTERNS: u16 = 60;
const STEPS: u16 = 1;
// no box field: the oscillators the editor's keys play, delivered only by `override_device_field`
const KEYS_FIELD: u16 = 90;

#[derive(Clone, Copy)]
struct Held {
    mask: u32,
    note: f32
}

pub struct State {
    voice: Voice,
    params: Params,
    group: usize,
    gain: f32,
    pattern: Pattern,
    keys: u32,
    held: HeldNotes<Held>,
    bpm: f32,
    sample_rate: f32,
    ids: [u32; PARAMS.len()],
    pattern_id: u32,
    steps_ids: [u32; PATTERN_COUNT],
    keys_id: u32,
    step_broadcast: u32
}

pub struct Device;

impl abi::Instrument for Device {
    type State = State;

    const GENERATES: bool = true;

    fn init(state: &mut State, sample_rate: f32) {
        state.voice = Voice::new(sample_rate);
        state.params = Params::default();
        state.group = 2;
        state.gain = 1.0;
        state.pattern = Pattern::new();
        state.keys = 0;
        state.held.clear();
        state.bpm = 120.0;
        state.sample_rate = sample_rate;
        for (index, (key, _, target)) in PARAMS.iter().enumerate() {
            state.ids[index] = abi::bind_parameter(&[*key]);
            if *target == Target::PatternIndex {state.pattern_id = state.ids[index];}
        }
        for pattern in 0..PATTERN_COUNT {
            state.steps_ids[pattern] = abi::observe_field(&[PATTERNS, pattern as u16, STEPS]);
        }
        state.keys_id = abi::observe_field(&[KEYS_FIELD]);
        state.step_broadcast = abi::bind_broadcast_int_array(&[0], OSCILLATORS as u32 + 1);
    }

    fn field_changed(state: &mut State, id: u32, value: FieldValue) {
        match value {
            // the editor's live values arrive as floats
            FieldValue::Float(keys) if id == state.keys_id => state.keys = keys as u32,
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
        let count = state.pattern.generate((from, to), state.group, select, flags, out);
        let slot = abi::broadcast_ptr(state.step_broadcast);
        if slot != 0 {
            let slots = unsafe {core::slice::from_raw_parts_mut(slot as *mut i32, OSCILLATORS + 1)};
            slots[..OSCILLATORS].copy_from_slice(&state.pattern.playing());
            slots[OSCILLATORS] = state.pattern.index() as i32;
        }
        count
    }

    fn process_audio(state: &mut State, output: [&mut [f32]; 2], block: &Block) {
        state.bpm = block.bpm;
        if state.voice.is_silent() {return;}
        let [left, right] = output;
        for (left, right) in left.chunks_mut(CHUNK).zip(right.chunks_mut(CHUNK)) {
            let mut mono = [0.0; CHUNK];
            state.voice.process(&state.params, &mut mono[..left.len()]);
            for (index, value) in mono[..left.len()].iter().enumerate() {
                left[index] += *value * state.gain;
                right[index] += *value * state.gain;
            }
        }
    }

    fn handle_event(state: &mut State, event: &EventRecord) {
        match event.kind {
            EVENT_NOTE_ON => match StepEvent::unpack(event.pitch) {
                Some(step) => if step.hit {
                    let seconds = (event.duration * 60.0 / (state.bpm as f64 * dsp::ppqn::QUARTER)) as f32;
                    let gate = if step.hold {f32::INFINITY} else {seconds};
                    state.voice.trigger(step.mask, step.note as f32, gate, step.legato, &state.params);
                } else {
                    state.voice.release(step.mask);
                },
                None => {
                    let mask = if state.keys == 0 {ALL} else {state.keys & ALL};
                    let legato = state.held.last().is_some_and(|held| held.mask == mask);
                    let note = (event.pitch as i32 - LOWEST_KEY) as f32 + event.cent / 100.0;
                    state.held.push(event.id, Held {mask, note});
                    state.voice.trigger(mask, note, f32::INFINITY, legato, &state.params);
                }
            },
            EVENT_NOTE_OFF => if let Some(released) = state.held.release(event.id) {
                let before = state.held.last();
                if before.is_none_or(|held| held.mask != released.mask) {state.voice.release(released.mask);}
                // back to the key still held, without a new attack
                if let Some(Held {mask, note}) = before.filter(|held| held.mask == released.mask && !state.voice.is_silent()) {
                    state.voice.trigger(mask, note, f32::INFINITY, true, &state.params);
                }
            },
            EVENT_CHOKE => {
                state.held.clear();
                state.voice = Voice::new(state.sample_rate);
            }
            _ => {}
        }
    }

    fn reset(state: &mut State) {
        state.voice = Voice::new(state.sample_rate);
        state.held.clear();
        state.pattern.reset();
    }

    fn parameter_changed(state: &mut State, id: u32, value: ParamValue) {
        let Some(index) = state.ids.iter().position(|bound| *bound == id) else {return;};
        let (_, mapping, target) = PARAMS[index];
        let params = &mut state.params;
        match target {
            Target::Volume => state.gain = libm::powf(10.0, mapping.value(value) / 20.0),
            Target::PatternIndex => {
                let selected = mapping.value(value).max(0.0) as usize;
                match value {
                    ParamValue::Unit(_) | ParamValue::Modulated {..} => state.pattern.set_index(selected),
                    _ => state.pattern.request_index(selected)
                }
            }
            Target::Peak => params.peak = mapping.value(value),
            Target::Cutoff => params.cutoff = mapping.value(value),
            Target::Attack => params.attack = mapping.value(value),
            Target::Decay => params.decay = mapping.value(value),
            Target::EgInt => params.eg_int = mapping.value(value),
            Target::LfoRate => params.lfo_rate = mapping.value(value),
            Target::LfoInt => params.lfo_int = mapping.value(value),
            Target::Pitch(oscillator) => params.pitch[oscillator] = mapping.value(value),
            Target::Wave(oscillator) => params.square[oscillator] = mapping.value(value) > 0.5,
            Target::LfoWave => params.lfo_square = mapping.value(value) > 0.5,
            Target::Group => state.group = mapping.value(value) as usize,
            Target::Mute(oscillator) => params.mute[oscillator] = bool_value(value),
            Target::LfoAmp => params.lfo_amp = bool_value(value),
            Target::LfoPitch => params.lfo_pitch = bool_value(value),
            Target::LfoCutoff => params.lfo_cutoff = bool_value(value),
            Target::Sustain => params.sustain = bool_value(value),
            Target::AmpEg => params.amp_eg = bool_value(value)
        }
    }
}

#[cfg(test)]
mod tests {
    use abi::Instrument;
    use super::*;

    const RATE: f32 = 48_000.0;

    fn event(kind: u32, id: u32, pitch: u32) -> EventRecord {
        EventRecord {position: 0.0, offset: 0, kind, id, pitch, velocity: 1.0, cent: 0.0, duration: 0.0}
    }

    const LOW: u32 = LOWEST_KEY as u32 + 24;

    // one dark oscillator that holds
    fn prepare(state: &mut State) {
        state.params = Params {pitch: [0.0; 3], mute: [false, true, true], cutoff: 0.25, peak: 0.0, eg_int: 0.0, sustain: true, ..Params::default()};
    }

    fn play(state: &mut State) -> Vec<f32> {
        let mut output = vec![0.0; 48_000];
        for chunk in output.chunks_mut(128) {state.voice.process(&state.params, chunk);}
        output.split_off(12_000)
    }

    fn frequency(samples: &[f32]) -> f32 {
        samples.windows(2).filter(|pair| pair[0] <= 0.0 && pair[1] > 0.0).count() as f32 * RATE / samples.len() as f32
    }

    #[test]
    fn a_released_finger_glides_back_to_the_one_still_down() {
        // SAFETY: the engine hands out a zeroed state as well, `init` fills it
        let mut state: Box<State> = unsafe {Box::new(core::mem::zeroed())};
        Device::init(&mut state, RATE);
        prepare(&mut state);
        Device::handle_event(&mut state, &event(EVENT_NOTE_ON, 1, LOW));
        let low = frequency(&play(&mut state));
        Device::handle_event(&mut state, &event(EVENT_NOTE_ON, 2, LOW + 12));
        let high = frequency(&play(&mut state));
        Device::handle_event(&mut state, &event(EVENT_NOTE_OFF, 2, LOW + 12));
        let back = frequency(&play(&mut state));
        assert!((high / low - 2.0).abs() < 0.1, "{low} {high}");
        assert!((back / low - 1.0).abs() < 0.05, "{low} {back}");
        Device::handle_event(&mut state, &event(EVENT_NOTE_OFF, 1, LOW));
        assert!(state.held.is_empty());
    }
}
