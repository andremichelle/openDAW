//! The device around the bodies: parameters, notes, the hands of the editor, breath, waves and the room.

use abi::{Block, BlockFlags, EventRecord, FieldValue, ParamValue, EVENT_CHOKE, EVENT_NOTE_OFF, EVENT_NOTE_ON};
use dsp::freeverb::FreeVerb;
use opendrum_device::Mapping;
use core::f32::consts::{PI, TAU};
use crate::body::{Body, Kind, Params, Shape, CONTROL};

pub const VOICES: usize = 8;
const UNIT: Mapping = Mapping::Linear(0.0, 1.0);
const SEMITONES: Mapping = Mapping::Linear(-12.0, 12.0);
/// The keys that strike the eight, every other key makes a bowl of its own pitch sing.
const FIRST_KEY: u32 = 36;
const MELODY: usize = 8;
const BODIES: usize = VOICES + MELODY;
const REVERB_SECONDS: f32 = 8.0;
const REVERB_GAIN: f32 = 5.0;
/// Strikes on their way over the water.
const WAVES: usize = 64;

// WASM CONTRACT: the order, places and speed of KlangkreisVoices.ts, in its units and units per second
const PLACES: [(f32, f32); VOICES] = [
    (520.0, 258.0), (300.0, 160.0), (742.0, 128.0), (722.0, 374.0), (920.0, 176.0), (898.0, 356.0), (134.0, 344.0), (346.0, 394.0)
];
const WAVE_SPEED: f32 = 260.0;
/// How far a wave gets.
const WAVE_REACH: f32 = 900.0;

// WASM CONTRACT: the frequencies of KlangkreisVoices.ts
const SHAPES: [Shape; VOICES] = [
    Shape {kind: Kind::Bowl, frequency: 130.81, ring: 30.0, swell: 1.7, panning: 0.0},
    Shape {kind: Kind::Bowl, frequency: 196.0, ring: 24.0, swell: 2.1, panning: -0.35},
    Shape {kind: Kind::Bowl, frequency: 329.63, ring: 17.0, swell: 2.8, panning: 0.35},
    Shape {kind: Kind::Bowl, frequency: 392.0, ring: 15.0, swell: 3.1, panning: 0.3},
    Shape {kind: Kind::Bowl, frequency: 440.0, ring: 14.0, swell: 3.4, panning: 0.65},
    Shape {kind: Kind::Bowl, frequency: 587.33, ring: 12.0, swell: 3.8, panning: 0.6},
    Shape {kind: Kind::Gong, frequency: 65.41, ring: 20.0, swell: 1.5, panning: -0.55},
    Shape {kind: Kind::Cymbals, frequency: 2093.0, ring: 9.0, swell: 3.5, panning: -0.3}
];
/// The breaths of the eight in parts of the set time, never in step with each other.
const BREATHS: [f32; VOICES] = [1.0, 0.809, 0.618, 0.71, 0.527, 0.467, 1.272, 0.913];

/// What a parameter sets.
#[derive(Clone, Copy, PartialEq)]
enum Target {Volume, Pitch, Beating, Decay, Mallet, Reverb, Waves, Swell, Breath, BreathTime, Tune(usize), Level(usize), Sing(usize)}

const GLOBALS: usize = 10;
const PARAMS: usize = GLOBALS + VOICES * 3;

// WASM CONTRACT: the field keys and ranges of schema.json
const fn param(index: usize) -> (u16, Mapping, Target) {
    match index {
        0 => (10, Mapping::Linear(-36.0, 6.0), Target::Volume),
        1 => (13, SEMITONES, Target::Pitch),
        2 => (14, UNIT, Target::Beating),
        3 => (15, UNIT, Target::Decay),
        4 => (16, UNIT, Target::Mallet),
        5 => (17, UNIT, Target::Reverb),
        6 => (19, UNIT, Target::Waves),
        7 => (40, UNIT, Target::Swell),
        8 => (41, UNIT, Target::Breath),
        9 => (42, Mapping::Exponential(4.0, 60.0), Target::BreathTime),
        _ => {
            let voice = (index - GLOBALS) % VOICES;
            match (index - GLOBALS) / VOICES {
                0 => (20 + voice as u16, SEMITONES, Target::Tune(voice)),
                1 => (30 + voice as u16, UNIT, Target::Level(voice)),
                _ => (50 + voice as u16, UNIT, Target::Sing(voice))
            }
        }
    }
}
/// The frequency the lake is tuned around, 0 leaves the notes in equal steps.
const ROOT_FIELD: u16 = 43;
// no box fields: how fast the editor rubs each voice, and a hand on all of them, delivered only by `override_device_field`
const RUB_FIELDS: u16 = 90;
const DAMP_FIELD: u16 = 98;

