//! The device around the voices: parameters, notes, LFOs, effects and what the editor shows.

use abi::{bool_value, Block, EventRecord, ParamValue, EVENT_CHOKE, EVENT_NOTE_OFF, EVENT_NOTE_ON};
use dsp::dattorro::DattorroReverbDsp;
use dsp::slow_limiter::SlowLimiter;
use dsp::tape_effects::{Echo, Ensemble, Phaser};
use dsp::{midi_to_hz_base, ppqn, RENDER_QUANTUM};
use opendrum_device::Mapping;
use voicing::arpeggio::{Arpeggio, Order, Tick};
use voicing::{VoiceUnison, Voicing, VoicingMode};
use crate::filter::{Halver, Model};
use crate::voice::{AnalogVoice, Oscillators, Params, BUS, OVERSAMPLING};

const VOICES: usize = 8;
const HELD: usize = 16;
const UNISON: usize = 4;
/// The effects have died away after this long without sound.
const TAIL_SECONDS: f32 = 4.0;
const QUIET: f32 = 1.0e-5;
/// Brings a single voice to a usual level.
const GAIN: f32 = 1.6;
/// Amp envelope, filter envelope, cutoff in Hz, both LFOs, level.
const SHOWN: usize = 6;

const UNIT: Mapping = Mapping::Linear(0.0, 1.0);
const SHAPE: Mapping = Mapping::Index(5);
const TIME: Mapping = Mapping::Exponential(0.001, 10.0);
const RATE: Mapping = Mapping::Exponential(0.02, 25.0);
const OCTAVE: Mapping = Mapping::Integer(-2, 2);
const TUNE: Mapping = Mapping::Linear(-12.0, 12.0);

// WASM CONTRACT: the field keys and ranges of schema.json
const PARAMS: [(u16, Mapping); 67] = [
    (10, Mapping::Linear(-36.0, 6.0)), (11, Mapping::Index(3)), (12, Mapping::Index(4)), (13, Mapping::Index(2)),
    (14, Mapping::Integer(1, 4)), (15, Mapping::Linear(0.0, 60.0)), (16, UNIT), (17, UNIT), (18, UNIT),
    (20, OCTAVE), (21, OCTAVE), (22, OCTAVE), (23, TUNE), (24, TUNE), (25, TUNE), (26, UNIT), (27, UNIT), (28, UNIT),
    (29, UNIT), (30, UNIT), (31, UNIT), (32, UNIT), (33, UNIT), (34, UNIT), (35, UNIT), (36, UNIT),
    (40, Mapping::Exponential(10.0, 2000.0)), (41, Mapping::Exponential(20.0, 20_000.0)), (42, UNIT), (43, UNIT), (44, UNIT),
    (45, Mapping::Linear(-1.0, 1.0)), (46, UNIT), (47, UNIT), (48, UNIT),
    (50, TIME), (51, TIME), (52, UNIT), (53, TIME), (54, UNIT), (55, TIME), (56, TIME), (57, UNIT), (58, TIME),
    (60, SHAPE), (61, RATE), (62, Mapping::Linear(0.0, 5.0)), (63, UNIT), (64, UNIT), (65, SHAPE), (66, RATE), (67, UNIT), (68, UNIT), (69, Mapping::Index(8)),
    (70, UNIT), (71, Mapping::Exponential(0.05, 8.0)), (72, UNIT), (73, Mapping::Index(8)), (74, UNIT), (75, UNIT), (76, UNIT),
    (77, UNIT), (78, Mapping::Exponential(0.02, 8.0)), (80, Mapping::Index(6)), (81, Mapping::Index(8)), (82, Mapping::Integer(1, 4)), (83, UNIT)
];
/// The times of echo and arpeggio in quarters.
const QUARTERS: [f32; 8] = [0.25, 1.0 / 3.0, 0.5, 2.0 / 3.0, 0.75, 1.0, 1.5, 2.0];

