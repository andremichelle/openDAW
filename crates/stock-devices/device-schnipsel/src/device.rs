//! The device around parts and sequencer: parameters, sequence fields, samples, events, reverb and isolator.

use abi::{bool_value, int_value, Block, BlockFlags, EventRecord, FieldValue, ParamValue, EVENT_CHOKE, EVENT_NOTE_OFF, EVENT_NOTE_ON};
use dsp::freeverb::FreeVerb;
use dsp::svf::{Svf, SvfCoefficients};
use math::value_mapping::LinearInteger;
use opendrum_device::Mapping;
use crate::pattern::{Pattern, Source, StepEvent, PARTS, PATTERN_COUNT, STEPS};
use crate::sounds::{self, SOUND_COUNT, SOUND_FRAMES, SOUND_RATE};
use crate::tones::{self, Rendering, TONE_COUNT, TONE_FRAMES, TONE_RATE};
use crate::voice::{Knobs, Trigger, Voice, DEFAULTS, KNOBS};

const CHUNK: usize = 128;
const PATTERN_MAPPING: LinearInteger = LinearInteger {min: 0, max: PATTERN_COUNT as i32 - 1};
const UNIT: Mapping = Mapping::Linear(0.0, 1.0);
const BIPOLAR: Mapping = Mapping::Linear(-1.0, 1.0);
const ISOLATOR: Mapping = Mapping::Linear(-36.0, 6.0);
/// The key that plays the first part (C1), the others follow.
pub const ROOT_KEY: i32 = 36;
/// The frames of a tone rendered with each audio block.
const WORK: usize = 1024;
const SAMPLE_COUNT: usize = SOUND_COUNT + TONE_COUNT;
const MAX_VOICES: usize = 8;
/// Open and closed hat: one ends the other.
const EXCLUSIVE: [usize; 2] = [8, 9];
const MAX_DELAY_SECONDS: f32 = 0.5;
const BASS_HERTZ: f32 = 220.0;
const TREBLE_HERTZ: f32 = 3500.0;
const REVERB_SECONDS: f32 = 6.0;
const REVERB_GAIN: f32 = 5.0;
const OUTPUT_GAIN: f32 = 0.8;

/// What a parameter of the machine sets.
#[derive(Clone, Copy, PartialEq)]
enum Target {Volume, PatternIndex, Swing, Chain, Bass, Treble, Reverb, Motion}

// WASM CONTRACT: the field keys and ranges of schema.json
const PARAMS: [(u16, Mapping, Target); 8] = [
    (11, Mapping::Linear(-36.0, 6.0), Target::Volume), (12, Mapping::Index(16), Target::PatternIndex),
    (13, Mapping::Linear(-0.75, 0.75), Target::Swing), (14, Mapping::Integer(1, 16), Target::Chain),
    (15, ISOLATOR, Target::Bass), (16, ISOLATOR, Target::Treble), (17, UNIT, Target::Reverb), (18, UNIT, Target::Motion)
];

/// What a parameter of a part sets.
#[derive(Clone, Copy)]
enum PartTarget {Sample, Knob(usize), Delay, Reverse, Loop, Reverb, Mute}

const FIRST_PART: u16 = 100;
const PART_KEYS: u16 = 20;
const FILE: u16 = 0;
const KNOB_MAPPINGS: [Mapping; KNOBS] = [
    Mapping::Linear(0.0, 0.9), Mapping::Linear(0.01, 1.0), UNIT, Mapping::Linear(-24.0, 24.0), BIPOLAR, UNIT, UNIT, UNIT, BIPOLAR, UNIT, UNIT
];
const PART_PARAMS: [(u16, Mapping, PartTarget); 17] = {
    let mut params = [(1, Mapping::Index(SAMPLE_COUNT as i32 + 1), PartTarget::Sample); 17];
    let mut knob = 0;
    while knob < KNOBS {
        params[knob + 1] = (knob as u16 + 2, KNOB_MAPPINGS[knob], PartTarget::Knob(knob));
        knob += 1;
    }
    params[12] = (13, UNIT, PartTarget::Delay);
    params[13] = (14, UNIT, PartTarget::Reverse);
    params[14] = (15, UNIT, PartTarget::Loop);
    params[15] = (16, UNIT, PartTarget::Reverb);
    params[16] = (17, UNIT, PartTarget::Mute);
    params
};
const PATTERNS: u16 = 60;
const STEP_WORDS: u16 = 1;
const SKIPPED: u16 = 2;
const MOTION: u16 = 3;
const SOUND: u16 = 4;
const SOURCES: u16 = 5;
// no box fields: local values, delivered only by `override_device_field`
const LIVE_FIELD: u16 = 91;
const JUMP_FIELD: u16 = 92;

