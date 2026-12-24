//! The device around the notes: parameters, the wobble, the game, the effect and what the editor shows.

use abi::{bool_value, Block, EventRecord, ParamValue, EVENT_CHOKE, EVENT_NOTE_OFF, EVENT_NOTE_ON};
use dsp::slow_limiter::SlowLimiter;
use dsp::{midi_to_hz_base, ppqn};
use math::random::Mulberry32;
use opendrum_device::Mapping;
use voicing::arpeggio::Tick;
use voicing::{Voicing, VoicingMode};
use crate::effect::{self, Effect};
use dsp::toy_tones::{Machine, KNOBS};
use crate::game::{self, Game, PIECES};
use crate::voice::{Params, ToyVoice};

const VOICES: usize = 12;
const HELD: usize = 16;
/// Samples between two updates of the wobble, the game and the effect.
const STEP: usize = 32;
/// The effects have died away after this long without sound.
const TAIL_SECONDS: f32 = 4.0;
const QUIET: f32 = 1.0e-5;
/// Leaves room for chords.
const GAIN: f32 = 0.42;
/// Level, envelope, wobble, angle of the drum, count of pieces, steps, last pitch, place in the bar, then x, y, flash and pitch of each piece.
const HEAD: usize = 8;
const SHOWN: usize = HEAD + PIECES * 4;
const WAVE: usize = 256;
const WAVE_STEP: usize = 4;

const UNIT: Mapping = Mapping::Linear(0.0, 1.0);
const TIME: Mapping = Mapping::Exponential(0.001, 10.0);

// WASM CONTRACT: the field keys and ranges of schema.json
const PARAMS: [(u16, Mapping); 26] = [
    (10, Mapping::Linear(-36.0, 6.0)), (11, Mapping::Index(6)), (12, UNIT), (13, UNIT), (14, UNIT), (15, UNIT),
    (20, TIME), (21, TIME), (22, UNIT), (23, TIME),
    (30, Mapping::Exponential(0.05, 20.0)), (31, UNIT), (32, Mapping::Index(5)), (33, Mapping::Linear(0.0, 5.0)), (34, Mapping::Index(6)),
    (40, Mapping::Index(6)), (41, UNIT), (42, UNIT), (43, UNIT), (44, UNIT),
    (50, Mapping::Index(5)), (51, UNIT), (52, UNIT), (53, UNIT), (54, UNIT), (55, UNIT)
];

struct Wobble {
    rate: f32,
    amount: f32,
    shape: i32,
    delay: f32,
    target: usize,
    phase: f32,
    turns: u32,
    age: f32
}

impl Wobble {
    // -1 to 1
    fn value(&self) -> f32 {
        let fade = if self.delay <= 0.0 {1.0} else {(self.age / self.delay).min(1.0)};
        fade * match self.shape {
            0 => libm::sinf(self.phase * core::f32::consts::TAU),
            1 => 1.0 - 4.0 * ((self.phase + 0.25) % 1.0 - 0.5).abs(),
            2 => 1.0 - 2.0 * self.phase,
            3 => if self.phase < 0.5 {1.0} else {-1.0},
            _ => Mulberry32::new(self.turns.wrapping_mul(2_654_435_769)).uniform() * 2.0 - 1.0
        }
    }

    fn advance(&mut self, seconds: f32) {
        self.age += seconds;
        self.phase += self.rate * seconds;
        if self.phase >= 1.0 {
            self.phase -= 1.0;
            self.turns = self.turns.wrapping_add(1);
        }
    }
}

pub struct State {
    voicing: Voicing<ToyVoice, VOICES, HELD>,
    params: Params,
    knobs: [f32; KNOBS],
    wobble: Wobble,
    game: Game,
    effect: Effect,
    limiter: SlowLimiter,
    // the own clock in quarters, for when the song stands
    clock: f64,
    gain: f32,
    // follows the wobble when it moves the level
    loud: f32,
    level: f32,
    tail: usize,
    wave: [f32; WAVE],
    wave_at: usize,
    wave_wait: usize,
    wave_last: f32,
    ids: [u32; PARAMS.len()],
    broadcasts: [u32; 2]
}

