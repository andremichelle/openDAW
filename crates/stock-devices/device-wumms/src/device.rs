//! The device around voice and sequencer: parameters, sequence fields, touch effects, events, audio.

use abi::{bool_value, int_value, Block, BlockFlags, EventRecord, FieldValue, ParamValue, EVENT_CHOKE, EVENT_NOTE_OFF, EVENT_NOTE_ON};
use dsp::held_notes::HeldNotes;
use math::random::Mulberry32;
use math::value_mapping::LinearInteger;
use opendrum_device::Mapping;
use crate::pattern::{roll_of, touch, Pattern, Settings, StepEvent, PATTERN_COUNT, PLAIN_VELOCITY, ROLL_PULSES};
use crate::voice::{Hit, Knobs, Voice, BEND, DEFAULTS, KNOBS, PITCH, TIME};

const CHUNK: usize = 128;
const PATTERN_MAPPING: LinearInteger = LinearInteger {min: 0, max: PATTERN_COUNT as i32 - 1};
const UNIT: Mapping = Mapping::Linear(0.0, 1.0);
/// The key that plays the pitch knob's note (A1), the lowest step key.
pub const ROOT_KEY: i32 = 33;
const MUTE_SECONDS: f32 = 0.003;
const RANDOM_RANGE: f32 = 0.3;

/// What a parameter sets.
#[derive(Clone, Copy, PartialEq)]
enum Target {Accent, Volume, PatternIndex, Swing, Chain, Knob(usize), Roll, Octave, Sustain, Motion}

// WASM CONTRACT: the field keys and ranges of schema.json
const PARAMS: [(u16, Mapping, Target); 18] = [
    (10, UNIT, Target::Accent), (11, Mapping::Linear(-36.0, 6.0), Target::Volume), (12, Mapping::Index(16), Target::PatternIndex),
    (13, Mapping::Linear(-0.75, 0.75), Target::Swing), (14, Mapping::Integer(1, 16), Target::Chain),
    (20, PITCH_MAPPING, Target::Knob(0)), (21, UNIT, Target::Knob(1)), (22, UNIT, Target::Knob(2)),
    (23, UNIT, Target::Knob(3)), (24, UNIT, Target::Knob(4)), (25, UNIT, Target::Knob(5)), (26, UNIT, Target::Knob(6)),
    (27, UNIT, Target::Knob(7)), (28, UNIT, Target::Knob(8)),
    (30, Mapping::Index(7), Target::Roll), (31, Mapping::Index(3), Target::Octave), (32, UNIT, Target::Sustain), (33, UNIT, Target::Motion)
];
const PITCH_MAPPING: Mapping = Mapping::Linear(0.0, 60.0);
const PATTERNS: u16 = 60;
const STEPS: u16 = 1;
const MOTION: u16 = 2;
const SOUND: u16 = 3;
// no box fields: local values, delivered only by `override_device_field`
const HELD_FIELD: u16 = 90;
const LIVE_FIELD: u16 = 91;

pub struct State {
    voice: Voice,
    knobs: Knobs,
    // the values of the current step's motion and of the random effect, 0 to 1
    moved: [Option<f32>; KNOBS],
    scattered: [Option<f32>; KNOBS],
    settings: Settings,
    // the knobs being recorded follow the hand
    live: i32,
    octave: f32,
    sustain: bool,
    motion: bool,
    gain: f32,
    mute: f32,
    pattern: Pattern,
    random: Mulberry32,
    // note and velocity
    held_notes: HeldNotes<(f32, f32)>,
    bpm: f32,
    // counts down to the next hit of a roll while the transport stands
    roll_clock: f64,
    sample_rate: f32,
    ids: [u32; PARAMS.len()],
    pattern_id: u32,
    steps_ids: [u32; PATTERN_COUNT],
    motion_ids: [u32; PATTERN_COUNT],
    sound_ids: [u32; PATTERN_COUNT],
    held_id: u32,
    live_id: u32,
    step_broadcast: u32
}

