//! The device around the tracks: parameters, steps, played notes, the mix with its reverb and echo, and the tricks.

use abi::{bool_value, int_value, Block, BlockFlags, EventRecord, FieldValue, ParamValue, EVENT_CHOKE, EVENT_NOTE_OFF, EVENT_NOTE_ON};
use dsp::dattorro::DattorroReverbDsp;
use dsp::slow_limiter::SlowLimiter;
use dsp::tape_effects::Echo;
use dsp::{midi_to_hz_base, ppqn};
use math::value_mapping::LinearInteger;
use opendrum_device::Mapping;
use crate::drum::{Drums, CHUNK, DRUMS, SOUNDS};
use crate::melody::Note;
use crate::pattern::{magic, Pattern, Rhythm, Settings, StepEvent, PATTERNS};
use crate::scale::Scale;
use crate::track::{Track, ARP, BASS, CHORD, KICK, MELODY, TRACKS};
use crate::tricks::{self, Tricks};

/// Samples between two updates of the mix.
const STEP: usize = CHUNK;
/// The effects have died away after this long without sound.
const TAIL_SECONDS: f32 = 6.0;
const QUIET: f32 = 1.0e-5;
const GAIN: f32 = 1.35;
/// The level and the count of hits of every track, the tricks, then where the song is.
const SHOWN: usize = TRACKS * 2 + 2;

const UNIT: Mapping = Mapping::Linear(0.0, 1.0);
const PATTERN_MAPPING: LinearInteger = LinearInteger {min: 0, max: PATTERNS as i32 - 1};
/// The echo in quarters.
const TIMES: [f32; 8] = [0.25, 1.0 / 3.0, 0.5, 2.0 / 3.0, 0.75, 1.0, 1.5, 2.0];
/// The octave above C-1 a track plays in.
const OCTAVES: [i32; TRACKS] = [0, 0, 0, 0, 3, 6, 6, 5];
/// What the magic stacks, in places of the scale.
const STACKS: [&[i32]; 8] = [&[2], &[4], &[7], &[2, 4], &[4, 7], &[2, 4, 6], &[-7], &[1, 4]];
const BENDS: [f32; 8] = [-12.0, -7.0, -5.0, -2.0, 2.0, 5.0, 7.0, 12.0];

// WASM CONTRACT: the field keys and ranges of schema.json
const PARAMS: [(u16, Mapping); 9] = [
    (10, Mapping::Linear(-36.0, 6.0)), (11, Mapping::Index(8)), (12, Mapping::Integer(1, 8)), (13, UNIT), (14, UNIT), (15, UNIT), (16, UNIT),
    (17, Mapping::Index(12)), (18, Mapping::Index(6))
];
const PATTERN_INDEX: u16 = 11;
const FIRST_TRACK: u16 = 100;
const TRACK_KEYS: u16 = 20;
const TRACK_PARAMS: usize = 18;
const MUTE: usize = 17;
const WORDS_FIELD: u16 = 60;
// no box field, the editor sets it while fingers are down
const TRICKS_FIELD: u16 = 90;
// WASM CONTRACT: the keys of ZappelPattern.ts, so a piano roll holds all tracks
const DRUM_KEYS: i32 = 8;
/// The first key of every instrument and the key that plays C.
const ZONES: [(usize, i32, i32); 4] = [(ARP, 96, 108), (MELODY, 60, 72), (CHORD, 48, 48), (BASS, 12, 24)];

// only the first differ between the drums and the instruments
fn track_mapping(track: usize, param: usize) -> Mapping {
    match param {
        0 => Mapping::Index(if track < DRUMS {SOUNDS as i32} else {7}),
        9 => Mapping::Integer(1, 16),
        10 => Mapping::Index(5),
        11 => Mapping::Integer(-2, 2),
        15 => Mapping::Linear(-1.0, 1.0),
        _ => UNIT
    }
}

pub struct State {
    tracks: [Track; TRACKS],
    drums: Drums,
    rhythms: [Rhythm; TRACKS],
    pattern: Pattern,
    tricks: Tricks,
    hall: DattorroReverbDsp,
    echo: Echo,
    limiter: SlowLimiter,
    scale: Scale,
    chain: usize,
    swing: f32,
    pump: f32,
    room: f32,
    echo_time: usize,
    gain: f32,
    // 1 when the first drum hits, then it falls
    duck: f32,
    held: i32,
    clock: f64,
    bpm: f32,
    sample_rate: f32,
    tail: usize,
    ids: [u32; PARAMS.len()],
    track_ids: [[u32; TRACK_PARAMS]; TRACKS],
    word_ids: [u32; PATTERNS],
    tricks_id: u32,
    broadcasts: [u32; 2]
}