#[derive(Clone, Copy)]
struct Part {
    source: Source,
    // the sample that plays, it stays while a voice rings
    playing: usize,
    file: Option<u32>,
    knobs: Knobs,
    // the values of the current step's movements, 0 to 1
    moved: [Option<f32>; KNOBS],
    delay: f32,
    muted: bool
}

struct Bank {
    drums: [i16; SOUND_FRAMES],
    ready: [bool; SOUND_COUNT],
    tones: [[i16; TONE_FRAMES]; 2],
    complete: [bool; TONE_COUNT],
    rendering: Option<Rendering>
}

impl Bank {
    /// Makes a sound ready to play now.
    fn prepare(&mut self, sample: usize) {
        if sample > SOUND_COUNT {
            let tone = sample - 1 - SOUND_COUNT;
            if self.complete[tone] {return;}
            let rendering = self.rendering.take_if(|rendering| rendering.index() == tone);
            self.render(rendering.unwrap_or_else(|| Rendering::new(tone)), TONE_FRAMES);
        } else if sample > 0 && !self.ready[sample - 1] {
            sounds::render(sample - 1, &mut self.drums[sounds::range(sample - 1)]);
            self.ready[sample - 1] = true;
        }
    }

    /// Renders a piece of a tone the parts are going to need.
    fn work(&mut self, parts: &[Part; PARTS]) {
        let rendering = self.rendering.take().or_else(|| parts.iter()
            .filter_map(|part| part.source.sample.checked_sub(SOUND_COUNT + 1))
            .find(|tone| !self.complete[*tone]).map(Rendering::new));
        if let Some(rendering) = rendering {self.render(rendering, WORK);}
    }

    fn render(&mut self, mut rendering: Rendering, count: usize) {
        let tone = rendering.index();
        let [left, right] = &mut self.tones;
        if rendering.advance([&mut left[tones::range(tone)], &mut right[tones::range(tone)]], count) {
            self.complete[tone] = true;
        } else {
            self.rendering = Some(rendering);
        }
    }

    fn planes(&self, sample: usize) -> ([&[i16]; 2], f32) {
        if sample > SOUND_COUNT {
            let range = tones::range(sample - 1 - SOUND_COUNT);
            ([&self.tones[0][range.clone()], &self.tones[1][range]], TONE_RATE)
        } else {
            ([&self.drums[sounds::range(sample - 1)]; 2], SOUND_RATE)
        }
    }
}

struct Shelf {
    // twice per channel
    low: [[Svf; 2]; 2],
    high: [[Svf; 2]; 2],
    low_cut: SvfCoefficients,
    high_cut: SvfCoefficients,
    gains: [f32; 2]
}

pub struct State {
    voices: [Voice; PARTS],
    parts: [Part; PARTS],
    order: u32,
    pattern: Pattern,
    swing: f32,
    chain: usize,
    motion: bool,
    gain: f32,
    bass: f32,
    treble: f32,
    reverb_mix: f32,
    // the knobs being recorded follow the hand
    live: i32,
    live_part: usize,
    sample_rate: f32,
    // samples until the reverb has died away
    reverb_left: usize,
    isolator: Shelf,
    ids: [u32; PARAMS.len()],
    part_ids: [[u32; PART_PARAMS.len()]; PARTS],
    file_ids: [u32; PARTS],
    pattern_id: u32,
    steps_ids: [u32; PATTERN_COUNT],
    skipped_ids: [u32; PATTERN_COUNT],
    motion_ids: [u32; PATTERN_COUNT],
    sound_ids: [u32; PATTERN_COUNT],
    source_ids: [u32; PATTERN_COUNT],
    live_id: u32,
    jump_id: u32,
    step_broadcast: u32,
    bank: Bank,
    reverb: FreeVerb
}

impl State {
    fn knobs_of(&self, part: usize) -> Knobs {
        core::array::from_fn(|knob| {
            let Part {knobs, moved, ..} = &self.parts[part];
            if part == self.live_part && self.live >> knob & 1 == 1 {return knobs[knob];}
            moved[knob].or_else(|| self.pattern.sound_of(part, knob))
                .map_or(knobs[knob], |unit| KNOB_MAPPINGS[knob].value(ParamValue::Unit(unit)))
        })
    }

