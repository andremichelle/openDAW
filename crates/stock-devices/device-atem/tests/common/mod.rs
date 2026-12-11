#![allow(dead_code)]
use abi::{EventRecord, ParamValue, EVENT_NOTE_OFF, EVENT_NOTE_ON};
use device_atem::device::{self, param, State};

pub const RATE: f32 = 48_000.0;

pub const BLANK: EventRecord = EventRecord {position: 0.0, offset: 0, kind: 0, id: 0, pitch: 0, velocity: 0.0, cent: 0.0, duration: 0.0};

pub fn state() -> Box<State> {
    let mut state: Box<State> = unsafe {Box::new_zeroed().assume_init()};
    state.init_in_place(RATE);
    state
}

pub fn set(state: &mut State, index: usize, value: f32) {
    device::apply_parameter(state, index, ParamValue::Float(value));
}

pub fn set_int(state: &mut State, index: usize, value: i32) {
    device::apply_parameter(state, index, ParamValue::Int(value));
}

pub fn note_on(state: &mut State, id: u32, pitch: u32, velocity: f32) {
    device::handle(state, &EventRecord {kind: EVENT_NOTE_ON, id, pitch, velocity, ..BLANK});
}

pub fn note_off(state: &mut State, id: u32) {
    device::handle(state, &EventRecord {kind: EVENT_NOTE_OFF, id, ..BLANK});
}

pub fn render(state: &mut State, frames: usize) -> (Vec<f32>, Vec<f32>) {
    let mut left = vec![0.0f32; frames];
    let mut right = vec![0.0f32; frames];
    for (chunk_left, chunk_right) in left.chunks_mut(128).zip(right.chunks_mut(128)) {
        device::render(state, [chunk_left, chunk_right]);
    }
    (left, right)
}

pub fn rms(signal: &[f32]) -> f32 {
    (signal.iter().map(|value| value * value).sum::<f32>() / signal.len().max(1) as f32).sqrt()
}

pub fn peak(signal: &[f32]) -> f32 {
    signal.iter().fold(0.0f32, |peak, value| peak.max(value.abs()))
}

// YIN fundamental estimate in Hz, None for an unpitched signal
pub fn pitch(signal: &[f32]) -> Option<f32> {
    let window = 2048.min(signal.len() / 2);
    let max_lag = (RATE / 40.0) as usize;
    let max_lag = max_lag.min(signal.len() - window - 1);
    let mut difference = vec![0.0f64; max_lag];
    for lag in 1..max_lag {
        let mut sum = 0.0f64;
        for index in 0..window {
            let delta = (signal[index] - signal[index + lag]) as f64;
            sum += delta * delta;
        }
        difference[lag] = sum;
    }
    let mut running = 0.0;
    let mut normalized = vec![1.0f64; max_lag];
    for lag in 1..max_lag {
        running += difference[lag];
        normalized[lag] = difference[lag] * lag as f64 / running.max(1.0e-12);
    }
    let lag = (2..max_lag - 1).find(|lag| normalized[*lag] < 0.15 && normalized[*lag] <= normalized[*lag + 1])?;
    let (a, b, c) = (normalized[lag - 1], normalized[lag], normalized[lag + 1]);
    let shift = 0.5 * (a - c) / (a - 2.0 * b + c);
    Some(RATE / (lag as f64 + shift) as f32)
}

pub fn cents(measured: f32, expected: f32) -> f32 {
    1200.0 * (measured / expected).log2()
}

pub fn midi_hz(pitch: u32) -> f32 {
    440.0 * 2.0f32.powf((pitch as f32 - 69.0) / 12.0)
}

pub struct Patch {
    pub mouthpiece: i32,
    pub bore: i32,
    pub harmonic: i32,
    pub breath: f32,
    pub stiffness: f32,
    pub overblow: f32,
    pub position: f32,
    pub holes: f32,
    pub bell: f32,
    pub loss: f32,
    pub noise: f32,
    pub vibrato: f32,
    pub detune: f32
}

