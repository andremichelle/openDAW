//! The device around the mouth: parameters, notes, the finger of the editor, rhythm, breath and the room.

use abi::{Block, BlockFlags, EventRecord, FieldValue, ParamValue, EVENT_CHOKE, EVENT_NOTE_OFF, EVENT_NOTE_ON};
use dsp::drone_room::DroneRoom;
use dsp::held_notes::HeldNotes;
use opendrum_device::Mapping;
use crate::mouth::{Blow, Call, Mouth, CONTROL};
use crate::pulse::{push_at, Push, BEATS, PATTERNS};

/// A low D. WASM CONTRACT: the hertz of DidgeridooPage.ts
pub const BASE: f32 = 73.42;
const PULSES_PER_BEAT: f64 = 960.0;
const UNIT: Mapping = Mapping::Linear(0.0, 1.0);
/// How long a breath through the nose takes while the cheeks go on blowing.
const SNIFF_SECONDS: f32 = 0.22;

#[derive(Clone, Copy, PartialEq)]
enum Target {Volume, Pitch, Tongue, Open, Voice, Air, Pattern, Speed, Depth, Swell, Decay, Breath, BreathTime, Reverb, Drone}

// WASM CONTRACT: the field keys and ranges of schema.json
const PARAMS: [(u16, Mapping, Target); 15] = [
    (10, Mapping::Linear(-36.0, 6.0), Target::Volume),
    (11, Mapping::Linear(-12.0, 12.0), Target::Pitch),
    (12, UNIT, Target::Drone),
    (20, UNIT, Target::Tongue),
    (21, UNIT, Target::Open),
    (22, UNIT, Target::Voice),
    (23, UNIT, Target::Air),
    (30, Mapping::Index(PATTERNS as i32), Target::Pattern),
    (31, Mapping::Index(BEATS.len() as i32), Target::Speed),
    (32, UNIT, Target::Depth),
    (40, UNIT, Target::Swell),
    (41, UNIT, Target::Decay),
    (42, UNIT, Target::Breath),
    (43, Mapping::Exponential(3.0, 40.0), Target::BreathTime),
    (50, UNIT, Target::Reverb)
];
// no box fields: a finger on the mouth and a call, delivered only by `override_device_field`
const HAND_FIELD: u16 = 90;
const CALL_FIELD: u16 = 91;
/// Level, playing, tongue, open, push and call for the editor.
const SHOWN: usize = 6;

#[derive(Clone, Copy)]
struct Note {pitch: f32, velocity: f32}

pub struct State {
    mouth: Mouth,
    held: HeldNotes<Note>,
    gain: f32,
    pitch: f32,
    tongue: f32,
    open: f32,
    voice: f32,
    air: f32,
    pattern: usize,
    beats: f32,
    depth: f32,
    swell: f32,
    decay: f32,
    breath: f32,
    breath_seconds: f32,
    reverb_mix: f32,
    drone: bool,
    hand: bool,
    call: Call,
    // after a transport stop the drone waits until something wakes it
    resting: bool,
    started: bool,
    // on their way to what is set
    frequency: f32,
    blowing: f32,
    strength: f32,
    shown_tongue: f32,
    shown_open: f32,
    push: Push,
    // where the rhythm and the breath are, from 0 to 1
    cycle: f32,
    lungs: f32,
    sniff: f32,
    block: u32,
    ids: [u32; PARAMS.len()],
    hand_id: u32,
    call_id: u32,
    broadcast: u32,
    sample_rate: f32,
    room: DroneRoom
}

impl State {
    fn wants_sound(&self) -> bool {self.hand || self.call != Call::None || !self.held.is_empty() || (self.drone && !self.resting)}

    fn target_frequency(&self) -> f32 {
        let tuned = BASE * libm::exp2f(self.pitch / 12.0);
        match self.held.last() {
            // the notes are as far from equal steps as the chosen frequency is
            Some(Note {pitch, ..}) => {
                let key = 69.0 + 12.0 * libm::log2f(tuned / 440.0);
                440.0 * libm::exp2f((pitch + key - libm::roundf(key) - 69.0) / 12.0)
            }
            None => tuned
        }
    }