    fn start(&mut self, part: usize, velocity: f32, note: Option<u32>) {
        let source = if note.is_none() {self.pattern.source_of(part)} else {None}.unwrap_or(self.parts[part].source);
        self.bank.prepare(source.sample);
        if let Some(position) = EXCLUSIVE.iter().position(|exclusive| *exclusive == part) {self.voices[EXCLUSIVE[1 - position]].fade_out();}
        let sounding = self.voices.iter().enumerate().filter(|(index, voice)| *index != part && voice.is_playing());
        if sounding.clone().count() >= MAX_VOICES {
            if let Some(oldest) = sounding.min_by_key(|(_, voice)| voice.order()).map(|(index, _)| index) {self.voices[oldest].fade_out();}
        }
        self.parts[part].playing = source.sample;
        self.order = self.order.wrapping_add(1);
        self.voices[part].start(Trigger {
            velocity, backwards: source.backwards, looped: source.looped, delay: self.parts[part].delay * MAX_DELAY_SECONDS, order: self.order, note
        });
    }

    fn play_step(&mut self, step: StepEvent) {
        for part in 0..PARTS {
            // a movement without a hit goes on, a hit starts from the knobs
            if self.pattern.hits(step, part) || !self.motion {self.parts[part].moved = [None; KNOBS];}
        }
        let parts = &mut self.parts;
        if self.motion {self.pattern.moves(step, |part, knob, value| parts[part].moved[knob] = Some(value));}
        for part in 0..PARTS {
            if self.pattern.hits(step, part) {self.start(part, 1.0, None);}
        }
    }

    fn isolate(&mut self, left: &mut [f32], right: &mut [f32]) {
        let Shelf {low, high, low_cut, high_cut, gains} = &mut self.isolator;
        for (left, right) in left.iter_mut().zip(right.iter_mut()) {
            for (gain, target) in gains.iter_mut().zip([self.bass, self.treble]) {*gain += (target - *gain) * 0.002;}
            for (channel, value) in [left, right].into_iter().enumerate() {
                // what a steep filter leaves, and the rest of it by its gain: unchanged at 1
                let above = low[channel].iter_mut().fold(*value, |value, filter| filter.process(value, low_cut).high);
                let lifted = above + (*value - above) * gains[0];
                let below = high[channel].iter_mut().fold(lifted, |value, filter| filter.process(value, high_cut).low);
                *value = below + (lifted - below) * gains[1];
            }
        }
    }

    fn silence(&mut self) {
        self.voices = core::array::from_fn(|_| Voice::new());
        for part in self.parts.iter_mut() {part.moved = [None; KNOBS];}
        for filter in self.isolator.low.iter_mut().chain(self.isolator.high.iter_mut()).flatten() {filter.reset();}
        self.isolator.gains = [self.bass, self.treble];
        if self.reverb_left > 0 {self.reverb.clear();}
        self.reverb_left = 0;
    }
}

fn isolator_gain(decibel: f32) -> f32 {if decibel <= -35.9 {0.0} else {dsp::db_to_gain(decibel)}}

pub struct Device;

impl abi::Instrument for Device {
    type State = State;

    const GENERATES: bool = true;