impl State {
    fn set(&mut self, key: u16, value: f32) {
        match key {
            10 => self.gain = GAIN * libm::powf(10.0, value / 20.0),
            11 => self.params.machine = Machine::from_index(value as i32),
            12..=15 => self.knobs[key as usize - 12] = value,
            20 => self.params.times.attack = value,
            21 => self.params.times.decay = value,
            22 => self.params.times.sustain = value,
            23 => self.params.times.release = value,
            30 => self.wobble.rate = value,
            31 => self.wobble.amount = value,
            32 => self.wobble.shape = value as i32,
            33 => self.wobble.delay = value,
            34 => self.wobble.target = value as usize,
            40 => {
                let kind = effect::Kind::from_index(value as i32);
                if kind != self.effect.kind {self.effect.clear();}
                self.effect.kind = kind;
            }
            41..=44 => self.effect.knobs[key as usize - 41] = value,
            50 => {
                let kind = game::Kind::from_index(value as i32);
                if kind == self.game.kind {return;}
                // what a hand holds would sound twice
                self.voicing.force_stop();
                self.game.clear();
                self.game.kind = kind;
            }
            51..=54 => self.game.knobs[key as usize - 51] = value,
            55 => {
                let hold = value > 0.5;
                if self.game.hold && !hold {self.game.clear();}
                self.game.hold = hold;
            }
            _ => {}
        }
    }

    fn start(voicing: &mut Voicing<ToyVoice, VOICES, HELD>, wobble: &mut Wobble, params: &Params, event: &EventRecord) {
        let mut silent = true;
        voicing.for_each_active(&mut |_| silent = false);
        // it fades in again after a rest
        if silent {wobble.age = 0.0;}
        let frequency = midi_to_hz_base(event.pitch as f32 + event.cent / 100.0, abi::base_frequency());
        voicing.start(event, frequency, 1.0, 0.0, 1, params);
    }

    fn step(&mut self, samples: usize, quarter: f64, bpm: f32) {
        let Self {voicing, params, wobble, game, ..} = self;
        game.advance(samples, params.sample_rate, bpm, quarter, &mut |tick| match tick {
            Tick::Start {id, pitch, velocity, cent} =>
                Self::start(voicing, wobble, params, &EventRecord {position: 0.0, offset: 0, kind: EVENT_NOTE_ON, id, pitch, velocity, cent, duration: 0.0}),
            Tick::Stop {id} => voicing.stop(id as i32, 0.0)
        });
        let moved = wobble.value() * wobble.amount;
        params.knobs = self.knobs;
        if let Some(knob) = params.knobs.get_mut(wobble.target) {*knob = (*knob + moved * 0.5).clamp(0.0, 1.0);}
        // small bends are fine, the last of the way is an octave
        params.bend = if wobble.target == 4 {moved * wobble.amount} else {0.0};
        let loud = if wobble.target == 5 {1.0 - wobble.amount * 0.5 + moved * 0.5} else {1.0};
        self.loud += (loud - self.loud) * 0.3;
        wobble.advance(samples as f32 / params.sample_rate);
    }

    // a part of the wave from where it rises
    fn watch(&mut self, left: &[f32], right: &[f32]) {
        for (left, right) in left.iter().zip(right).step_by(WAVE_STEP) {
            let value = (left + right) * 0.5;
            let rises = self.wave_last < 0.0 && value >= 0.0;
            self.wave_last = value;
            if self.wave_at == WAVE {
                self.wave_wait += 1;
                if rises || self.wave_wait > WAVE {
                    self.wave_at = 0;
                    self.wave_wait = 0;
                }
            }
            if self.wave_at == WAVE {continue;}
            self.wave[self.wave_at] = value;
            self.wave_at += 1;
            if self.wave_at == WAVE {show(self.broadcasts[1], &self.wave);}
        }
    }

    fn silence(&mut self) {
        self.voicing.reset();
        self.game.clear();
        self.effect.clear();
        self.tail = 0;
        self.level = 0.0;
    }

    // up to `STEP` samples
    fn render(&mut self, output: [&mut [f32]; 2], block: &Block, quarter: f64) {
        let frames = output[0].len();
        let (mut left, mut right) = ([0.0f32; STEP], [0.0f32; STEP]);
        let (left, right) = (&mut left[..frames], &mut right[..frames]);
        self.voicing.process([&mut *left, &mut *right], block, &self.params);
        self.watch(left, right);
        let peak = left.iter().chain(right.iter()).fold(0.0f32, |peak, value| peak.max(value.abs()));
        let rest = (TAIL_SECONDS * self.params.sample_rate) as usize;
        if peak > QUIET {self.tail = rest;}
        if self.tail == 0 {return;}
        self.tail = self.tail.saturating_sub(frames);
        self.effect.process(left, right, quarter, block.bpm, self.params.sample_rate);
        let gain = self.gain * self.loud;
        let [out_left, out_right] = output;
        for (index, (out_left, out_right)) in out_left.iter_mut().zip(out_right.iter_mut()).enumerate() {
            let [left, right] = self.limiter.process(left[index] * gain, right[index] * gain);
            self.level = self.level.max(left.abs()).max(right.abs());
            *out_left += left;
            *out_right += right;
        }
        // a long echo is not cut
        if self.level > QUIET * 10.0 {self.tail = self.tail.max(rest / 2);}
    }