/// One turn of the second LFO in quarters.
const SYNC_QUARTERS: [f32; 8] = [0.0, 16.0, 8.0, 4.0, 2.0, 1.0, 0.5, 0.25];
/// The part of the wave the editor shows, every so many samples.
const WAVE: usize = 256;
const WAVE_STEP: usize = 4;

#[derive(Clone, Copy)]
struct Effects {
    phaser: f32,
    phaser_rate: f32,
    chorus: f32,
    chorus_rate: f32,
    echo: f32,
    echo_quarters: f32,
    echo_feedback: f32,
    hall: f32
}

pub struct State {
    voicing: Voicing<VoiceUnison<AnalogVoice, UNISON>, VOICES, HELD>,
    params: Params,
    effects: Effects,
    halvers: [Halver; 2],
    ensemble: Ensemble,
    echo: Echo,
    hall: DattorroReverbDsp,
    limiter: SlowLimiter,
    unison: usize,
    glide_seconds: f32,
    bpm: f32,
    gain: f32,
    level: f32,
    // samples the effects still sound
    tail: usize,
    arpeggio: Arpeggio,
    arpeggio_quarters: f32,
    phaser: Phaser,
    lfo_rate: f32,
    // of one turn, 0 when it is free
    lfo_quarters: f32,
    wave: [f32; WAVE],
    wave_at: usize,
    wave_wait: usize,
    wave_last: f32,
    ids: [u32; PARAMS.len()],
    broadcast: u32,
    wave_broadcast: u32
}

impl State {
    fn set(&mut self, key: u16, value: f32) {
        let params = &mut self.params;
        match key {
            10 => self.gain = GAIN * libm::powf(10.0, value / 20.0),
            11 => params.oscillators = match value as i32 {1 => Oscillators::Pulse, 2 => Oscillators::Swarm, _ => Oscillators::Three},
            12 => params.model = Model::from_index(value as i32),
            13 => self.voicing.set_mode(VoicingMode::from_index(value as i32)),
            14 => self.unison = (value as usize).clamp(1, UNISON),
            15 => params.detune = value,
            16 => params.width = value,
            17 => self.glide_seconds = value * value * 3.0,
            18 => params.drift = value,
            20..=22 => params.octaves[key as usize - 20] = value,
            23..=25 => params.tunes[key as usize - 23] = value,
            26..=28 => params.shapes[key as usize - 26] = value,
            29..=31 => params.levels[key as usize - 29] = value,
            32 => params.noise = value,
            33 => params.sync = value > 0.5,
            34 => params.sweep = value,
            35 => params.cross = value,
            36 => params.ring = value,
            40 => params.high_pass = value,
            41 => params.cutoff = libm::log2f(value.max(1.0)),
            42 => params.resonance = value,
            43 => params.drive = value,
            44 => params.character = value,
            45 => params.filter_envelope = value,
            46 => params.filter_keys = value,
            47 => params.filter_velocity = value,
            48 => params.feedback = value,
            50 => params.amp.attack = value,
            51 => params.amp.decay = value,
            52 => params.amp.sustain = value,
            53 => params.amp.release = value,
            54 => params.velocity = value,
            55 => params.filter.attack = value,
            56 => params.filter.decay = value,
            57 => params.filter.sustain = value,
            58 => params.filter.release = value,
            60 => params.lfos[0].shape = value as i32,
            61 => params.lfos[0].rate = value,
            62 => params.lfo_delay = value,
            63 => params.lfo_pitch = value,
            64 => params.lfo_shapes = value,
            65 => params.lfos[1].shape = value as i32,
            66 => self.lfo_rate = value,
            67 => params.lfo_filter = value,
            68 => params.lfo_volume = value,
            69 => self.lfo_quarters = SYNC_QUARTERS[(value as usize).min(SYNC_QUARTERS.len() - 1)],
            70 => self.effects.chorus = value,
            71 => self.effects.chorus_rate = value,
            72 => self.effects.echo = value,
            73 => self.effects.echo_quarters = QUARTERS[(value as usize).min(QUARTERS.len() - 1)],
            74 => self.effects.echo_feedback = value * 0.95,
            75 => {
                self.effects.hall = value;
                self.hall.set_wet_gain(value * 1.6);
                self.hall.set_dry_gain(1.0 - value * 0.4);
            }
            76 => self.hall.set_decay(0.3 + value * 0.65),
            77 => self.effects.phaser = value,
            78 => self.effects.phaser_rate = value,
            80 => {
                self.arpeggio.order = Order::from_index(value as i32);
                if !self.arpeggio.is_on() {self.arpeggio.clear();}
            }
            81 => self.arpeggio_quarters = QUARTERS[(value as usize).min(QUARTERS.len() - 1)],
            82 => self.arpeggio.octaves = value as usize,
            83 => self.arpeggio.length = value,
            _ => {}
        }
    }