impl State {
    fn set(&mut self, key: u16, value: f32) {
        match key {
            10 => self.gain = GAIN * libm::powf(10.0, value / 20.0),
            12 => self.chain = value as usize,
            13 => self.swing = value,
            14 => self.pump = value,
            15 => self.room = value,
            16 => self.echo_time = ((value * TIMES.len() as f32) as usize).min(TIMES.len() - 1),
            17 => self.scale.root = value as i32,
            18 => self.scale.kind = value as usize,
            _ => {}
        }
    }

    fn set_track(&mut self, index: usize, param: usize, value: f32) {
        let (track, rhythm) = (&mut self.tracks[index], &mut self.rhythms[index]);
        match param {
            0 => track.sound = value as usize,
            1..=4 => track.knobs[param - 1] = value,
            5 => track.attack = value,
            6 => track.decay = value,
            7 => track.dark = value,
            8 => track.dirt = value,
            9 => rhythm.length = value as usize,
            10 => rhythm.speed = value as usize,
            11 => track.octave = value as i32,
            12 => rhythm.loose = value,
            13 => track.hall = value,
            14 => track.echo = value,
            15 => track.pan = value,
            16 => track.level = value,
            _ => rhythm.mute = value > 0.5
        }
    }

    fn hertz(&self, midi: f32) -> f32 {midi_to_hz_base(midi, abi::base_frequency())}

    fn step(&mut self, step: StepEvent, velocity: f32, seconds: f32) {
        let StepEvent {track: index, degree, magic, value} = step;
        let held = self.held | self.pattern.tricks();
        let bend = if magic == magic::BEND {BENDS[value] / 12.0} else {0.0};
        self.tracks[index].throw = if magic == magic::THROW {0.3 + value as f32 * 0.1} else {0.0};
        if index < DRUMS {
            return self.hit(index, velocity, degree as f32, bend);
        }
        let shift = self.tracks[index].octave + OCTAVES[index] + (held & tricks::HIGHER != 0) as i32 - (held & tricks::DEEPER != 0) as i32;
        let last = self.tracks[index].last_hertz();
        let slide = if magic == magic::SLIDE && last > 0.0 {Some((last, 0.04 + value as f32 * 0.06))} else {None};
        let mut first = true;
        let mut play = |state: &mut Self, semitones: i32, loud: f32| {
            let hertz = state.hertz((shift * 12 + semitones) as f32);
            state.tracks[index].play(Note {id: 0, hertz, loud, seconds, slide, bend}, first);
            first = false;
        };
        if index == CHORD {
            for tone in self.scale.chord(degree) {play(self, tone, velocity * 0.75);}
        } else {
            play(self, self.scale.semitones(degree), velocity);
        }
        if magic == magic::STACK {
            for more in STACKS[value] {play(self, self.scale.semitones(degree + more), velocity * 0.7);}
        }
    }

    fn hit(&mut self, index: usize, velocity: f32, semitones: f32, bend: f32) {
        let track = &mut self.tracks[index];
        track.count_hit();
        self.drums.hit(index, &track.drum(), velocity, semitones + track.octave as f32 * 12.0, bend);
        if index == KICK {self.duck = 1.0;}
    }

    // the height of a key chooses the track
    fn key(&mut self, event: &EventRecord) {
        let key = event.pitch as i32;
        if (DRUM_KEYS..DRUM_KEYS + DRUMS as i32).contains(&key) {
            let index = (key - DRUM_KEYS) as usize;
            self.tracks[index].throw = 0.0;
            return self.hit(index, event.velocity, 0.0, 0.0);
        }
        let Some((index, _, root)) = ZONES.into_iter().find(|(_, first, _)| key >= *first) else {return;};
        self.tracks[index].throw = 0.0;
        let base = (self.tracks[index].octave + OCTAVES[index]) * 12;
        let tone = key - root;
        let note = |hertz: f32, loud: f32| Note {id: event.id.wrapping_add(1), hertz, loud, seconds: f32::INFINITY, slide: None, bend: 0.0};
        if index != CHORD {
            let hertz = self.hertz((base + tone) as f32 + event.cent / 100.0);
            return self.tracks[index].play(note(hertz, event.velocity), true);
        }
        // one key is a whole chord of the key the song is in
        let degree = self.scale.degree((tone - self.scale.root).rem_euclid(12) + self.scale.root);
        for (order, tone) in self.scale.chord(degree).into_iter().enumerate() {
            let hertz = self.hertz((base + tone) as f32);
            self.tracks[index].play(note(hertz, event.velocity * 0.75), order == 0);
        }
    }