#[derive(Clone, Copy)]
struct Wave {voice: usize, velocity: f32, samples: usize}

/// A note that sings as long as it is held.
#[derive(Clone, Copy)]
struct Held {id: u32, speed: f32}

/// The stick that goes on rubbing a voice by itself.
#[derive(Clone, Copy)]
struct Stick {
    strength: f32,
    // where it is in its breath, 0 is empty and PI is full
    phase: f32,
    // 1 once it breathes, it gets there slowly
    breathing: f32,
    // of the finger or the stick, on its way to it
    speed: f32,
    gain: f32
}

pub struct State {
    bodies: [Body; BODIES],
    params: Params,
    tunes: [f32; VOICES],
    levels: [f32; VOICES],
    gain: f32,
    reverb_mix: f32,
    waves: f32,
    breath: f32,
    breath_seconds: f32,
    travelling: [Option<Wave>; WAVES],
    // the finger of the editor on each
    hands: [f32; VOICES],
    sticks: [Stick; VOICES],
    held: [Option<Held>; MELODY],
    // after a transport stop the sticks lie still until something wakes them
    resting: bool,
    started: bool,
    ids: [u32; PARAMS],
    rub_ids: [u32; VOICES],
    damp_id: u32,
    root_id: u32,
    root: f32,
    limiter: Limiter,
    broadcast: u32,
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
        self.travelling = [None; WAVES];
        self.held = [None; MELODY];
        for stick in self.sticks.iter_mut() {stick.speed = 0.0;}
        if self.reverb_left > 0 {self.reverb.clear();}
        self.reverb_left = 0;
    }

    // the others answer softly when the wave gets to them, their answers make no waves
    fn strike(&mut self, voice: usize, velocity: f32) {
        self.bodies[voice].strike(velocity);
        let (x, y) = PLACES[voice];
        for (other, (other_x, other_y)) in PLACES.iter().enumerate() {
            let distance = libm::hypotf(other_x - x, other_y - y);
            let answer = velocity * self.waves * 0.5 * (1.0 - distance / WAVE_REACH);
            if other == voice || answer < 0.01 {continue;}
            let Some(free) = self.travelling.iter_mut().find(|wave| wave.is_none()) else {return;};
            *free = Some(Wave {voice: other, velocity: answer, samples: (distance / WAVE_SPEED * self.sample_rate) as usize});
        }
    }

    fn travel(&mut self, frames: usize) {
        for slot in self.travelling.iter_mut() {
            let Some(wave) = slot else {continue;};
            if wave.samples > frames {
                wave.samples -= frames;
            } else {
                self.bodies[wave.voice].strike(wave.velocity);
                *slot = None;
            }
        }
    }

    fn sing(&mut self, id: u32, pitch: f32, velocity: f32) {
        // the quietest that nobody holds
        let cost = |index: usize| self.bodies[VOICES + index].loudness() + if self.held[index].is_some() {100.0} else {0.0};
        let mut chosen = 0;
        for index in 1..MELODY {if cost(index) < cost(chosen) {chosen = index;}}
        let body = &mut self.bodies[VOICES + chosen];
        body.silence();
        body.set_frequency(tuned(pitch, self.root));
        body.strike(velocity * 0.12);
        self.held[chosen] = Some(Held {id, speed: 0.3 + velocity * 0.7});
    }

    /// Moves the stick on a voice, returns its speed and what the breath leaves of the level.
    fn rub(&mut self, voice: usize, seconds: f32) -> (f32, f32) {
        let hand = self.hands[voice];
        let stick = &mut self.sticks[voice];
        let strength = if self.resting {0.0} else {stick.strength};
        let alone = hand == 0.0 && strength > 0.0;
        // a finger that lets go leaves a full breath behind
        if hand > 0.0 {stick.phase = PI;}
        stick.phase += TAU * seconds / (self.breath_seconds * BREATHS[voice]);
        if stick.phase > TAU {stick.phase -= TAU;}
        stick.breathing += (if alone {1.0} else {0.0} - stick.breathing) * (seconds / 1.2).min(1.0);
        let full = 0.5 - 0.5 * libm::cosf(stick.phase);
        stick.gain = 1.0 - self.breath * stick.breathing * (1.0 - full);
        let target = if hand > 0.0 {hand} else {strength};
        // it gets going and stops, it does not jump
        stick.speed += (target - stick.speed) * (seconds / 0.033).min(1.0);
        if target == 0.0 {stick.speed = 0.0;}
        (stick.speed * (0.4 + 0.6 * stick.gain), stick.gain)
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
        state.params = Params {swell: swell_of(0.5), ..Params::default()};
        state.tunes = [0.0; VOICES];
        state.levels = [0.75; VOICES];
        state.gain = 1.0;
        state.reverb_mix = 0.35;
        state.waves = 0.25;
        state.breath = 0.5;
        state.breath_seconds = 16.0;
        state.travelling = [None; WAVES];
        state.hands = [0.0; VOICES];
        state.sticks = core::array::from_fn(|voice| Stick {strength: 0.0, phase: voice as f32 * 0.7, breathing: 0.0, speed: 0.0, gain: 1.0});
        state.held = [None; MELODY];
        state.resting = true;
        state.started = false;
        state.sample_rate = sample_rate;
        state.reverb_left = 0;
        state.reverb.init(sample_rate);
        state.reverb.room_size = 0.85;
        state.reverb.damp = 0.35;
        state.apply_params();
        for index in 0..PARAMS {state.ids[index] = abi::bind_parameter(&[param(index).0]);}
        for voice in 0..VOICES {state.rub_ids[voice] = abi::observe_field(&[RUB_FIELDS + voice as u16]);}
        state.damp_id = abi::observe_field(&[DAMP_FIELD]);
        state.root_id = abi::observe_field(&[ROOT_FIELD]);
        state.root = 0.0;
        state.limiter = Limiter::new(sample_rate);
        state.broadcast = abi::bind_broadcast(&[1], VOICES as u32 * 2);
    }

    fn field_changed(state: &mut State, id: u32, value: FieldValue) {
        // the editor's live values arrive as floats
        let FieldValue::Float(value) = value else {return;};
        if id == state.root_id {
            state.root = value;
        } else if id == state.damp_id {
            if value == 0.0 {return;}
            state.travelling = [None; WAVES];
            for body in state.bodies.iter_mut() {body.damp();}
        } else if let Some(voice) = state.rub_ids.iter().position(|bound| *bound == id) {
            state.hands[voice] = value.clamp(0.0, 1.0);
        }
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
            state.travel(frames);
            let mut dry = [[0.0f32; CONTROL]; 2];
            let mut sounding = false;
            for index in 0..BODIES {
                let (speed, level) = if index < VOICES {
                    let (speed, breath) = state.rub(index, frames as f32 / state.sample_rate);
                    (speed, state.levels[index] * state.levels[index] * 1.8 * breath)
                } else {
                    (state.held[index - VOICES].map_or(0.0, |held| held.speed), 1.0)
                };
                let body = &mut state.bodies[index];
                if speed == 0.0 && body.is_silent() {continue;}
                sounding = true;
                let [dry_left, dry_right] = &mut dry;
                body.process(speed, level, &mut dry_left[..frames], &mut dry_right[..frames]);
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
                let [limited_left, limited_right] = state.limiter.process(mixed_left[index], mixed_right[index]);
                left[index] += limited_left * state.gain;
                right[index] += limited_right * state.gain;
            }
        }
        let slot = abi::broadcast_ptr(state.broadcast);
        if slot != 0 {
            let slots = unsafe {core::slice::from_raw_parts_mut(slot as *mut f32, VOICES * 2)};
            for voice in 0..VOICES {
                slots[voice] = state.bodies[voice].loudness() * state.sticks[voice].gain;
                slots[VOICES + voice] = state.sticks[voice].speed;
            }
        }
    }

    fn handle_event(state: &mut State, event: &EventRecord) {
        match event.kind {
            EVENT_NOTE_ON if (FIRST_KEY..FIRST_KEY + VOICES as u32).contains(&event.pitch) =>
                state.strike((event.pitch - FIRST_KEY) as usize, event.velocity),
            EVENT_NOTE_ON => state.sing(event.id, event.pitch as f32 + event.cent / 100.0, event.velocity),
            EVENT_NOTE_OFF => for held in state.held.iter_mut() {
                if held.is_some_and(|held| held.id == event.id) {*held = None;}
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
        let (_, mapping, target) = param(index);
        let real = mapping.value(value);
        match target {
            Target::Volume => state.gain = libm::powf(10.0, real / 20.0),
            Target::Reverb => state.reverb_mix = real,
            Target::Waves => state.waves = real,
            Target::Breath => state.breath = real,
            Target::BreathTime => state.breath_seconds = real.max(1.0),
            Target::Level(voice) => state.levels[voice] = real,
            Target::Sing(voice) => {
                // a project that opens stays silent, a hand on it wakes it
                if state.started && real > 0.0 && real != state.sticks[voice].strength {state.resting = false;}
                state.sticks[voice].strength = real;
            }
            Target::Pitch => {state.params.transpose = real; state.apply_params();}
            Target::Beating => {state.params.beating = real; state.apply_params();}
            Target::Decay => {state.params.decay = real; state.apply_params();}
            Target::Mallet => {state.params.mallet = real; state.apply_params();}
            Target::Swell => {state.params.swell = swell_of(real); state.apply_params();}
            Target::Tune(voice) => {state.tunes[voice] = real; state.apply_params();}
        }
    }
}

/// From a second or two to about twenty until a voice sings.
fn swell_of(knob: f32) -> f32 {1.4 * libm::powf(20.0, -knob)}

// the notes above a root in pure intervals, the ones of KlangkreisFrequencies.ts among them
const PURE: [f32; 12] = [
    1.0, 16.0 / 15.0, 9.0 / 8.0, 6.0 / 5.0, 5.0 / 4.0, 4.0 / 3.0, 45.0 / 32.0, 3.0 / 2.0, 8.0 / 5.0, 5.0 / 3.0, 9.0 / 5.0, 15.0 / 8.0
];

/// The frequency of a note. With a root the key next to it sounds the root itself and the others are pure to it.
fn tuned(pitch: f32, root: f32) -> f32 {
    if root <= 0.0 {return 440.0 * libm::exp2f((pitch - 69.0) / 12.0);}
    let key = libm::roundf(69.0 + 12.0 * libm::log2f(root / 440.0));
    let nearest = libm::roundf(pitch);
    let steps = (nearest - key) as i32;
    root * PURE[steps.rem_euclid(12) as usize] * libm::exp2f(steps.div_euclid(12) as f32 + (pitch - nearest) / 12.0)
}

/// Turns down what gets too loud and slowly up again, so long tones stay clean.
struct Limiter {
    envelope: f32,
    attack: f32,
    release: f32
}

impl Limiter {
    const CEILING: f32 = 0.7;

    fn new(sample_rate: f32) -> Self {
        Self {envelope: 0.0, attack: 1.0 - libm::expf(-1.0 / (0.002 * sample_rate)), release: libm::expf(-1.0 / (0.6 * sample_rate))}
    }

    fn process(&mut self, left: f32, right: f32) -> [f32; 2] {
        let peak = left.abs().max(right.abs());
        self.envelope = if peak > self.envelope {self.envelope + (peak - self.envelope) * self.attack} else {self.envelope * self.release};
        let gain = Self::CEILING / self.envelope.max(Self::CEILING);
        [limit(left * gain), limit(right * gain)]
    }
}

/// Leaves quiet sound alone and bends what gets too loud, never over one.
fn limit(value: f32) -> f32 {
    const KNEE: f32 = 0.8;
    let size = value.abs();
    if size <= KNEE {return value;}
    let over = (size - KNEE) / (1.0 - KNEE);
    libm::copysignf(KNEE + (1.0 - KNEE) * over / (1.0 + over), value)
}

#[cfg(test)]
mod tests {
    use abi::Instrument;
    use super::*;

    const RATE: f32 = 48_000.0;

    fn device() -> Box<State> {
        // SAFETY: the engine hands out a zeroed state as well, `init` fills it. It is too large for the stack.
        let mut state = unsafe {Box::from_raw(std::alloc::alloc_zeroed(std::alloc::Layout::new::<State>()) as *mut State)};
        Device::init(&mut state, RATE);
        state.reverb_mix = 0.0;
        state
    }

    fn event(kind: u32, id: u32, pitch: u32, velocity: f32) -> EventRecord {
        EventRecord {position: 0.0, offset: 0, kind, id, pitch, velocity, cent: 0.0, duration: 0.0}
    }

    // the peak of each second
    fn play(state: &mut State, seconds: usize) -> Vec<f32> {
        // SAFETY: a block is plain numbers
        let block: Block = unsafe {core::mem::zeroed()};
        (0..seconds).map(|_| {
            let (mut left, mut right) = (vec![0.0; RATE as usize], vec![0.0; RATE as usize]);
            for (left, right) in left.chunks_mut(128).zip(right.chunks_mut(128)) {Device::process_audio(state, [left, right], &block);}
            left.iter().fold(0.0f32, |peak, value| peak.max(value.abs()))
        }).collect()
    }

    #[test]
    fn a_held_note_swells_and_fades_after_it() {
        let mut state = device();
        Device::handle_event(&mut state, &event(EVENT_NOTE_ON, 7, 60, 0.8));
        let grown = play(&mut state, 6);
        assert!(grown[5] > grown[0] * 2.0 && grown[5] > 0.1, "{grown:?}");
        state.params.decay = 0.0;
        state.apply_params();
        Device::handle_event(&mut state, &event(EVENT_NOTE_OFF, 7, 60, 0.0));
        let faded = play(&mut state, 5);
        assert!(faded[4] < grown[5] * 0.1, "{faded:?}");
    }

    #[test]
    fn notes_follow_the_root() {
        assert!((tuned(69.0, 0.0) - 440.0).abs() < 0.01);
        assert!((tuned(72.0, 528.0) - 528.0).abs() < 0.01);
        assert!((tuned(79.0, 528.0) - 792.0).abs() < 0.01);
        assert!((tuned(64.0, 528.0) - 330.0).abs() < 0.01);
        assert!((tuned(48.0, 528.0) - 132.0).abs() < 0.01);
        for pitch in 24..100 {
            let cents = 1200.0 * libm::log2f(tuned(pitch as f32, 528.0) / tuned(pitch as f32, 0.0));
            assert!(cents.abs() < 50.0, "{pitch} {cents}");
        }
    }

    #[test]
    fn a_stick_breathes_by_itself() {
        let mut state = device();
        state.params.beating = 0.0;
        state.apply_params();
        state.resting = false;
        state.breath = 1.0;
        state.breath_seconds = 8.0;
        state.sticks[0].strength = 0.7;
        play(&mut state, 8);
        let levels = play(&mut state, 8);
        let (low, high) = levels.iter().fold((f32::MAX, 0.0f32), |(low, high), level| (low.min(*level), high.max(*level)));
        assert!(high > 0.15 && low < high * 0.35, "{levels:?}");
    }

    #[test]
    fn a_stop_lays_the_sticks_down() {
        let mut state = device();
        state.resting = false;
        state.sticks[1].strength = 0.7;
        assert!(play(&mut state, 10)[9] > 0.05);
        Device::reset(&mut state);
        assert_eq!(play(&mut state, 2), vec![0.0, 0.0]);
        Device::generate_events(&mut state, 0.0, 1.0, BlockFlags::create(true, false, true, false), &mut []);
        assert!(play(&mut state, 10)[9] > 0.05);
    }

    #[test]
    fn everything_at_once_stays_below_one() {
        let mut state = device();
        state.resting = false;
        for stick in state.sticks.iter_mut() {stick.strength = 1.0;}
        for pitch in 36..56 {Device::handle_event(&mut state, &event(EVENT_NOTE_ON, pitch, pitch, 1.0));}
        assert!(play(&mut state, 5).iter().all(|peak| *peak < 1.0));
    }
}