    fn glide_pulses(&self) -> f64 {(self.glide_seconds * self.bpm / 60.0) as f64 * ppqn::QUARTER}

    fn start(&mut self, event: &EventRecord) {
        let frequency = midi_to_hz_base(event.pitch as f32 + event.cent / 100.0, abi::base_frequency());
        self.voicing.start(event, frequency, 1.0, self.glide_pulses(), self.unison, &self.params);
    }

    // the notes of the arpeggio that are due
    fn step(&mut self) {
        let duration = (self.arpeggio_quarters * 60.0 / self.bpm.max(1.0) * self.params.sample_rate) as f64;
        while let Some(tick) = self.arpeggio.tick(duration) {
            match tick {
                Tick::Start {id, pitch, velocity, cent} =>
                    self.start(&EventRecord {position: 0.0, offset: 0, kind: EVENT_NOTE_ON, id, pitch, velocity, cent, duration: 0.0}),
                Tick::Stop {id} => self.voicing.stop(id as i32, self.glide_pulses())
            }
        }
    }

    // `pulse` is where the song is, none when it stands
    fn turn_lfos(&mut self, pulse: Option<f64>) {
        let [_, second] = &mut self.params.lfos;
        second.rate = self.lfo_rate;
        if self.lfo_quarters == 0.0 {return;}
        second.rate = self.bpm / 60.0 / self.lfo_quarters;
        if let Some(pulse) = pulse {
            let turns = pulse.max(0.0) / (self.lfo_quarters as f64 * ppqn::QUARTER);
            second.turns = turns as u32;
            second.phase = (turns - libm::floor(turns)) as f32;
        }
    }

    // a part of the wave from where it rises, before the effects
    fn watch(&mut self, left: &[f32], right: &[f32]) {
        for (left, right) in left.iter().zip(right).step_by(WAVE_STEP) {
            let value = (left + right) * 0.5;
            let rises = self.wave_last < 0.0 && value >= 0.0;
            self.wave_last = value;
            if self.wave_at == WAVE {
                self.wave_wait += 1;
                // silence has no edge
                if rises || self.wave_wait > WAVE {
                    self.wave_at = 0;
                    self.wave_wait = 0;
                }
            }
            if self.wave_at < WAVE {
                self.wave[self.wave_at] = value * self.gain;
                self.wave_at += 1;
                if self.wave_at == WAVE {
                    let slot = abi::broadcast_ptr(self.wave_broadcast);
                    // SAFETY: the host keeps `WAVE` floats there while it is not null
                    if slot != 0 {unsafe {core::slice::from_raw_parts_mut(slot as *mut f32, WAVE)}.copy_from_slice(&self.wave);}
                }
            }
        }
    }

    fn silence(&mut self) {
        self.voicing.reset();
        self.arpeggio.clear();
        while self.arpeggio.tick(1.0).is_some() {}
        self.phaser.clear();
        self.ensemble.clear();
        self.echo.clear();
        self.hall.reset();
        self.halvers = Default::default();
        self.tail = 0;
        self.level = 0.0;
    }