    fn silence(&mut self) {
        for track in self.tracks.iter_mut() {track.silence();}
        self.drums.reset(self.sample_rate);
        self.hall.reset();
        self.echo.clear();
        self.tricks.clear();
        self.tail = 0;
        self.duck = 0.0;
    }

    fn sounds(&self, index: usize) -> bool {self.tracks[index].is_active() || index < DRUMS && self.drums.is_active(index)}

    // up to `STEP` samples
    fn render(&mut self, output: [&mut [f32]; 2], quarter: f64) {
        let frames = output[0].len();
        let rest = (TAIL_SECONDS * self.sample_rate) as usize;
        if (0..TRACKS).any(|index| self.sounds(index)) {self.tail = rest;}
        if self.tail == 0 {return;}
        self.tail = self.tail.saturating_sub(frames);
        let held = self.held | self.pattern.tricks();
        let quarter_samples = 60.0 / self.bpm.max(1.0) * self.sample_rate;
        let empty = [[0.0f32; STEP]; 2];
        let (mut mix, mut hall, mut echo) = (empty, empty, empty);
        for (index, track) in self.tracks.iter_mut().enumerate() {
            let drum = index < DRUMS;
            if !track.is_active() && !(drum && self.drums.is_active(index)) {continue;}
            let [mut left, mut right] = empty;
            track.render(if drum {Some((&mut self.drums, index, self.bpm))} else {None}, self.sample_rate, &mut left[..frames], &mut right[..frames]);
            let level = track.level * track.level * 1.4 * if drum {1.0} else {1.0 - self.pump * self.duck};
            let sides = [level * (1.0 - track.pan.max(0.0)), level * (1.0 + track.pan.min(0.0))];
            let hall_send = (track.hall * track.hall + track.throw + if held & tricks::ROOM != 0 {0.6} else {0.0}).min(1.2);
            let echo_send = (track.echo + track.throw * 0.5).min(1.0);
            for (side, samples) in [&left, &right].into_iter().enumerate() {
                for frame in 0..frames {
                    let value = samples[frame] * sides[side];
                    mix[side][frame] += value;
                    hall[side][frame] += value * hall_send;
                    echo[side][frame] += value * echo_send;
                }
            }
        }
        self.duck *= libm::expf(-(frames as f32) / (0.12 * self.sample_rate));
        let [echo_left, echo_right] = &mut echo;
        let sent = [*echo_left, *echo_right];
        self.echo.process(&mut echo_left[..frames], &mut echo_right[..frames], 1.0, TIMES[self.echo_time] * quarter_samples, 0.5, self.sample_rate);
        for side in 0..2 {
            for frame in 0..frames {
                let repeats = echo[side][frame] - sent[side][frame];
                mix[side][frame] += repeats;
                hall[side][frame] += repeats * 0.2;
            }
        }
        self.hall.set_decay(0.35 + self.room * 0.6);
        let mut wet = empty;
        let [wet_left, wet_right] = &mut wet;
        self.hall.process(&hall[0], &hall[1], wet_left, wet_right, 0, frames);
        for side in 0..2 {for frame in 0..frames {mix[side][frame] += wet[side][frame];}}
        let [left, right] = &mut mix;
        self.tricks.process(held, &mut left[..frames], &mut right[..frames], quarter, quarter_samples, self.sample_rate);
        let [out_left, out_right] = output;
        let mut peak = 0.0f32;
        for frame in 0..frames {
            let [left, right] = self.limiter.process(left[frame] * self.gain, right[frame] * self.gain);
            peak = peak.max(left.abs()).max(right.abs());
            out_left[frame] += left;
            out_right[frame] += right;
        }
        // a long echo is not cut
        if peak > QUIET * 10.0 {self.tail = self.tail.max(rest / 2);}
    }