impl State {
    fn sounding(&self) -> Knobs {
        core::array::from_fn(|knob| {
            let map = |unit: f32| if knob == PITCH {PITCH_MAPPING.value(ParamValue::Unit(unit))} else {unit};
            if self.live >> knob & 1 == 1 {return self.knobs[knob];}
            self.scattered[knob].or(self.moved[knob])
                .or_else(|| self.pattern.sound_of(self.pattern.playing(), knob))
                .map_or(self.knobs[knob], map)
        })
    }

    fn play_key(&mut self, note: f32, velocity: f32, legato: bool) {
        let reverse = self.settings.held & touch::REVERSE != 0;
        self.voice.trigger(Hit {note, velocity, gate: f32::INFINITY, legato, reverse});
    }

    fn seconds(&self, pulses: f64) -> f32 {(pulses * 60.0 / (self.bpm as f64 * dsp::ppqn::QUARTER)) as f32}

    fn play_step(&mut self, step: StepEvent, velocity: f32, duration: f64) {
        let held = self.settings.held;
        let moving = self.motion && held & touch::NO_MOTION == 0;
        for knob in 0..KNOBS {
            // a movement lasts until the sequence moves that knob again
            if !moving {self.moved[knob] = None;}
            else if let Some(unit) = self.pattern.motion_at(step.pattern, step.slot, knob) {self.moved[knob] = Some(unit);}
        }
        self.scattered = [None; KNOBS];
        if held & touch::RANDOM != 0 {
            for knob in [PITCH, BEND, TIME] {
                let unit = if knob == PITCH {self.knobs[knob] / 60.0} else {self.knobs[knob]};
                self.scattered[knob] = Some((unit + (self.random.uniform() as f32 * 2.0 - 1.0) * RANDOM_RANGE).clamp(0.0, 1.0));
            }
        }
        if step.hit {
            let gate = if step.hold {f32::INFINITY} else {self.seconds(duration)};
            self.voice.trigger(Hit {note: step.note as f32, velocity, gate, legato: step.legato, reverse: step.reverse});
        } else if self.held_notes.is_empty() && step.legato {
            // the slide led to a step without a hit
            self.voice.release();
        }
    }
}

pub struct Device;

impl abi::Instrument for Device {
    type State = State;

    const GENERATES: bool = true;

    fn init(state: &mut State, sample_rate: f32) {
        state.voice = Voice::new(sample_rate);
        state.knobs = DEFAULTS;
        state.moved = [None; KNOBS];
        state.scattered = [None; KNOBS];
        state.settings = Settings {accent: 0.6, swing: 0.0, chain: 1, roll: 0, held: 0};
        state.live = 0;
        state.octave = 0.0;
        state.sustain = false;
        state.motion = true;
        state.gain = 1.0;
        state.mute = 1.0;
        state.pattern = Pattern::new();
        state.random = Mulberry32::new(0x5EED);
        state.held_notes.clear();
        state.bpm = 120.0;
        state.roll_clock = 0.0;
        state.sample_rate = sample_rate;
        for (index, (key, _, target)) in PARAMS.iter().enumerate() {
            state.ids[index] = abi::bind_parameter(&[*key]);
            if *target == Target::PatternIndex {state.pattern_id = state.ids[index];}
        }
        for pattern in 0..PATTERN_COUNT {
            state.steps_ids[pattern] = abi::observe_field(&[PATTERNS, pattern as u16, STEPS]);
            state.motion_ids[pattern] = abi::observe_field(&[PATTERNS, pattern as u16, MOTION]);
            state.sound_ids[pattern] = abi::observe_field(&[PATTERNS, pattern as u16, SOUND]);
        }
        state.held_id = abi::observe_field(&[HELD_FIELD]);
        state.live_id = abi::observe_field(&[LIVE_FIELD]);
        state.step_broadcast = abi::bind_broadcast_int_array(&[0], 2);
    }