    fn init(state: &mut State, sample_rate: f32) {
        state.voices = core::array::from_fn(|_| Voice::new());
        state.parts = core::array::from_fn(|part| Part {
            source: Source {sample: part + 1, backwards: false, looped: false, reverb: false}, playing: part + 1, file: None,
            knobs: DEFAULTS, moved: [None; KNOBS], delay: 0.0, muted: false
        });
        state.pattern = Pattern::new();
        state.swing = 0.0;
        state.chain = 1;
        state.motion = true;
        state.gain = 1.0;
        state.bass = 1.0;
        state.treble = 1.0;
        state.reverb_mix = 0.3;
        state.live = 0;
        state.live_part = 0;
        state.sample_rate = sample_rate;
        state.reverb_left = 0;
        state.isolator = Shelf {
            low: [[Svf::default(); 2]; 2], high: [[Svf::default(); 2]; 2], low_cut: SvfCoefficients::new(BASS_HERTZ, 0.707, sample_rate),
            high_cut: SvfCoefficients::new(TREBLE_HERTZ, 0.707, sample_rate), gains: [1.0; 2]
        };
        state.bank.rendering = None;
        state.reverb.init(sample_rate);
        state.reverb.room_size = 0.72;
        state.reverb.damp = 0.45;
        for (index, (key, _, target)) in PARAMS.iter().enumerate() {
            state.ids[index] = abi::bind_parameter(&[*key]);
            if *target == Target::PatternIndex {state.pattern_id = state.ids[index];}
        }
        for part in 0..PARTS {
            let first = FIRST_PART + part as u16 * PART_KEYS;
            state.file_ids[part] = abi::observe_sample(&[first + FILE]);
            for (index, (key, ..)) in PART_PARAMS.iter().enumerate() {state.part_ids[part][index] = abi::bind_parameter(&[first + *key]);}
        }
        for pattern in 0..PATTERN_COUNT {
            let observe = |key: u16| abi::observe_field(&[PATTERNS, pattern as u16, key]);
            state.steps_ids[pattern] = observe(STEP_WORDS);
            state.skipped_ids[pattern] = observe(SKIPPED);
            state.motion_ids[pattern] = observe(MOTION);
            state.sound_ids[pattern] = observe(SOUND);
            state.source_ids[pattern] = observe(SOURCES);
        }
        state.live_id = abi::observe_field(&[LIVE_FIELD]);
        state.jump_id = abi::observe_field(&[JUMP_FIELD]);
        state.step_broadcast = abi::bind_broadcast_int_array(&[0], 2);
    }

    fn field_changed(state: &mut State, id: u32, value: FieldValue) {
        let find = |ids: &[u32; PATTERN_COUNT]| ids.iter().position(|bound| *bound == id);
        match value {
            // the editor's live values arrive as floats
            FieldValue::Float(live) if id == state.live_id => {
                state.live = live as i32 & ((1 << KNOBS) - 1);
                state.live_part = (live as usize >> KNOBS).min(PARTS - 1);
            }
            FieldValue::Float(slot) if id == state.jump_id => state.pattern.jump((slot as usize).checked_sub(1).filter(|slot| *slot < STEPS)),
            FieldValue::Int(mask) => if let Some(index) = find(&state.skipped_ids) {state.pattern.set_skipped(index, mask);},
            FieldValue::Ints(words) => {
                if let Some(index) = find(&state.steps_ids) {state.pattern.set_steps(index, words);}
                else if let Some(index) = find(&state.sound_ids) {state.pattern.set_sound(index, words);}
                else if let Some(index) = find(&state.source_ids) {state.pattern.set_sources(index, words);}
                else if let Some(index) = find(&state.motion_ids) {
                    state.pattern.set_motion(index, words);
                    if words.iter().all(|word| *word == 0) {for part in state.parts.iter_mut() {part.moved = [None; KNOBS];}}
                }
            }
            _ => {}
        }
    }

    fn sample_changed(state: &mut State, id: u32, sample: Option<u32>) {
        if let Some(part) = state.file_ids.iter().position(|bound| *bound == id) {state.parts[part].file = sample;}
    }

    fn generate_events(state: &mut State, from: f64, to: f64, flags: BlockFlags, out: &mut [EventRecord]) -> usize {
        let pattern_id = state.pattern_id;
        // only automation selects at a step, a stored selection waits for the bar
        let select = |position: f64| abi::parameter_at(pattern_id, position)
            .filter(|value| matches!(value, ParamValue::Unit(_) | ParamValue::Modulated {..}))
            .map(|value| int_value(value, &PATTERN_MAPPING).max(0) as usize);
        let playing = state.pattern.playing();
        let count = state.pattern.generate((from, to), state.swing, state.chain, select, flags, out);
        if state.pattern.playing() != playing || state.pattern.step() < 0 {
            for part in state.parts.iter_mut() {part.moved = [None; KNOBS];}
        }
        let slot = abi::broadcast_ptr(state.step_broadcast);
        if slot != 0 {
            unsafe {
                *(slot as *mut i32) = state.pattern.step();
                *(slot as *mut i32).add(1) = state.pattern.playing() as i32;
            }
        }
        count
    }