    fn silence(&mut self) {
        self.mouth.silence();
        self.held.clear();
        self.blowing = 0.0;
        self.sniff = 0.0;
        self.room.clear();
    }

    fn advance(&mut self, seconds: f32, bpm: f32) -> Blow {
        let follow = |time: f32| 1.0 - libm::expf(-seconds / time);
        let wanted = self.wants_sound();
        if wanted && self.mouth.is_silent() {
            self.frequency = self.target_frequency();
            self.lungs = 0.5;
        }
        // what fades keeps its pitch
        if wanted {self.frequency += (self.target_frequency() - self.frequency) * follow(0.05);}
        self.strength += (self.held.last().map_or(1.0, |note| 0.35 + 0.65 * note.velocity) - self.strength) * follow(0.08);
        // a call starts at once, everything else swells
        let time = if !wanted {self.decay} else if self.call != Call::None {self.swell.min(0.08)} else {self.swell};
        self.blowing += (if wanted {1.0} else {0.0} - self.blowing) * follow(time);
        if !wanted && self.blowing < 2.0e-4 {self.blowing = 0.0;}
        let length = self.beats * 60.0 / bpm.max(20.0);
        self.cycle += seconds / length;
        self.cycle -= libm::floorf(self.cycle);
        let push = push_at(self.pattern, self.cycle, length);
        let ease = follow(0.012);
        self.push.level += (push.level - self.push.level) * ease;
        self.push.bright += (push.bright - self.push.bright) * ease;
        self.lungs += seconds / self.breath_seconds;
        if self.lungs >= 1.0 {
            self.lungs -= 1.0;
            if self.breath > 0.0 {self.sniff = 1.0;}
        }
        self.sniff = (self.sniff - seconds / SNIFF_SECONDS).max(0.0);
        let sniffing = libm::sinf(core::f32::consts::PI * self.sniff) * self.breath;
        let full = 0.5 - 0.5 * libm::cosf(core::f32::consts::TAU * self.lungs);
        let depth = if self.pattern == 0 {0.0} else {self.depth};
        let rhythm = 1.0 - depth * 0.75 * (1.0 - self.push.level);
        let ease = follow(0.04);
        self.shown_tongue += (self.tongue - self.shown_tongue) * ease;
        self.shown_open += (self.open - self.shown_open) * ease;
        Blow {
            frequency: self.frequency,
            level: self.blowing * self.strength * rhythm * (1.0 - self.breath * 0.7 * (1.0 - full)),
            tongue: (self.shown_tongue + depth * 0.55 * self.push.bright + 0.3 * sniffing).min(1.0),
            open: (self.shown_open * (1.0 - depth * 0.45 * (1.0 - self.push.bright)) + 0.12 * depth * self.push.bright).min(1.0),
            voice: self.voice,
            air: (self.air + 0.8 * sniffing).min(1.0),
            call: self.call
        }
    }
}

pub struct Device;

impl abi::Instrument for Device {
    type State = State;

    const GENERATES: bool = true;

    fn init(state: &mut State, sample_rate: f32) {
        state.mouth.init(sample_rate);
        state.gain = 1.0;
        state.tongue = 0.35;
        state.open = 0.55;
        state.air = 0.25;
        state.pattern = 1;
        state.beats = BEATS[1];
        state.depth = 0.5;
        state.swell = swell_of(0.4);
        state.decay = decay_of(0.4);
        state.breath = 0.35;
        state.breath_seconds = 12.0;
        state.reverb_mix = 0.3;
        state.call = Call::None;
        state.resting = true;
        state.frequency = BASE;
        state.strength = 1.0;
        state.shown_tongue = state.tongue;
        state.shown_open = state.open;
        state.block = u32::MAX;
        state.sample_rate = sample_rate;
        state.room.init(sample_rate);
        for (id, (key, ..)) in state.ids.iter_mut().zip(PARAMS) {*id = abi::bind_parameter(&[key]);}
        state.hand_id = abi::observe_field(&[HAND_FIELD]);
        state.call_id = abi::observe_field(&[CALL_FIELD]);
        state.broadcast = abi::bind_broadcast(&[1], SHOWN as u32);
    }