    fn field_changed(state: &mut State, id: u32, value: FieldValue) {
        match value {
            // the editor's live values arrive as floats
            FieldValue::Float(held) if id == state.held_id => {
                let held = held as i32;
                let started = roll_of(state.settings.held, 0) == 0 && roll_of(held, 0) > 0;
                if started {state.roll_clock = 0.0;}
                state.settings.held = held;
                state.pattern.hold_loop(held & touch::LOOP != 0);
                if held & touch::RANDOM == 0 {state.scattered = [None; KNOBS];}
            }
            FieldValue::Float(live) if id == state.live_id => state.live = live as i32,
            FieldValue::Ints(words) => {
                let find = |ids: &[u32; PATTERN_COUNT]| ids.iter().position(|bound| *bound == id);
                if let Some(index) = find(&state.steps_ids) {state.pattern.set_steps(index, words);}
                else if let Some(index) = find(&state.sound_ids) {state.pattern.set_sound(index, words);}
                else if let Some(index) = find(&state.motion_ids) {
                    state.pattern.set_motion(index, words);
                    if words.iter().all(|word| *word == 0) {state.moved = [None; KNOBS];}
                }
            }
            _ => {}
        }
    }

    fn generate_events(state: &mut State, from: f64, to: f64, flags: BlockFlags, out: &mut [EventRecord]) -> usize {
        let pattern_id = state.pattern_id;
        // only automation selects at a step, a stored selection waits for the bar
        let select = |position: f64| abi::parameter_at(pattern_id, position)
            .filter(|value| matches!(value, ParamValue::Unit(_) | ParamValue::Modulated {..}))
            .map(|value| int_value(value, &PATTERN_MAPPING).max(0) as usize);
        let playing = state.pattern.playing();
        let settings = state.settings;
        let count = state.pattern.generate((from, to), &settings, select, flags, out);
        if state.pattern.playing() != playing || state.pattern.step() < 0 {state.moved = [None; KNOBS];}
        let slot = abi::broadcast_ptr(state.step_broadcast);
        if slot != 0 {
            unsafe {
                *(slot as *mut i32) = state.pattern.step();
                *(slot as *mut i32).add(1) = state.pattern.playing() as i32;
            }
        }
        count
    }

    fn process_audio(state: &mut State, output: [&mut [f32]; 2], block: &Block) {
        state.bpm = block.bpm;
        let [left, right] = output;
        let rolling = roll_of(state.settings.held, 0);
        if !block.flags.playing() && rolling > 0 {
            state.roll_clock -= left.len() as f64;
            if state.roll_clock <= 0.0 {
                let pulses = ROLL_PULSES[rolling - 1];
                state.roll_clock += state.seconds(pulses) as f64 * state.sample_rate as f64;
                let gate = state.seconds(pulses * 0.6);
                state.voice.trigger(Hit {note: 0.0, velocity: PLAIN_VELOCITY, gate, legato: false,
                    reverse: state.settings.held & touch::REVERSE != 0});
            }
        }
        let held = state.settings.held;
        let open = if held & touch::MUTE != 0 {0.0} else {1.0};
        if state.voice.is_silent() {
            state.mute = open;
            return;
        }
        let octaves = if held & touch::TWO_OCTAVES != 0 {2.0} else if held & touch::OCTAVE != 0 {1.0} else {state.octave};
        let sustain = state.sustain || held & touch::SUSTAIN != 0;
        let fade = 1.0 / (MUTE_SECONDS * state.sample_rate);
        for (left, right) in left.chunks_mut(CHUNK).zip(right.chunks_mut(CHUNK)) {
            let mut mono = [0.0; CHUNK];
            let knobs = state.sounding();
            state.voice.process(&knobs, octaves, sustain, &mut mono[..left.len()]);
            for (index, value) in mono[..left.len()].iter().enumerate() {
                state.mute += (open - state.mute).clamp(-fade, fade);
                let value = *value * state.gain * state.mute;
                left[index] += value;
                right[index] += value;
            }
        }
    }