    fn process_audio(state: &mut State, output: [&mut [f32]; 2], _block: &Block) {
        state.bank.work(&state.parts);
        let [left, right] = output;
        for (left, right) in left.chunks_mut(CHUNK).zip(right.chunks_mut(CHUNK)) {
            let frames = left.len();
            let mut send = [[0.0f32; CHUNK]; 2];
            for part in 0..PARTS {
                if !state.voices[part].is_active() {continue;}
                let knobs = state.knobs_of(part);
                let Part {playing, file, source, muted, ..} = state.parts[part];
                let wet = state.pattern.source_of(part).unwrap_or(source).reverb;
                if wet {state.reverb_left = (REVERB_SECONDS * state.sample_rate) as usize;}
                let [send_left, send_right] = &mut send;
                let target = if wet {[&mut send_left[..frames], &mut send_right[..frames]]} else {[&mut *left, &mut *right]};
                let voice = &mut state.voices[part];
                let rate = state.sample_rate;
                if playing > 0 {
                    let (planes, sound_rate) = state.bank.planes(playing);
                    voice.process(&knobs, muted, planes, sound_rate / rate, rate, target);
                } else if let Some(sample) = file.and_then(abi::resolve_sample) {
                    abi::with_planes!(sample, |first, second| voice.process(&knobs, muted, [first, second], sample.sample_rate / rate, rate, target));
                } else {
                    voice.stop();
                }
            }
            if state.reverb_left > 0 {
                state.reverb_left = state.reverb_left.saturating_sub(frames);
                state.reverb.dry_gain = 1.0 - state.reverb_mix;
                state.reverb.wet_gain = state.reverb_mix * REVERB_GAIN;
                let mut mixed = [[0.0f32; CHUNK]; 2];
                let [mixed_left, mixed_right] = &mut mixed;
                state.reverb.process(&send[0], &send[1], mixed_left, mixed_right, 0, frames);
                for index in 0..frames {
                    left[index] += mixed_left[index];
                    right[index] += mixed_right[index];
                }
            }
            state.isolate(left, right);
            for value in left.iter_mut().chain(right.iter_mut()) {*value *= state.gain * OUTPUT_GAIN;}
        }
    }

    fn handle_event(state: &mut State, event: &EventRecord) {
        match event.kind {
            EVENT_NOTE_ON => match StepEvent::unpack(event.pitch) {
                Some(step) => state.play_step(step),
                None => if let Some(part) = part_of(event.pitch) {state.start(part, event.velocity, Some(event.id));}
            },
            EVENT_NOTE_OFF => for voice in state.voices.iter_mut() {voice.release(event.id);},
            EVENT_CHOKE => state.silence(),
            _ => {}
        }
    }

    fn reset(state: &mut State) {
        state.silence();
        state.pattern.reset();
    }

    fn parameter_changed(state: &mut State, id: u32, value: ParamValue) {
        if let Some(index) = state.ids.iter().position(|bound| *bound == id) {
            let (_, mapping, target) = PARAMS[index];
            if target == Target::Motion {
                state.motion = bool_value(value);
                return;
            }
            let real = mapping.value(value);
            return match target {
                Target::Volume => state.gain = dsp::db_to_gain(real),
                Target::PatternIndex => match value {
                    ParamValue::Unit(_) | ParamValue::Modulated {..} => state.pattern.set_index(real.max(0.0) as usize),
                    _ => state.pattern.request_index(real.max(0.0) as usize)
                },
                Target::Swing => state.swing = real,
                Target::Chain => state.chain = real.max(1.0) as usize,
                Target::Bass => state.bass = isolator_gain(real),
                Target::Treble => state.treble = isolator_gain(real),
                Target::Reverb => state.reverb_mix = real,
                Target::Motion => {}
            };
        }
        let Some((part, index)) = state.part_ids.iter().enumerate()
            .find_map(|(part, ids)| ids.iter().position(|bound| *bound == id).map(|index| (part, index))) else {return;};
        let (_, mapping, target) = PART_PARAMS[index];
        let part = &mut state.parts[part];
        match target {
            PartTarget::Reverse => part.source.backwards = bool_value(value),
            PartTarget::Loop => part.source.looped = bool_value(value),
            PartTarget::Reverb => part.source.reverb = bool_value(value),
            PartTarget::Mute => part.muted = bool_value(value),
            PartTarget::Delay => part.delay = mapping.value(value),
            PartTarget::Knob(knob) => part.knobs[knob] = mapping.value(value),
            PartTarget::Sample => {
                part.source.sample = mapping.value(value).clamp(0.0, SAMPLE_COUNT as f32) as usize;
                // a tone takes longer, it is rendered between the blocks
                if part.source.sample <= SOUND_COUNT {state.bank.prepare(part.source.sample);}
            }
        }
    }
}

fn part_of(pitch: u32) -> Option<usize> {
    usize::try_from(pitch as i32 - ROOT_KEY).ok().filter(|part| *part < PARTS)
}