    fn field_changed(state: &mut State, id: u32, value: FieldValue) {
        // the editor's live values arrive as floats
        let FieldValue::Float(value) = value else {return;};
        if id == state.hand_id {
            state.hand = value > 0.0;
        } else if id == state.call_id {
            state.call = Call::of(value as usize);
        }
        if value > 0.0 {state.resting = false;}
    }

    // no events, only the start of the transport matters
    fn generate_events(state: &mut State, _from: f64, _to: f64, flags: BlockFlags, _out: &mut [EventRecord]) -> usize {
        if flags.has(BlockFlags::TRANSPORTING | BlockFlags::PLAYING) {state.resting = false;}
        0
    }

    fn process_audio(state: &mut State, output: [&mut [f32]; 2], block: &Block) {
        state.started = true;
        // the rhythm sits on the bars of the song, without it on its own time
        if block.flags.has(BlockFlags::TRANSPORTING | BlockFlags::PLAYING) && block.index != state.block {
            let cycles = block.p0 / (state.beats as f64 * PULSES_PER_BEAT);
            state.cycle = (cycles - libm::floor(cycles)) as f32;
        }
        state.block = block.index;
        let [left, right] = output;
        for (left, right) in left.chunks_mut(CONTROL).zip(right.chunks_mut(CONTROL)) {
            let frames = left.len();
            let mut dry = [0.0f32; CONTROL];
            let dry = &mut dry[..frames];
            let blow = state.advance(frames as f32 / state.sample_rate, block.bpm);
            let sounding = blow.level > 0.0 || !state.mouth.is_silent();
            if sounding {state.mouth.process(blow, dry);}
            state.room.process([&*dry, &*dry], sounding, state.reverb_mix, state.gain, [left, right]);
        }
        let slot = abi::broadcast_ptr(state.broadcast);
        if slot != 0 {
            let slots = unsafe {core::slice::from_raw_parts_mut(slot as *mut f32, SHOWN)};
            let depth = if state.pattern == 0 {0.0} else {state.depth};
            slots.copy_from_slice(&[
                state.mouth.loudness(), if state.wants_sound() {1.0} else {0.0}, (state.shown_tongue + depth * 0.55 * state.push.bright).min(1.0),
                state.shown_open, depth * state.push.level, if state.call == Call::None {0.0} else {1.0}
            ]);
        }
    }

    fn handle_event(state: &mut State, event: &EventRecord) {
        match event.kind {
            EVENT_NOTE_ON => state.held.push(event.id, Note {pitch: event.pitch as f32 + event.cent / 100.0, velocity: event.velocity}),
            EVENT_NOTE_OFF => {state.held.release(event.id);}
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
            Target::Tongue => state.tongue = real,
            Target::Open => state.open = real,
            Target::Voice => state.voice = real,
            Target::Air => state.air = real,
            Target::Pattern => state.pattern = real as usize,
            Target::Speed => state.beats = BEATS[(real as usize).min(BEATS.len() - 1)],
            Target::Depth => state.depth = real,
            Target::Swell => state.swell = swell_of(real),
            Target::Decay => state.decay = decay_of(real),
            Target::Breath => state.breath = real,
            Target::BreathTime => state.breath_seconds = real.max(1.0),
            Target::Reverb => state.reverb_mix = real,
            Target::Drone => {}
        }
    }
}

/// From a quick start to about ten seconds until the drone is there.
fn swell_of(knob: f32) -> f32 {0.03 * libm::powf(100.0, knob)}

fn decay_of(knob: f32) -> f32 {0.04 * libm::powf(60.0, knob)}