    fn handle_event(state: &mut State, event: &EventRecord) {
        match event.kind {
            EVENT_NOTE_ON => match StepEvent::unpack(event.pitch) {
                Some(step) => state.play_step(step, event.velocity, event.duration),
                None => {
                    let legato = !state.held_notes.is_empty();
                    let note = (event.pitch as i32 - ROOT_KEY) as f32 + event.cent / 100.0;
                    state.held_notes.push(event.id, (note, event.velocity));
                    state.play_key(note, event.velocity, legato);
                }
            },
            EVENT_NOTE_OFF => if state.held_notes.release(event.id).is_some() {
                // back to the key still held, without a new hit
                match state.held_notes.last() {
                    Some((note, velocity)) => if !state.voice.is_silent() {state.play_key(note, velocity, true);},
                    None => state.voice.release()
                }
            },
            EVENT_CHOKE => {
                state.held_notes.clear();
                state.voice = Voice::new(state.sample_rate);
            }
            _ => {}
        }
    }

    fn reset(state: &mut State) {
        state.voice = Voice::new(state.sample_rate);
        state.held_notes.clear();
        state.moved = [None; KNOBS];
        state.scattered = [None; KNOBS];
        state.pattern.reset();
    }

    fn parameter_changed(state: &mut State, id: u32, value: ParamValue) {
        let Some(index) = state.ids.iter().position(|bound| *bound == id) else {return;};
        let (_, mapping, target) = PARAMS[index];
        match target {
            Target::Sustain => return state.sustain = bool_value(value),
            Target::Motion => return state.motion = bool_value(value),
            _ => {}
        }
        let real = mapping.value(value);
        match target {
            Target::Accent => state.settings.accent = real,
            Target::Volume => state.gain = libm::powf(10.0, real / 20.0),
            Target::PatternIndex => match value {
                ParamValue::Unit(_) | ParamValue::Modulated {..} => state.pattern.set_index(real.max(0.0) as usize),
                _ => state.pattern.request_index(real.max(0.0) as usize)
            },
            Target::Swing => state.settings.swing = real,
            Target::Chain => state.settings.chain = real.max(1.0) as usize,
            Target::Knob(knob) => state.knobs[knob] = real,
            Target::Roll => state.settings.roll = real as usize,
            Target::Octave => state.octave = real,
            Target::Sustain | Target::Motion => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use abi::Instrument;
    use crate::voice::{DECAY, DRIVE, LEVEL, TONE};
    use super::*;

    const RATE: f32 = 48_000.0;

    fn event(kind: u32, id: u32, pitch: u32) -> EventRecord {
        EventRecord {position: 0.0, offset: 0, kind, id, pitch, velocity: 1.0, cent: 0.0, duration: 0.0}
    }

    const LOW: u32 = ROOT_KEY as u32 + 12;

    // a plain tone that does not fall
    fn play(state: &mut State) -> Vec<f32> {
        let mut knobs = DEFAULTS;
        for (knob, value) in [(LEVEL, 0.0), (DRIVE, 0.0), (TONE, 1.0), (DECAY, 1.0), (BEND, 0.0)] {knobs[knob] = value;}
        let mut output = vec![0.0; 24_000];
        for chunk in output.chunks_mut(128) {state.voice.process(&knobs, 0.0, true, chunk);}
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
        Device::handle_event(&mut state, &event(EVENT_NOTE_ON, 1, LOW));
        let low = frequency(&play(&mut state));
        Device::handle_event(&mut state, &event(EVENT_NOTE_ON, 2, LOW + 12));
        let high = frequency(&play(&mut state));
        Device::handle_event(&mut state, &event(EVENT_NOTE_OFF, 2, LOW + 12));
        let back = frequency(&play(&mut state));
        assert!((high / low - 2.0).abs() < 0.1, "{low} {high}");
        assert!((back / low - 1.0).abs() < 0.05, "{low} {back}");
        Device::handle_event(&mut state, &event(EVENT_NOTE_OFF, 1, LOW));
        assert!(state.held_notes.is_empty());
    }
}