    // up to `RENDER_QUANTUM` samples
    fn render(&mut self, output: [&mut [f32]; 2], block: &Block) {
        let sample_rate = self.params.sample_rate;
        let frames = output[0].len();
        let (mut left, mut right) = ([0.0f32; RENDER_QUANTUM], [0.0f32; RENDER_QUANTUM]);
        let (left, right) = (&mut left[..frames], &mut right[..frames]);
        *self.params.bus.borrow_mut() = [[0.0; BUS]; 2];
        self.voicing.process([&mut *left, &mut *right], block, &self.params);
        for lfo in self.params.lfos.iter_mut() {lfo.advance(frames as f32 / sample_rate);}
        let bus = self.params.bus.borrow();
        let mut peak = 0.0f32;
        for index in 0..frames {
            let at = index * OVERSAMPLING;
            left[index] = self.halvers[0].process(bus[0][at], bus[0][at + 1]);
            right[index] = self.halvers[1].process(bus[1][at], bus[1][at + 1]);
            peak = peak.max(left[index].abs()).max(right[index].abs());
        }
        drop(bus);
        if peak > QUIET {self.tail = (TAIL_SECONDS * sample_rate) as usize;}
        self.watch(left, right);
        self.level = 0.0;
        if self.tail == 0 {return;}
        self.tail = self.tail.saturating_sub(frames);
        let Effects {phaser, phaser_rate, chorus, chorus_rate, echo, echo_quarters, echo_feedback, hall} = self.effects;
        self.ensemble.process(left, right, chorus, chorus_rate, sample_rate);
        self.phaser.process(left, right, phaser, phaser_rate, sample_rate);
        self.echo.process(left, right, echo, echo_quarters * 60.0 / block.bpm.max(1.0) * sample_rate, echo_feedback, sample_rate);
        let (mut wet_left, mut wet_right) = ([0.0f32; RENDER_QUANTUM], [0.0f32; RENDER_QUANTUM]);
        if hall > 0.0 {
            self.hall.process(left, right, &mut wet_left, &mut wet_right, 0, frames);
        } else {
            wet_left[..frames].copy_from_slice(left);
            wet_right[..frames].copy_from_slice(right);
        }
        let [out_left, out_right] = output;
        for index in 0..frames {
            let [left, right] = self.limiter.process(wet_left[index] * self.gain, wet_right[index] * self.gain);
            self.level = self.level.max(left.abs()).max(right.abs());
            out_left[index] += left;
            out_right[index] += right;
        }
        // a long echo is not cut
        if self.level > QUIET * 10.0 {self.tail = self.tail.max((TAIL_SECONDS * sample_rate * 0.5) as usize);}
    }
}

pub struct Device;

impl abi::Instrument for Device {
    type State = State;

    fn init(state: &mut State, sample_rate: f32) {
        state.params.sample_rate = sample_rate;
        state.bpm = 120.0;
        state.hall.init(sample_rate);
        state.hall.set_pre_delay_ms(18.0);
        state.hall.set_damping(0.25);
        state.limiter = SlowLimiter::new(sample_rate);
        for lfo in state.params.lfos.iter_mut() {lfo.turns = 1;}
        for (key, value) in crate::defaults::ALL {state.set(key, value);}
        for (index, (key, _)) in PARAMS.iter().enumerate() {state.ids[index] = abi::bind_parameter(&[*key]);}
        state.broadcast = abi::bind_broadcast(&[0], SHOWN as u32);
        state.wave_broadcast = abi::bind_broadcast(&[1], WAVE as u32);
        state.wave_at = WAVE;
    }