    fn broadcast(&mut self) {
        let mut shown = [0.0; SHOWN];
        for (index, track) in self.tracks.iter_mut().enumerate() {
            shown[index] = track.peak;
            shown[TRACKS + index] = (track.count % 4096) as f32;
            track.peak = 0.0;
        }
        shown[TRACKS * 2] = (self.held | self.pattern.tricks()) as f32;
        shown[TRACKS * 2 + 1] = (self.clock % 4.0) as f32;
        let slot = abi::broadcast_ptr(self.broadcasts[0]);
        // SAFETY: the host keeps as many floats there as were bound, while it is not null
        if slot != 0 {unsafe {core::slice::from_raw_parts_mut(slot as *mut f32, SHOWN)}.copy_from_slice(&shown);}
        let slot = abi::broadcast_ptr(self.broadcasts[1]);
        if slot == 0 {return;}
        // SAFETY: as above, with integers
        let steps = unsafe {core::slice::from_raw_parts_mut(slot as *mut i32, TRACKS + 1)};
        steps[..TRACKS].copy_from_slice(&self.pattern.playing());
        steps[TRACKS] = self.pattern.sounding(self.clock * ppqn::QUARTER, self.chain) as i32;
    }
}

pub struct Device;

impl abi::Instrument for Device {
    type State = State;

    const GENERATES: bool = true;

    fn init(state: &mut State, sample_rate: f32) {
        state.sample_rate = sample_rate;
        state.bpm = 120.0;
        state.hall.init(sample_rate);
        state.hall.set_pre_delay_ms(14.0);
        state.hall.set_damping(0.35);
        state.hall.set_excursion_depth(0.3);
        state.hall.set_wet_gain(1.5);
        state.hall.set_dry_gain(0.0);
        state.limiter = SlowLimiter::new(sample_rate);
        state.pattern.reset();
        state.drums.reset(sample_rate);
        for (key, value) in crate::defaults::ALL {
            if key < FIRST_TRACK {
                state.set(key, value);
            } else {
                state.set_track(((key - FIRST_TRACK) / TRACK_KEYS) as usize, ((key - FIRST_TRACK) % TRACK_KEYS) as usize, value);
            }
        }
        for (index, (key, _)) in PARAMS.iter().enumerate() {state.ids[index] = abi::bind_parameter(&[*key]);}
        for track in 0..TRACKS {
            for param in 0..TRACK_PARAMS {state.track_ids[track][param] = abi::bind_parameter(&[FIRST_TRACK + track as u16 * TRACK_KEYS + param as u16]);}
        }
        for pattern in 0..PATTERNS {state.word_ids[pattern] = abi::observe_field(&[WORDS_FIELD, pattern as u16, 1]);}
        state.tricks_id = abi::observe_field(&[TRICKS_FIELD]);
        state.broadcasts = [abi::bind_broadcast(&[0], SHOWN as u32), abi::bind_broadcast_int_array(&[1], TRACKS as u32 + 1)];
    }

    fn field_changed(state: &mut State, id: u32, value: FieldValue) {
        match value {
            // the editor's live values arrive as floats
            FieldValue::Float(value) if id == state.tricks_id => state.held = value as i32,
            FieldValue::Ints(words) => if let Some(index) = state.word_ids.iter().position(|bound| *bound == id) {state.pattern.set_words(index, words);},
            _ => {}
        }
    }

    fn generate_events(state: &mut State, from: f64, to: f64, flags: BlockFlags, out: &mut [EventRecord]) -> usize {
        let pattern_id = state.ids[1];
        // only automation selects at once, a stored selection waits for the bar
        let select = |position: f64| abi::parameter_at(pattern_id, position)
            .filter(|value| matches!(value, ParamValue::Unit(_) | ParamValue::Modulated {..}))
            .map(|value| int_value(value, &PATTERN_MAPPING).max(0) as usize);
        let settings = Settings {rhythms: &state.rhythms, swing: state.swing, chain: state.chain, held: state.held};
        state.pattern.generate((from, to), &settings, select, flags, out)
    }