    fn broadcast(&self, quarter: f64) {
        let Game {pieces, count, angle, steps, last_pitch, ..} = &self.game;
        let mut envelope = 0.0f32;
        self.voicing.for_each_active(&mut |voice| envelope = envelope.max(voice.level()));
        let mut shown = [0.0; SHOWN];
        shown[..HEAD].copy_from_slice(&[
            self.level, envelope, self.wobble.value(), *angle, *count as f32, (*steps % 4096) as f32, *last_pitch as f32, (quarter % 4.0) as f32
        ]);
        for (slots, piece) in shown[HEAD..].chunks_mut(4).zip(&pieces[..*count]) {
            slots.copy_from_slice(&[piece.marble.x, piece.marble.y, piece.flash, piece.pitch as f32]);
        }
        show(self.broadcasts[0], &shown);
    }
}

fn show(broadcast: u32, values: &[f32]) {
    let slot = abi::broadcast_ptr(broadcast);
    // SAFETY: the host keeps as many floats there as were bound, while it is not null
    if slot != 0 {unsafe {core::slice::from_raw_parts_mut(slot as *mut f32, values.len())}.copy_from_slice(values);}
}

pub struct Device;

impl abi::Instrument for Device {
    type State = State;

    fn init(state: &mut State, sample_rate: f32) {
        state.params.sample_rate = sample_rate;
        state.voicing.set_mode(VoicingMode::Polyphonic);
        state.effect.init(sample_rate);
        state.limiter = SlowLimiter::new(sample_rate);
        state.loud = 1.0;
        for (key, value) in crate::defaults::ALL {state.set(key, value);}
        state.params.knobs = state.knobs;
        for (index, (key, _)) in PARAMS.iter().enumerate() {state.ids[index] = abi::bind_parameter(&[*key]);}
        state.broadcasts = [abi::bind_broadcast(&[0], SHOWN as u32), abi::bind_broadcast(&[1], WAVE as u32)];
        state.wave_at = WAVE;
    }

    fn process_audio(state: &mut State, output: [&mut [f32]; 2], block: &Block) {
        let [left, right] = output;
        let sample_rate = state.params.sample_rate;
        state.level = 0.0;
        for (index, (left, right)) in left.chunks_mut(STEP).zip(right.chunks_mut(STEP)).enumerate() {
            let samples = left.len();
            if block.flags.transporting() {state.clock = (block.p0 + ppqn::samples_to_pulses((index * STEP) as f64, block.bpm, sample_rate)) / ppqn::QUARTER;}
            let quarter = state.clock;
            state.step(samples, quarter, block.bpm);
            state.render([left, right], block, quarter);
            state.clock += ppqn::samples_to_pulses(samples as f64, block.bpm, sample_rate) / ppqn::QUARTER;
        }
        state.broadcast(state.clock);
    }

    fn handle_event(state: &mut State, event: &EventRecord) {
        match event.kind {
            EVENT_NOTE_ON if state.game.is_on() => state.game.press(event),
            EVENT_NOTE_ON => State::start(&mut state.voicing, &mut state.wobble, &state.params, event),
            EVENT_NOTE_OFF => {
                state.game.release(event.id);
                state.voicing.stop(event.id as i32, 0.0);
            }
            EVENT_CHOKE => state.silence(),
            _ => {}
        }
    }

    fn reset(state: &mut State) {state.silence();}

    fn parameter_changed(state: &mut State, id: u32, value: ParamValue) {
        let Some(index) = state.ids.iter().position(|bound| *bound == id) else {return;};
        let (key, mapping) = PARAMS[index];
        let real = if key == 55 {if bool_value(value) {1.0} else {0.0}} else {mapping.value(value)};
        state.set(key, real);
    }
}

#[cfg(test)]
mod tests {
    use abi::Instrument;
    use super::*;

    const RATE: f32 = 48_000.0;

    fn device(settings: &[(u16, f32)]) -> Box<State> {
        // SAFETY: the engine hands out a zeroed state as well, `init` fills it. It is too large for the stack.
        let mut state = unsafe {Box::from_raw(std::alloc::alloc_zeroed(std::alloc::Layout::new::<State>()) as *mut State)};
        Device::init(&mut state, RATE);
        for (key, value) in settings {state.set(*key, *value);}
        state
    }

    fn event(kind: u32, pitch: u32) -> EventRecord {
        EventRecord {position: 0.0, offset: 0, kind, id: pitch, pitch, velocity: 0.8, cent: 0.0, duration: 0.0}
    }

    fn play(state: &mut State, seconds: f32) -> Vec<f32> {
        // SAFETY: a block is plain numbers
        let mut block: Block = unsafe {core::mem::zeroed()};
        block.bpm = 120.0;
        let frames = (seconds * RATE) as usize;
        let (mut left, mut right) = (vec![0.0; frames], vec![0.0; frames]);
        for (left, right) in left.chunks_mut(128).zip(right.chunks_mut(128)) {Device::process_audio(state, [left, right], &block);}
        left
    }