    fn process_audio(state: &mut State, output: [&mut [f32]; 2], block: &Block) {
        state.bpm = block.bpm;
        let [left, right] = output;
        let mut at = 0;
        while at < left.len() {
            state.step();
            let end = left.len().min(at + state.arpeggio.wait().clamp(1, RENDER_QUANTUM));
            let pulse = block.p0 + ppqn::samples_to_pulses(at as f64, block.bpm, state.params.sample_rate);
            state.turn_lfos(block.flags.transporting().then_some(pulse));
            state.render([&mut left[at..end], &mut right[at..end]], block);
            state.arpeggio.advance(end - at);
            at = end;
        }
        let slot = abi::broadcast_ptr(state.broadcast);
        if slot != 0 {
            let slots = unsafe {core::slice::from_raw_parts_mut(slot as *mut f32, SHOWN)};
            let mut shown = [0.0, 0.0, libm::exp2f(state.params.cutoff)];
            state.voicing.for_each_active(&mut |group| if let Some(voice) = group.first() {
                let [amp, filter] = voice.envelopes();
                if amp > shown[0] {shown = [amp, filter, voice.cutoff(&state.params)];}
            });
            slots[..3].copy_from_slice(&shown);
            slots[3] = state.params.lfos[0].at(0.0, 0.0);
            slots[4] = state.params.lfos[1].at(0.0, 0.0);
            slots[5] = state.level;
        }
    }

    fn handle_event(state: &mut State, event: &EventRecord) {
        match event.kind {
            EVENT_NOTE_ON if state.arpeggio.is_on() => state.arpeggio.press(event),
            EVENT_NOTE_ON => state.start(event),
            EVENT_NOTE_OFF => {
                state.arpeggio.release(event.id);
                state.voicing.stop(event.id as i32, state.glide_pulses());
            }
            EVENT_CHOKE => state.silence(),
            _ => {}
        }
    }

    fn reset(state: &mut State) {state.silence();}