    fn process_audio(state: &mut State, output: [&mut [f32]; 2], block: &Block) {
        let [left, right] = output;
        state.bpm = block.bpm;
        for (index, (left, right)) in left.chunks_mut(STEP).zip(right.chunks_mut(STEP)).enumerate() {
            let samples = left.len();
            if block.flags.transporting() {
                state.clock = (block.p0 + ppqn::samples_to_pulses((index * STEP) as f64, block.bpm, state.sample_rate)) / ppqn::QUARTER;
            }
            let quarter = state.clock;
            state.render([left, right], quarter);
            state.clock += ppqn::samples_to_pulses(samples as f64, block.bpm, state.sample_rate) / ppqn::QUARTER;
        }
    }

    fn finish(state: &mut State, _output: [&mut [f32]; 2]) {state.broadcast();}

    fn handle_event(state: &mut State, event: &EventRecord) {
        match event.kind {
            EVENT_NOTE_ON => match StepEvent::unpack(event.pitch) {
                Some(step) => state.step(step, event.velocity, ppqn::pulses_to_seconds(event.duration, state.bpm) as f32),
                None => state.key(event)
            },
            EVENT_NOTE_OFF => for track in state.tracks.iter_mut() {track.release(event.id.wrapping_add(1));},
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
            let (key, mapping) = PARAMS[index];
            let real = mapping.value(value);
            if key != PATTERN_INDEX {return state.set(key, real);}
            let selected = real.max(0.0) as usize;
            return match value {
                ParamValue::Unit(_) | ParamValue::Modulated {..} => state.pattern.set_index(selected),
                _ => state.pattern.request_index(selected)
            };
        }
        let found = state.track_ids.iter().enumerate().find_map(|(track, ids)| ids.iter().position(|bound| *bound == id).map(|param| (track, param)));
        let Some((track, param)) = found else {return;};
        let real = if param == MUTE {if bool_value(value) {1.0} else {0.0}} else {track_mapping(track, param).value(value)};
        state.set_track(track, param, real);
    }
}

#[cfg(test)]
mod tests {
    use abi::Instrument;
    use crate::pattern::{MIDDLE, ON, STEPS, WORDS};
    use super::*;

    const RATE: f32 = 48_000.0;
    // a key of every track
    const KEYS: [u32; TRACKS] = [8, 9, 10, 11, 33, 69, 105, 57];

    fn state() -> Box<State> {
        // SAFETY: the engine hands out a zeroed state as well, `init` fills it. It is too large for the stack.
        let mut state: Box<State> = unsafe {Box::<State>::new_zeroed().assume_init()};
        Device::init(&mut state, RATE);
        state
    }

    fn event(kind: u32, id: u32, pitch: u32, velocity: f32) -> EventRecord {
        EventRecord {position: 0.0, offset: 0, kind, id, pitch, velocity, cent: 0.0, duration: 0.0}
    }

    // plays the steps as the host does, `held` names the tricks of every quarter
    fn play(state: &mut State, quarters: usize, held: impl Fn(usize) -> i32) -> Vec<[f32; 2]> {
        let flags = BlockFlags::create(true, false, true, false);
        let empty = event(0, 0, 0, 0.0);
        let mut scratch = [empty; 128];
        let mut sound = Vec::new();
        for index in 0..quarters * 24_000 / 128 {
            let from = ppqn::samples_to_pulses((index * 128) as f64, 120.0, RATE);
            let to = ppqn::samples_to_pulses(((index + 1) * 128) as f64, 120.0, RATE);
            state.held = held(index * 128 / 24_000);
            let count = Device::generate_events(state, from, to, flags, &mut scratch);
            for step in &scratch[..count] {Device::handle_event(state, step);}
            let (mut left, mut right) = ([0.0; 128], [0.0; 128]);
            for (piece, (left, right)) in left.chunks_mut(STEP).zip(right.chunks_mut(STEP)).enumerate() {
                state.clock = from / 960.0 + (piece * STEP) as f64 / 24_000.0;
                let quarter = state.clock;
                state.render([left, right], quarter);
            }
            sound.extend(left.into_iter().zip(right).map(|(left, right)| [left, right]));
        }
        sound
    }

    fn rest(state: &mut State, seconds: f32) -> Vec<[f32; 2]> {
        let mut sound = Vec::new();
        for _ in 0..(seconds * RATE) as usize / STEP {
            let (mut left, mut right) = ([0.0; STEP], [0.0; STEP]);
            let quarter = state.clock;
            state.render([&mut left, &mut right], quarter);
            state.clock += STEP as f64 / 24_000.0;
            sound.extend(left.into_iter().zip(right).map(|(left, right)| [left, right]));
        }
        sound
    }