pub const PATCH: Patch = Patch {mouthpiece: 1, bore: 0, harmonic: 2, breath: 0.7, stiffness: 0.5, overblow: 0.0,
    position: 0.35, holes: 0.5, bell: 0.4, loss: 0.3, noise: 0.0, vibrato: 0.0, detune: 0.0};

pub fn apply(state: &mut State, patch: &Patch) {
    set_int(state, param::MOUTHPIECE, patch.mouthpiece);
    set_int(state, param::BORE, patch.bore);
    set_int(state, param::HARMONIC, patch.harmonic);
    set(state, param::BREATH, patch.breath);
    set(state, param::STIFFNESS, patch.stiffness);
    set(state, param::OVERBLOW, patch.overblow);
    set(state, param::POSITION, patch.position);
    set(state, param::HOLES, patch.holes);
    set(state, param::BELL, patch.bell);
    set(state, param::LOSS, patch.loss);
    set(state, param::NOISE, patch.noise);
    set(state, param::VIBRATO, patch.vibrato);
    set(state, param::DETUNE, patch.detune);
}

// plays one held note, returns the mono render
pub fn play(patch: &Patch, note: u32, seconds: f32) -> Vec<f32> {
    let mut state = state();
    apply(&mut state, patch);
    note_on(&mut state, 1, note, 0.8);
    let (left, right) = render(&mut state, (seconds * RATE) as usize);
    left.iter().zip(right.iter()).map(|(l, r)| 0.5 * (l + r)).collect()
}

pub struct Preset {
    pub name: &'static str,
    pub range: (u32, u32),
    pub patch: Patch
}

// mirrors the presets in docs/atem-presets.md
pub fn presets() -> Vec<Preset> {
    vec![
        Preset {name: "flute", range: (60, 96), patch: Patch {mouthpiece: 0, breath: 0.65, noise: 0.35, stiffness: 0.5, overblow: 0.2,
            holes: 0.7, bell: 0.2, loss: 0.25, ..PATCH}},
        Preset {name: "clarinet", range: (50, 86), patch: Patch {mouthpiece: 1, breath: 0.6, noise: 0.12, stiffness: 0.45,
            holes: 0.35, bell: 0.3, loss: 0.3, ..PATCH}},
        Preset {name: "sax", range: (49, 81), patch: Patch {mouthpiece: 1, bore: 1, breath: 0.7, noise: 0.2, stiffness: 0.35,
            position: 0.3, holes: 0.6, bell: 0.55, loss: 0.25, ..PATCH}},
        Preset {name: "trumpet", range: (52, 82), patch: Patch {mouthpiece: 2, harmonic: 3, breath: 0.7, noise: 0.08,
            holes: 0.8, bell: 0.75, loss: 0.2, ..PATCH}},
        Preset {name: "horn", range: (34, 77), patch: Patch {mouthpiece: 2, bore: 1, harmonic: 4, position: 0.2, breath: 0.6,
            noise: 0.06, holes: 0.35, bell: 0.3, loss: 0.3, ..PATCH}}
    ]
}

pub fn centroid(signal: &[f32]) -> f32 {
    let size = 4096.min(signal.len());
    let mut weighted = 0.0f64;
    let mut total = 0.0f64;
    for bin in 1..size / 2 {
        let (mut re, mut im) = (0.0f64, 0.0f64);
        for index in 0..size {
            let angle = -2.0 * std::f64::consts::PI * (bin * index) as f64 / size as f64;
            let window = 0.5 - 0.5 * (2.0 * std::f64::consts::PI * index as f64 / size as f64).cos();
            re += signal[index] as f64 * window * angle.cos();
            im += signal[index] as f64 * window * angle.sin();
        }
        let magnitude = (re * re + im * im).sqrt();
        weighted += magnitude * bin as f64 * RATE as f64 / size as f64;
        total += magnitude;
    }
    (weighted / total.max(1.0e-12)) as f32
}