    fn peak(samples: &[f32]) -> f32 {samples.iter().fold(0.0, |peak, value| peak.max(value.abs()))}

    // how strong a frequency is
    fn at(samples: &[f32], frequency: f32) -> f64 {
        let (sine, cosine) = samples.iter().enumerate().fold((0.0f64, 0.0f64), |(sine, cosine), (index, value)| {
            let window = 0.5 - 0.5 * (std::f64::consts::TAU * index as f64 / samples.len() as f64).cos();
            let (one, other) = (std::f64::consts::TAU * frequency as f64 * index as f64 / RATE as f64).sin_cos();
            (sine + *value as f64 * window * one, cosine + *value as f64 * window * other)
        });
        sine.hypot(cosine)
    }

    // clear settings of the machines, where the key is what is heard
    const CLEAR: [[f32; 4]; 6] = [[0.4, 0.3, 0.0, 0.9], [0.15, 0.3, 0.5, 0.0], [0.4, 0.0, 0.0, 0.0], [0.0, 0.5, 0.0, 0.0], [0.0, 0.0, 0.0, 0.0], [0.1, 0.0, 0.0, 0.2]];

    #[test]
    fn every_machine_plays_in_tune_and_ends() {
        for (machine, knobs) in CLEAR.iter().enumerate() {
            let mut state = device(&[(11, machine as f32), (12, knobs[0]), (13, knobs[1]), (14, knobs[2]), (15, knobs[3]), (40, 0.0), (23, 0.05)]);
            Device::handle_event(&mut state, &event(EVENT_NOTE_ON, 57));
            play(&mut state, 0.2);
            let samples = play(&mut state, 1.0);
            // its own frequency beats the notes beside it
            for other in [207.65, 233.08] {assert!(at(&samples, 220.0) > at(&samples, other) * 8.0, "{machine} {other}");}
            Device::handle_event(&mut state, &event(EVENT_NOTE_OFF, 57));
            play(&mut state, 1.0);
            assert!(peak(&play(&mut state, 0.5)) < 1.0e-4, "{machine}");
        }
    }

    #[test]
    fn everything_stays_bounded() {
        std::thread::scope(|scope| for machine in 0..6 {
            scope.spawn(move || for effect in 0..6 {
                for value in [0.0, 1.0] {
                    let mut settings = vec![(11, machine as f32), (40, effect as f32), (50, (machine % 5) as f32), (30, 9.0), (31, value), (34, effect as f32)];
                    settings.extend([12, 13, 14, 15, 41, 42, 43, 44, 51, 52, 53, 54].map(|key| (key, value)));
                    let mut state = device(&settings);
                    for pitch in [24, 48, 67, 100, 119] {Device::handle_event(&mut state, &event(EVENT_NOTE_ON, pitch));}
                    let samples = play(&mut state, 1.5);
                    assert!(samples.iter().all(|value| value.is_finite() && value.abs() < 1.0), "{machine} {effect} {value}");
                }
            });
        });
    }

    #[test]
    fn notes_begin_and_are_cut_without_clicks() {
        for machine in [1, 2, 5] {
            let mut state = device(&[(11, machine as f32), (12, 0.1), (13, 0.1), (14, 0.0), (15, 0.0), (20, 0.02), (40, 0.0)]);
            for pitch in 40..64 {
                Device::handle_event(&mut state, &event(EVENT_NOTE_ON, pitch));
                let samples = play(&mut state, 0.05);
                assert!(samples.windows(2).all(|pair| (pair[1] - pair[0]).abs() < 0.12), "{machine} {pitch}");
            }
        }
    }

    #[test]
    fn a_game_plays_what_is_held_and_ends() {
        for game in 1..5 {
            let mut state = device(&[(50, game as f32), (40, 0.0), (23, 0.05), (52, 0.6)]);
            Device::handle_event(&mut state, &event(EVENT_NOTE_ON, 60));
            assert!(peak(&play(&mut state, 3.0)) > 0.02, "{game}");
            Device::handle_event(&mut state, &event(EVENT_NOTE_OFF, 60));
            play(&mut state, 9.0);
            assert!(peak(&play(&mut state, 1.0)) < 1.0e-4, "{game}");
        }
    }

    #[test]
    fn the_stutter_repeats_the_beginning_of_a_beat() {
        let mut state = device(&[(11, 1.0), (13, 0.0), (22, 1.0), (40, 5.0), (41, 0.5), (42, 1.0), (43, 0.0), (44, 0.0)]);
        play(&mut state, 1.0);
        Device::handle_event(&mut state, &event(EVENT_NOTE_ON, 60));
        let samples = play(&mut state, 0.5);
        for index in 7000..11_000 {assert!((samples[index] - samples[index + 6000]).abs() < 0.02, "{index}");}
    }
}