    fn peak(sound: &[[f32; 2]]) -> f32 {sound.iter().flatten().fold(0.0, |peak, value| peak.max(value.abs()))}

    fn everything() -> [i32; WORDS] {
        let mut words = [0; WORDS];
        for track in 0..TRACKS {
            for slot in 0..STEPS {
                let on = [slot % 4 == 0, slot % 8 == 4, slot % 2 == 0, slot % 3 == 0, slot % 4 != 1, slot % 5 == 0, true, slot == 0][track];
                if on {words[track * STEPS + slot] = ON | ((slot % 13) as i32) << 1 | ((slot % 8) as i32) << 5 | (MIDDLE + slot as i32 % 5 - 2) << 8;}
            }
        }
        words
    }

    #[test]
    fn every_drum_and_instrument_sounds_and_ends() {
        let mut state = state();
        for index in 0..TRACKS {
            for sound in 0..if index < DRUMS {SOUNDS} else {7} {
                state.silence();
                state.tracks[index].sound = sound;
                (state.tracks[index].hall, state.tracks[index].echo) = (0.0, 0.0);
                Device::handle_event(&mut state, &event(EVENT_NOTE_ON, 5, KEYS[index], 0.8));
                let loud = peak(&rest(&mut state, 0.3));
                assert!(loud > 0.06 && loud < 0.95, "{index} {sound} {loud}");
                Device::handle_event(&mut state, &event(EVENT_NOTE_OFF, 5, 60, 0.0));
                rest(&mut state, 12.0);
                assert!(!state.sounds(index), "{index} {sound}");
            }
        }
    }

    #[test]
    fn a_groove_with_all_magic_and_every_trick_stays_in_bounds() {
        let mut state = state();
        state.pattern.set_words(0, &everything());
        let plain = play(&mut state, 8, |_| 0);
        assert!(peak(&plain) > 0.2 && peak(&plain) < 1.0, "{}", peak(&plain));
        for trick in 0..16 {
            state.silence();
            let sound = play(&mut state, 8, |quarter| if quarter % 4 > 1 {1 << trick} else {0});
            assert!(sound.iter().flatten().all(|value| value.is_finite()) && peak(&sound) < 1.0, "{trick}");
            // a switch does not click
            let edge = sound[47_900..49_200].windows(2).map(|pair| (pair[1][0] - pair[0][0]).abs()).fold(0.0f32, f32::max);
            assert!(edge < 0.6, "{trick} {edge}");
        }
    }

    #[test]
    fn a_loop_repeats_the_beat_it_began_in() {
        let mut state = state();
        let mut words = [0; WORDS];
        words[8] = ON | MIDDLE << 8;
        state.pattern.set_words(0, &words);
        state.rhythms[0].loose = 0.0;
        state.room = 0.0;
        // the only drum is on the third beat, the loop is held from there on
        let sound = play(&mut state, 4, |quarter| if quarter >= 2 {1 << 1} else {0});
        let loud = |eighth: usize| peak(&sound[eighth * 12_000..eighth * 12_000 + 4_000]);
        assert!(loud(3) < 0.01 && loud(4) > 0.1, "{} {}", loud(3), loud(4));
        for eighth in 5..8 {assert!((loud(eighth) / loud(4) - 1.0).abs() < 0.2, "{eighth} {}", loud(eighth));}
    }

    #[test]
    fn the_brake_falls_silent() {
        let mut state = state();
        state.pattern.set_words(0, &everything());
        let sound = play(&mut state, 8, |quarter| if quarter >= 2 {tricks::BRAKE} else {0});
        assert!(peak(&sound[6 * 24_000..]) < 0.02, "{}", peak(&sound[6 * 24_000..]));
    }

    #[test]
    fn a_key_on_the_chord_track_plays_three_notes() {
        let mut state = state();
        Device::handle_event(&mut state, &event(EVENT_NOTE_ON, 9, 57, 0.8));
        assert_eq!(state.tracks[CHORD].held(), 3);
        Device::handle_event(&mut state, &event(EVENT_NOTE_OFF, 9, 69, 0.0));
        assert_eq!(state.tracks[CHORD].held(), 0);
    }
}