    fn parameter_changed(state: &mut State, id: u32, value: ParamValue) {
        let Some(index) = state.ids.iter().position(|bound| *bound == id) else {return;};
        let (key, mapping) = PARAMS[index];
        let real = if key == 33 {if bool_value(value) {1.0} else {0.0}} else {mapping.value(value)};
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

    // the part of the energy at a frequency
    fn share(samples: &[f32], frequency: f32) -> f32 {
        let (mut sine, mut cosine, mut all) = (0.0f64, 0.0f64, 0.0f64);
        for (index, value) in samples.iter().enumerate() {
            let window = 0.5 - 0.5 * (std::f64::consts::TAU * index as f64 / samples.len() as f64).cos();
            let angle = std::f64::consts::TAU * frequency as f64 * index as f64 / RATE as f64;
            let value = *value as f64 * window;
            sine += value * angle.sin();
            cosine += value * angle.cos();
            all += value * value;
        }
        ((sine * sine + cosine * cosine) * 2.0 / (all * samples.len() as f64) * 1.5) as f32
    }

    // one plain triangle without faults and effects
    const PLAIN: [(u16, f32); 12] = [
        (18, 0.0), (26, 0.0), (30, 0.0), (31, 0.0), (41, 18_000.0), (42, 0.0), (43, 0.0), (45, 0.0), (46, 0.0), (47, 0.0), (70, 0.0), (75, 0.0)
    ];

    #[test]
    fn plays_in_tune_and_ends() {
        let mut state = device(&PLAIN);
        Device::handle_event(&mut state, &event(EVENT_NOTE_ON, 69));
        play(&mut state, 0.5);
        let samples = play(&mut state, 1.0);
        assert!(share(&samples, 440.0) > 0.9, "{}", share(&samples, 440.0));
        Device::handle_event(&mut state, &event(EVENT_NOTE_OFF, 69));
        play(&mut state, 5.0);
        assert_eq!(peak(&play(&mut state, 0.2)), 0.0);
    }

    #[test]
    fn a_high_saw_has_no_mirrored_tones() {
        let mut state = device(&PLAIN);
        state.set(26, 0.4);
        Device::handle_event(&mut state, &event(EVENT_NOTE_ON, 108));
        play(&mut state, 0.5);
        let samples = play(&mut state, 1.0);
        let base = 4186.01;
        let real: f32 = (1..=5).map(|index| share(&samples, base * index as f32)).sum();
        // what the sixth and following would fold to
        let mirrored: f32 = (6..=11).map(|index| share(&samples, (RATE - base * index as f32).abs())).sum();
        assert!(real > 0.95 && mirrored < 0.001, "{real} {mirrored}");
    }

    #[test]
    fn every_model_opens_with_the_cutoff_and_stays_bounded() {
        std::thread::scope(|scope| for model in 0..4 {
            scope.spawn(move || for oscillators in 0..3 {
                let loudness = |cutoff: f32| {
                    let mut state = device(&[(11, oscillators as f32), (12, model as f32), (41, cutoff), (42, 1.0), (43, 1.0), (14, 4.0)]);
                    for pitch in [36, 43, 48, 55, 60, 64, 67, 72] {Device::handle_event(&mut state, &event(EVENT_NOTE_ON, pitch));}
                    let samples = play(&mut state, 0.7);
                    assert!(samples.iter().all(|value| value.is_finite() && value.abs() < 1.0), "{model} {oscillators} {cutoff}");
                    samples.windows(2).map(|pair| (pair[1] - pair[0]).abs()).sum::<f32>()
                };
                let (dark, bright) = (loudness(100.0), loudness(9000.0));
                assert!(bright > dark * 3.0, "{model} {oscillators} {dark} {bright}");
            });
        });
    }

    #[test]
    fn more_notes_than_voices_do_not_click() {
        let mut state = device(&PLAIN);
        let mut samples = Vec::new();
        for pitch in 50..70 {
            Device::handle_event(&mut state, &event(EVENT_NOTE_ON, pitch));
            samples.extend(play(&mut state, 0.05));
        }
        let jump = samples.windows(2).fold(0.0f32, |jump, pair| jump.max((pair[1] - pair[0]).abs()));
        assert!(jump < 0.12, "{jump}");
    }

    #[test]
    fn the_arpeggio_plays_the_keys_in_time() {
        let mut state = device(&PLAIN);
        for (key, value) in [(80, 1.0), (81, 5.0), (83, 0.3), (53, 0.01), (13, 0.0)] {state.set(key, value);}
        for pitch in [69, 57] {Device::handle_event(&mut state, &event(EVENT_NOTE_ON, pitch));}
        let samples = play(&mut state, 2.0);
        for (step, frequency) in [220.0, 440.0, 220.0, 440.0].into_iter().enumerate() {
            let from = (step as f32 * 0.5 * RATE) as usize;
            assert!(share(&samples[from + 480..from + 7000], frequency) > 0.7, "{step} {}", share(&samples[from + 480..from + 7000], frequency));
            assert!(peak(&samples[from + 14_000..from + 23_000]) < 0.001);
        }
        for pitch in [69, 57] {Device::handle_event(&mut state, &event(EVENT_NOTE_OFF, pitch));}
        play(&mut state, 0.3);
        assert!(peak(&play(&mut state, 1.0)) < 0.001);
    }

    #[test]
    fn everything_at_its_most_stays_bounded() {
        for model in 0..4 {
            let mut state = device(&[(12, model as f32), (35, 1.0), (36, 1.0), (48, 1.0), (42, 1.0), (43, 1.0), (77, 1.0), (72, 1.0), (74, 1.0), (75, 1.0)]);
            for pitch in [36, 55, 72, 96] {Device::handle_event(&mut state, &event(EVENT_NOTE_ON, pitch));}
            assert!(play(&mut state, 1.0).iter().all(|value| value.is_finite() && value.abs() < 1.0));
        }
    }

    #[test]
    fn the_echo_repeats_after_its_time() {
        let mut state = device(&PLAIN);
        for (key, value) in [(72, 1.0), (73, 5.0), (74, 0.5), (53, 0.01)] {state.set(key, value);}
        Device::handle_event(&mut state, &event(EVENT_NOTE_ON, 69));
        play(&mut state, 0.1);
        Device::handle_event(&mut state, &event(EVENT_NOTE_OFF, 69));
        let samples = play(&mut state, 1.0);
        let at = |from: f32, to: f32| peak(&samples[(from * RATE) as usize..(to * RATE) as usize]);
        assert!(at(0.2, 0.38) < 0.001 && at(0.42, 0.5) > 0.03, "{} {}", at(0.2, 0.38), at(0.42, 0.5));
    }
}
