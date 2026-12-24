//! The longer built in sounds: pads, keys, chords and atmospheres, in stereo and in A minor. They are rendered piece
//! by piece between the audio blocks.

use dsp::noise::WhiteNoise;
use dsp::svf::{Svf, SvfCoefficients, SvfOutput};

pub const TONE_RATE: f32 = 32_000.0;
const CONTROL: usize = 16;
const ROOT: f32 = 220.0;
const MAX_LAYERS: usize = 3;
const MAX_VOICES: usize = 12;
const FRAMES_PER_TENTH: usize = 3_200;

#[derive(Clone, Copy)]
enum Wave {Sine, Triangle, Saw, Square}

#[derive(Clone, Copy)]
enum Source {
    /// Semitones around A3, `spread` in cents, `vibrato` in cents at 5 Hz.
    Notes {wave: Wave, notes: &'static [f32], spread: f32, vibrato: f32},
    /// Two operators per note: how many times faster the second swings, how far it bends the first, how fast that fades.
    Fm {notes: &'static [f32], ratio: f32, index: f32, fade: f32},
    /// Hertz, and per partial its ratio, level and seconds to a third.
    Partials {hertz: f32, partials: &'static [(f32, f32, f32)], beat: f32},
    Noise,
    /// Clicks per second.
    Crackle(f32)
}

#[derive(Clone, Copy)]
enum Band {Low, Mid, High}

/// `sweep` octaves on top that fade within `fall` seconds, `drift` octaves of a slow wave.
#[derive(Clone, Copy)]
struct Filter {band: Band, hertz: f32, q: f32, sweep: f32, fall: f32, drift: f32}

#[derive(Clone, Copy)]
struct Layer {source: Source, level: f32, attack: f32, decay: f32, filter: Option<Filter>}

struct Tone {tenths: usize, drive: f32, layers: &'static [Layer]}

const fn layer(source: Source, level: f32, attack: f32, decay: f32) -> Layer {Layer {source, level, attack, decay, filter: None}}
const fn through(layer: Layer, band: Band, hertz: f32, q: f32) -> Layer {
    Layer {filter: Some(Filter {band, hertz, q, sweep: 0.0, fall: 1.0, drift: 0.0}), ..layer}
}
const fn swept(layer: Layer, hertz: f32, q: f32, sweep: f32, fall: f32) -> Layer {
    Layer {filter: Some(Filter {band: Band::Low, hertz, q, sweep, fall, drift: 0.0}), ..layer}
}
const fn drifting(layer: Layer, band: Band, hertz: f32, q: f32, drift: f32) -> Layer {
    Layer {filter: Some(Filter {band, hertz, q, sweep: 0.0, fall: 1.0, drift}), ..layer}
}
const fn notes(wave: Wave, notes: &'static [f32], spread: f32) -> Source {Source::Notes {wave, notes, spread, vibrato: 0.0}}
const fn wavering(wave: Wave, notes: &'static [f32], spread: f32, vibrato: f32) -> Source {Source::Notes {wave, notes, spread, vibrato}}
const fn fm(notes: &'static [f32], ratio: f32, index: f32, fade: f32) -> Source {Source::Fm {notes, ratio, index, fade}}
const fn partials(hertz: f32, partials: &'static [(f32, f32, f32)], beat: f32) -> Source {Source::Partials {hertz, partials, beat}}

use Band::{High, Low, Mid};
use Wave::{Saw, Sine, Square, Triangle};

const A: &[f32] = &[0.0];
const A2: &[f32] = &[-12.0];
const A1: &[f32] = &[-24.0];
const MINOR_9: &[f32] = &[-12.0, 0.0, 3.0, 7.0, 10.0, 14.0];
const MINOR_7: &[f32] = &[0.0, 3.0, 7.0, 10.0];
const OPEN_5: &[f32] = &[-12.0, -5.0, 0.0, 7.0];
const SUS: &[f32] = &[0.0, 2.0, 7.0, 12.0];
// WASM CONTRACT: the order of the labels in schema.json, ten of a kind
const FOREVER: f32 = 30.0;

static TONES: [Tone; TONE_COUNT] = LIST;
const LIST: [Tone; TONE_COUNT] = [
    // bass
    Tone {tenths: 18, drive: 1.21, layers: &[drifting(layer(notes(Saw, A1, 22.0), 0.6, 0.01, 1.5), Low, 480.0, 1.2, 0.6), layer(notes(Sine, A1, 0.0), 0.35, 0.005, 1.5)]},
    Tone {tenths: 12, drive: 1.17, layers: &[layer(notes(Sine, A1, 0.0), 0.8, 0.004, 0.7)]},
    Tone {tenths: 7, drive: 1.07, layers: &[layer(notes(Sine, &[-24.0, -12.0, 7.0, 12.0], 0.0), 0.24, 0.002, 0.22), layer(fm(A2, 2.0, 1.2, 0.05), 0.3, 0.001, 0.14)]},
    Tone {tenths: 9, drive: 1.22, layers: &[swept(layer(notes(Saw, A1, 4.0), 0.6, 0.002, 0.35), 160.0, 1.4, 2.4, 0.16), layer(notes(Sine, A1, 0.0), 0.5, 0.002, 0.4)]},
    Tone {tenths: 7, drive: 0.87, layers: &[swept(layer(notes(Saw, A1, 0.0), 0.6, 0.002, 0.4), 220.0, 6.0, 2.8, 0.1)]},
    Tone {tenths: 8, drive: 1.43, layers: &[layer(fm(A1, 1.0, 2.6, 0.12), 0.7, 0.002, 0.3)]},
    Tone {tenths: 12, drive: 4.78, layers: &[swept(layer(notes(Triangle, A1, 3.0), 0.8, 0.006, 0.7), 300.0, 0.8, 1.2, 0.2)]},
    Tone {tenths: 12, drive: 0.86, layers: &[layer(partials(55.0, &[(1.0, 1.0, 0.7), (2.01, 0.6, 0.4), (3.02, 0.35, 0.25), (4.05, 0.2, 0.14)], 0.4), 0.7, 0.004, FOREVER), through(layer(Source::Noise, 0.35, 0.0, 0.01), Mid, 700.0, 1.0)]},
    Tone {tenths: 16, drive: 1.5, layers: &[swept(layer(notes(Square, A1, 3.0), 0.5, 0.008, 1.0), 190.0, 0.9, 0.7, 0.3), layer(notes(Sine, A1, 0.0), 0.45, 0.008, 1.1)]},
    Tone {tenths: 5, drive: 1.08, layers: &[swept(layer(notes(Square, A1, 6.0), 0.6, 0.001, 0.2), 260.0, 2.2, 2.6, 0.06)]},
    // keys
    Tone {tenths: 20, drive: 1.31, layers: &[layer(fm(A, 1.0, 1.1, 0.35), 0.6, 0.002, 0.8), layer(fm(A, 14.0, 0.35, 0.06), 0.16, 0.001, 0.12)]},
    Tone {tenths: 25, drive: 1.04, layers: &[layer(fm(MINOR_9, 1.0, 0.9, 0.4), 0.19, 0.003, 1.0), layer(fm(MINOR_7, 14.0, 0.3, 0.06), 0.04, 0.001, 0.12)]},
    Tone {tenths: 22, drive: 1.58, layers: &[layer(partials(220.0, &[(1.0, 1.0, 0.9), (2.001, 0.55, 0.7), (3.004, 0.32, 0.5), (4.01, 0.2, 0.38), (5.02, 0.13, 0.28), (6.04, 0.09, 0.2), (7.07, 0.06, 0.15), (8.1, 0.04, 0.1)], 0.7), 0.34, 0.002, FOREVER),
        through(layer(Source::Noise, 0.3, 0.0, 0.012), Mid, 900.0, 0.8)]},
    Tone {tenths: 18, drive: 1.85, layers: &[layer(wavering(Sine, &[-12.0, 0.0, 7.0, 12.0, 24.0], 2.0, 9.0), 0.17, 0.004, FOREVER), through(layer(Source::Noise, 0.25, 0.0, 0.008), Mid, 2400.0, 1.0)]},
    Tone {tenths: 24, drive: 1.54, layers: &[layer(fm(A, 1.0, 0.55, 0.5), 0.62, 0.006, 1.1), layer(notes(Sine, &[0.0, 12.0], 4.0), 0.08, 0.01, 1.0)]},
    Tone {tenths: 28, drive: 1.15, layers: &[layer(partials(220.0, &[(1.0, 1.0, 1.0), (2.002, 0.5, 0.7), (3.006, 0.28, 0.45), (4.01, 0.16, 0.3), (6.03, 0.07, 0.15)], 0.6), 0.2, 0.002, FOREVER), layer(partials(261.6255653005986, &[(1.0, 1.0, 1.0), (2.002, 0.5, 0.7), (3.006, 0.28, 0.45), (4.01, 0.16, 0.3), (6.03, 0.07, 0.15)], 0.6), 0.2, 0.002, FOREVER), layer(partials(329.6275569128699, &[(1.0, 1.0, 1.0), (2.002, 0.5, 0.7), (3.006, 0.28, 0.45), (4.01, 0.16, 0.3), (6.03, 0.07, 0.15)], 0.6), 0.2, 0.002, FOREVER)]},
    Tone {tenths: 8, drive: 1.08, layers: &[through(layer(notes(Square, A, 3.0), 0.6, 0.001, 0.22), High, 500.0, 1.0), swept(layer(notes(Saw, A, 0.0), 0.2, 0.001, 0.15), 900.0, 3.0, 1.5, 0.05)]},
    Tone {tenths: 14, drive: 1.44, layers: &[through(layer(notes(Saw, &[0.0, 12.0], 3.0), 0.4, 0.001, 0.4), High, 700.0, 0.8)]},
    Tone {tenths: 16, drive: 1.21, layers: &[layer(wavering(Sine, &[-12.0, 0.0, 7.0, 12.0, 19.0, 24.0], 1.5, 14.0), 0.22, 0.003, FOREVER)]},
    Tone {tenths: 9, drive: 1.05, layers: &[layer(partials(880.0, &[(1.0, 1.0, 0.25), (2.9, 0.45, 0.12), (5.6, 0.2, 0.05)], 1.2), 0.55, 0.001, FOREVER), through(layer(Source::Noise, 0.2, 0.0, 0.004), Mid, 3000.0, 1.0)]},
    // pads
    Tone {tenths: 40, drive: 1.71, layers: &[drifting(layer(notes(Saw, MINOR_9, 9.0), 0.16, 0.5, 6.0), Low, 900.0, 0.8, 0.5), layer(notes(Sine, A2, 2.0), 0.2, 0.4, 6.0)]},
    Tone {tenths: 40, drive: 1.77, layers: &[drifting(layer(notes(Saw, SUS, 14.0), 0.2, 0.8, 6.0), High, 1400.0, 0.7, 0.6), through(layer(Source::Noise, 0.1, 1.0, 6.0), Mid, 5200.0, 0.8),
        layer(notes(Triangle, OPEN_5, 5.0), 0.12, 0.7, 6.0)]},
    Tone {tenths: 40, drive: 1.05, layers: &[layer(fm(&[0.0, 7.0, 12.0, 15.0], 3.0, 0.9, 1.5), 0.2, 0.15, 3.0), layer(notes(Sine, &[0.0, 7.0, 24.0], 7.0), 0.12, 0.6, 5.0)]},
    Tone {tenths: 35, drive: 1.71, layers: &[drifting(layer(wavering(Saw, &[-12.0, 0.0, 3.0, 7.0, 12.0], 11.0, 7.0), 0.18, 0.28, FOREVER), Low, 3000.0, 0.7, 0.3)]},
    Tone {tenths: 40, drive: 1.37, layers: &[drifting(layer(wavering(Saw, MINOR_7, 10.0, 12.0), 0.5, 0.4, FOREVER), Mid, 760.0, 3.2, 0.25), drifting(layer(wavering(Saw, MINOR_7, 10.0, 12.0), 0.25, 0.5, FOREVER), Mid, 1250.0, 4.0, 0.15),
        layer(notes(Sine, MINOR_7, 4.0), 0.09, 0.4, FOREVER)]},
    Tone {tenths: 40, drive: 1.13, layers: &[drifting(layer(notes(Saw, &[-24.0, -12.0, -5.0, 3.0], 12.0), 0.3, 0.7, FOREVER), Low, 330.0, 1.1, 0.7)]},
    Tone {tenths: 40, drive: 1.41, layers: &[layer(notes(Triangle, &[-12.0, 0.0, 3.0, 7.0, 10.0], 6.0), 0.2, 0.6, FOREVER), layer(notes(Sine, &[0.0, 7.0, 14.0], 8.0), 0.1, 0.9, FOREVER)]},
    Tone {tenths: 40, drive: 0.86, layers: &[drifting(layer(notes(Saw, &[-12.0, 0.0, 7.0, 12.0], 12.0), 0.32, 0.3, FOREVER), Low, 900.0, 2.6, 2.2)]},
    Tone {tenths: 45, drive: 1.5, layers: &[layer(fm(&[-12.0, 0.0, 7.0, 14.0], 0.5, 1.1, 6.0), 0.16, 1.0, FOREVER), drifting(layer(Source::Noise, 0.35, 1.2, FOREVER), Mid, 1760.0, 9.0, 0.4)]},
    Tone {tenths: 40, drive: 1.16, layers: &[drifting(layer(notes(Saw, &[-12.0, 0.0, 4.0, 7.0, 11.0, 14.0], 10.0), 0.22, 0.4, FOREVER), Low, 1400.0, 0.8, 0.5), layer(notes(Sine, &[-24.0, -12.0], 0.0), 0.12, 0.3, FOREVER)]},
    // chords
    Tone {tenths: 12, drive: 1.82, layers: &[swept(layer(notes(Saw, MINOR_9, 8.0), 0.2, 0.002, 0.3), 420.0, 1.3, 2.6, 0.11), layer(notes(Square, MINOR_7, 5.0), 0.03, 0.002, 0.15)]},
    Tone {tenths: 22, drive: 1.96, layers: &[drifting(layer(notes(Saw, MINOR_7, 13.0), 0.35, 0.003, 0.55), Mid, 850.0, 1.4, 1.0), through(layer(Source::Noise, 0.06, 0.01, 0.6), Mid, 2600.0, 0.8)]},
    Tone {tenths: 9, drive: 1.52, layers: &[swept(layer(notes(Saw, MINOR_7, 7.0), 0.3, 0.001, 0.22), 1100.0, 1.1, 1.6, 0.08)]},
    Tone {tenths: 12, drive: 1.7, layers: &[swept(layer(notes(Saw, &[-9.0, -5.0, -2.0, 2.0, 3.0], 8.0), 0.24, 0.002, 0.3), 500.0, 1.2, 2.4, 0.12)]},
    Tone {tenths: 14, drive: 1.63, layers: &[swept(layer(notes(Saw, &[-12.0, 0.0, 3.0, 5.0, 10.0, 14.0], 9.0), 0.22, 0.003, 0.36), 450.0, 1.1, 2.4, 0.15)]},
    Tone {tenths: 8, drive: 2.1, layers: &[layer(notes(Sine, &[-12.0, 0.0, 3.0, 7.0, 10.0, 12.0, 19.0], 1.0), 0.17, 0.002, 0.35), layer(fm(MINOR_7, 2.0, 1.0, 0.04), 0.06, 0.001, 0.1)]},
    Tone {tenths: 9, drive: 1.34, layers: &[layer(fm(MINOR_9, 1.0, 1.4, 0.12), 0.2, 0.001, 0.3)]},
    Tone {tenths: 16, drive: 0.74, layers: &[drifting(layer(notes(Saw, &[-12.0, -5.0, 0.0, 3.0, 10.0], 12.0), 0.4, 0.004, 0.5), Low, 620.0, 3.2, 1.6)]},
    Tone {tenths: 7, drive: 1.24, layers: &[layer(partials(220.0, &[(1.0, 1.0, 0.3), (1.189, 0.9, 0.3), (1.498, 0.9, 0.28), (2.0, 0.6, 0.2), (2.378, 0.5, 0.18), (2.997, 0.45, 0.15), (4.0, 0.25, 0.1)], 0.9), 0.24, 0.001, FOREVER), swept(layer(notes(Saw, MINOR_7, 6.0), 0.12, 0.001, 0.14), 1500.0, 0.9, 1.0, 0.05)]},
    Tone {tenths: 20, drive: 1.2, layers: &[layer(fm(MINOR_9, 1.0, 0.7, 0.6), 0.16, 0.02, 0.8), drifting(layer(notes(Saw, MINOR_7, 10.0), 0.12, 0.1, 0.9), Low, 700.0, 0.8, 0.5)]},
    // synths
    Tone {tenths: 14, drive: 1.54, layers: &[swept(layer(wavering(Square, &[12.0], 6.0, 8.0), 0.45, 0.01, 0.5), 700.0, 1.8, 1.6, 0.2)]},
    Tone {tenths: 7, drive: 1.76, layers: &[swept(layer(notes(Saw, &[12.0], 7.0), 0.6, 0.001, 0.18), 500.0, 1.8, 2.8, 0.07)]},
    Tone {tenths: 5, drive: 1.4, layers: &[swept(layer(notes(Square, &[12.0, 24.0], 5.0), 0.4, 0.001, 0.12), 900.0, 1.4, 2.0, 0.05)]},
    Tone {tenths: 16, drive: 1.77, layers: &[layer(wavering(Triangle, &[12.0], 4.0, 10.0), 0.6, 0.03, 0.8), layer(notes(Sine, &[0.0], 0.0), 0.15, 0.03, 0.8)]},
    Tone {tenths: 14, drive: 1.34, layers: &[drifting(layer(notes(Saw, &[-12.0, 0.0, 7.0], 8.0), 0.4, 0.05, 0.7), Low, 1700.0, 1.0, 0.6)]},
    Tone {tenths: 14, drive: 1.65, layers: &[layer(wavering(Sine, &[24.0], 1.0, 22.0), 0.55, 0.05, FOREVER), through(layer(Source::Noise, 0.25, 0.03, FOREVER), Mid, 880.0, 9.0)]},
    Tone {tenths: 12, drive: 1.06, layers: &[swept(layer(notes(Saw, &[-12.0, -5.0, 0.0], 14.0), 0.4, 0.002, 0.4), 800.0, 1.6, 2.0, 0.15)]},
    Tone {tenths: 12, drive: 2.67, layers: &[through(layer(wavering(Saw, A, 9.0, 14.0), 1.2, 0.03, 0.5), Mid, 820.0, 4.5), through(layer(wavering(Saw, A, 9.0, 14.0), 0.7, 0.03, 0.5), Mid, 1220.0, 5.5), layer(notes(Sine, A, 0.0), 0.12, 0.03, 0.5)]},
    Tone {tenths: 9, drive: 1.53, layers: &[layer(fm(&[0.0, 12.0], 1.5, 2.8, 0.3), 0.35, 0.002, 0.4)]},
    Tone {tenths: 10, drive: 5.37, layers: &[drifting(layer(notes(Saw, &[0.0, 0.1], 20.0), 0.45, 0.002, 0.4), Mid, 1800.0, 6.0, 3.0)]},
    // bells
    Tone {tenths: 45, drive: 1.22, layers: &[layer(partials(220.0, &[(1.0, 1.0, 3.0), (2.71, 0.6, 2.0), (5.15, 0.28, 1.1), (8.2, 0.12, 0.5)], 1.6), 0.4, 0.004, FOREVER)]},
    Tone {tenths: 35, drive: 1.22, layers: &[layer(partials(440.0, &[(1.0, 1.0, 2.25), (2.71, 0.6, 1.5), (5.15, 0.28, 0.8250000000000001), (8.2, 0.12, 0.375)], 2.2), 0.4, 0.003, FOREVER)]},
    Tone {tenths: 50, drive: 1.1, layers: &[layer(partials(110.0, &[(1.0, 1.0, 3.5999999999999996), (2.71, 0.6, 2.4), (5.15, 0.28, 1.32), (8.2, 0.12, 0.6), (12.0, 0.06, 0.36)], 0.9), 0.45, 0.006, FOREVER)]},
    Tone {tenths: 45, drive: 1.18, layers: &[layer(partials(65.0, &[(1.0, 0.8, 3.0), (1.47, 0.6, 2.6), (2.09, 0.7, 2.2), (2.56, 0.5, 1.8), (3.39, 0.45, 1.6), (4.13, 0.4, 1.3), (5.27, 0.3, 1.0), (6.58, 0.22, 0.8), (8.31, 0.15, 0.6)], 1.1), 0.26, 0.02, FOREVER),
        through(layer(Source::Noise, 0.09, 0.15, 0.8), Mid, 1800.0, 0.7)]},
    Tone {tenths: 30, drive: 1.43, layers: &[layer(partials(880.0, &[(1.0, 1.0, 1.4), (1.5, 0.6, 1.1), (2.76, 0.4, 0.7), (5.4, 0.2, 0.3)], 2.0), 0.32, 0.002, FOREVER)]},
    Tone {tenths: 30, drive: 1.57, layers: &[layer(partials(440.0, &[(1.0, 1.0, 1.3), (4.0, 0.22, 0.35), (10.0, 0.07, 0.07)], 3.5), 0.5, 0.001, FOREVER)]},
    Tone {tenths: 35, drive: 1.4, layers: &[layer(partials(2200.0, &[(1.0, 1.0, 1.6), (2.76, 0.45, 0.8), (5.1, 0.15, 0.3)], 5.0), 0.42, 0.001, FOREVER)]},
    Tone {tenths: 35, drive: 1.22, layers: &[layer(partials(220.0, &[(0.5, 0.5, 2.6), (1.0, 0.8, 1.8), (1.19, 0.6, 1.4), (1.5, 0.4, 1.1), (2.0, 0.8, 1.0), (2.74, 0.3, 0.6), (3.76, 0.2, 0.4), (5.4, 0.12, 0.25)], 1.0), 0.28, 0.001, FOREVER)]},
    Tone {tenths: 20, drive: 1.26, layers: &[layer(partials(330.0, &[(1.0, 1.0, 0.8), (2.32, 0.5, 0.5), (4.25, 0.35, 0.25), (6.63, 0.15, 0.12)], 7.0), 0.42, 0.001, FOREVER)]},
    Tone {tenths: 16, drive: 1.37, layers: &[layer(partials(1320.0, &[(1.0, 1.0, 0.45), (6.27, 0.2, 0.08)], 2.0), 0.55, 0.001, FOREVER), through(layer(Source::Noise, 0.15, 0.0, 0.003), High, 4000.0, 0.8)]},
    // world
    Tone {tenths: 20, drive: 1.69, layers: &[layer(wavering(Triangle, &[12.0], 1.0, 16.0), 0.5, 0.09, FOREVER), through(layer(Source::Noise, 0.45, 0.05, FOREVER), Mid, 880.0, 7.0), through(layer(Source::Noise, 0.2, 0.0, 0.06), High, 3000.0, 0.7)]},
    Tone {tenths: 25, drive: 1.05, layers: &[layer(partials(220.0, &[(1.0, 0.7, 1.0), (2.0, 0.6, 0.9), (3.0, 0.55, 0.75), (4.01, 0.5, 0.65), (5.02, 0.45, 0.55), (6.03, 0.4, 0.5), (7.05, 0.38, 0.42), (8.07, 0.3, 0.36), (9.1, 0.25, 0.3), (10.13, 0.2, 0.26), (11.17, 0.16, 0.2), (12.2, 0.12, 0.16)], 1.2), 0.24, 0.002, FOREVER),
        layer(notes(Saw, &[-12.0, -5.0], 10.0), 0.03, 0.4, 1.5)]},
    Tone {tenths: 9, drive: 0.99, layers: &[layer(partials(220.0, &[(1.0, 0.9, 0.28), (2.02, 0.6, 0.2), (3.04, 0.35, 0.13), (4.1, 0.15, 0.08)], 0.5), 0.55, 0.001, FOREVER), through(layer(Source::Noise, 0.5, 0.0, 0.007), Mid, 2200.0, 1.0)]},
    Tone {tenths: 18, drive: 0.94, layers: &[layer(partials(73.0, &[(1.0, 1.0, 0.5), (1.59, 0.5, 0.28), (2.14, 0.35, 0.2), (2.65, 0.2, 0.14), (3.5, 0.12, 0.08)], 0.4), 0.55, 0.002, FOREVER), through(layer(Source::Noise, 0.4, 0.0, 0.03), Low, 700.0, 0.7)]},
    Tone {tenths: 12, drive: 1.32, layers: &[layer(partials(440.0, &[(1.0, 1.0, 0.3), (5.4, 0.16, 0.05), (12.1, 0.06, 0.02)], 1.5), 0.6, 0.001, FOREVER), through(layer(Source::Noise, 0.25, 0.0, 0.006), Mid, 1500.0, 1.5)]},
    Tone {tenths: 8, drive: 1.33, layers: &[layer(wavering(Sine, &[-17.0], 0.0, 60.0), 0.7, 0.004, 0.28), through(layer(Source::Noise, 0.35, 0.0, 0.01), Low, 900.0, 0.8)]},
    Tone {tenths: 35, drive: 1.53, layers: &[drifting(layer(wavering(Saw, &[-24.0], 4.0, 20.0), 0.9, 0.12, FOREVER), Mid, 420.0, 2.6, 1.2), layer(notes(Triangle, &[-24.0], 0.0), 0.4, 0.1, FOREVER)]},
    Tone {tenths: 7, drive: 0.92, layers: &[layer(partials(98.0, &[(1.0, 1.0, 0.22), (2.6, 0.4, 0.07), (4.9, 0.15, 0.04)], 0.6), 0.7, 0.012, FOREVER), layer(fm(&[-7.0], 0.5, 0.9, 0.04), 0.25, 0.001, 0.06)]},
    Tone {tenths: 26, drive: 1.31, layers: &[layer(partials(220.0, &[(1.0, 1.0, 1.0), (2.0, 0.65, 0.8), (2.997, 0.42, 0.6), (4.02, 0.1, 0.2)], 0.8), 0.4, 0.002, FOREVER), through(layer(Source::Noise, 0.25, 0.0, 0.01), Mid, 1200.0, 1.0)]},
    Tone {tenths: 16, drive: 1.23, layers: &[layer(partials(330.0, &[(1.0, 1.0, 0.6), (2.0, 0.6, 0.4), (3.01, 0.4, 0.28), (4.02, 0.3, 0.2), (5.04, 0.25, 0.14), (7.1, 0.15, 0.08)], 0.5), 0.36, 0.001, FOREVER), through(layer(Source::Noise, 0.35, 0.0, 0.005), Mid, 2600.0, 1.0)]},
    // atmosphere
    Tone {tenths: 40, drive: 1.46, layers: &[through(layer(Source::Crackle(16.0), 2.2, 0.0, FOREVER), Mid, 3000.0, 0.8), through(layer(Source::Crackle(3.0), 3.4, 0.0, FOREVER), Mid, 1100.0, 0.9), through(layer(Source::Noise, 0.035, 0.05, FOREVER), High, 2500.0, 0.7)]},
    Tone {tenths: 45, drive: 1.54, layers: &[drifting(layer(Source::Noise, 1.3, 0.9, FOREVER), Mid, 620.0, 3.5, 1.1), drifting(layer(Source::Noise, 0.3, 1.2, FOREVER), Mid, 1900.0, 5.0, 0.7)]},
    Tone {tenths: 45, drive: 1.22, layers: &[through(layer(Source::Crackle(260.0), 1.8, 0.4, FOREVER), Mid, 4200.0, 1.2), through(layer(Source::Noise, 0.12, 0.6, FOREVER), High, 2600.0, 0.7)]},
    Tone {tenths: 50, drive: 1.1, layers: &[drifting(layer(Source::Noise, 1.1, 1.8, FOREVER), Low, 620.0, 0.7, 1.6), drifting(layer(Source::Noise, 0.12, 2.0, FOREVER), High, 2600.0, 0.7, 0.6)]},
    Tone {tenths: 45, drive: 2.37, layers: &[drifting(layer(Source::Crackle(900.0), 3.0, 0.4, FOREVER), Mid, 1100.0, 5.0, 0.6), drifting(layer(Source::Noise, 0.5, 0.6, FOREVER), Mid, 700.0, 3.0, 0.9)]},
    Tone {tenths: 40, drive: 2.65, layers: &[layer(fm(&[50.0, 50.4], 0.0085, 6.0, FOREVER), 0.16, 0.3, FOREVER), through(layer(Source::Noise, 0.03, 0.4, FOREVER), High, 3000.0, 0.7)]},
    Tone {tenths: 50, drive: 0.86, layers: &[drifting(layer(notes(Saw, &[-24.0, -17.0, -12.0], 6.0), 0.4, 1.0, FOREVER), Low, 420.0, 1.6, 1.4), layer(notes(Sine, &[-36.0, -24.0], 3.0), 0.18, 0.9, FOREVER)]},
    Tone {tenths: 8, drive: 1.4, layers: &[layer(fm(&[24.0], 0.5, 1.6, 0.03), 0.6, 0.003, 0.1), layer(partials(1320.0, &[(1.0, 1.0, 0.12)], 6.0), 0.2, 0.02, FOREVER)]},
    Tone {tenths: 50, drive: 1.8, layers: &[drifting(layer(notes(Sine, &[-12.0, -5.0, 2.0, 9.0], 10.0), 0.13, 1.4, FOREVER), Low, 1500.0, 0.7, 0.5), drifting(layer(Source::Noise, 0.5, 1.6, FOREVER), Mid, 420.0, 2.5, 0.8)]},
    Tone {tenths: 35, drive: 1.2, layers: &[drifting(layer(Source::Noise, 1.0, 2.4, FOREVER), Mid, 2200.0, 2.5, 1.5), layer(notes(Saw, &[0.0, 7.0], 20.0), 0.06, 2.4, FOREVER)]}
];
pub const TONE_COUNT: usize = 80;

const OFFSETS: [usize; TONE_COUNT + 1] = {
    let mut offsets = [0; TONE_COUNT + 1];
    let mut index = 0;
    while index < TONE_COUNT {
        offsets[index + 1] = offsets[index] + LIST[index].tenths;
        index += 1;
    }
    offsets
};
/// The frames of all sounds together, one after the other.
pub const TONE_FRAMES: usize = OFFSETS[TONE_COUNT] * FRAMES_PER_TENTH;

/// Where a sound lies among all frames.
pub fn range(index: usize) -> core::ops::Range<usize> {OFFSETS[index] * FRAMES_PER_TENTH..OFFSETS[index + 1] * FRAMES_PER_TENTH}

/// The sine of a phase in cycles, close enough to hear no difference.
#[inline]
pub fn sine(phase: f32) -> f32 {
    let x = phase - libm::floorf(phase) - 0.5;
    let y = 8.0 * x * (2.0 * x.abs() - 1.0);
    y * (0.775 + 0.225 * y.abs())
}

/// Rounds off the jump of a saw.
#[inline]
fn blep(phase: f32, step: f32) -> f32 {
    if phase < step {
        let t = phase / step;
        t + t - t * t - 1.0
    } else if phase > 1.0 - step {
        let t = (phase - 1.0) / step;
        t * t + t + t + 1.0
    } else {
        0.0
    }
}

#[inline]
fn wave(shape: Wave, phase: f32, step: f32) -> f32 {
    match shape {
        Sine => sine(phase),
        Triangle => 1.0 - 4.0 * (phase - 0.5).abs(),
        Saw => 2.0 * phase - 1.0 - blep(phase, step),
        Square => {
            let half = if phase < 0.5 {phase + 0.5} else {phase - 0.5};
            (if phase < 0.5 {1.0} else {-1.0}) + blep(phase, step) - blep(half, step)
        }
    }
}

#[derive(Clone, Copy, Default)]
struct LayerState {
    // two per voice and channel
    phases: [[[f32; 2]; MAX_VOICES]; 2],
    filters: [Svf; 2],
    level: f32
}

/// A sound being rendered.
#[derive(Clone, Copy, Default)]
pub struct Rendering {
    index: usize,
    frame: usize,
    layers: [LayerState; MAX_LAYERS],
    noise: WhiteNoise
}

fn semitones(semitones: f32) -> f32 {libm::exp2f(semitones / 12.0)}

impl Rendering {
    pub fn new(index: usize) -> Self {
        let mut rendering = Self {index, ..Self::default()};
        rendering.noise.reset(0xA110 + index as u32);
        // no two voices begin alike
        for (at, phase) in rendering.layers.iter_mut().flat_map(|layer| layer.phases.iter_mut().flatten().flatten()).enumerate() {
            *phase = at as f32 * 0.618_034 % 1.0;
        }
        rendering
    }

    pub fn index(&self) -> usize {self.index}

    /// Writes up to `count` more frames into the sound's own planes, true when it is complete.
    pub fn advance(&mut self, [left, right]: [&mut [i16]; 2], count: usize) -> bool {
        let Tone {drive, layers, ..} = &TONES[self.index];
        let total = left.len();
        let end = (self.frame + count).min(total);
        while self.frame < end {
            let from = self.frame;
            let to = (from + CONTROL).min(total);
            let mut sums = [[0.0f32; CONTROL]; 2];
            for (layer, state) in layers.iter().zip(self.layers.iter_mut()) {
                Self::render(layer, state, &mut self.noise, from as f32 / TONE_RATE, to as f32 / TONE_RATE, &mut sums);
            }
            for (offset, frame) in (from..to).enumerate() {
                let left_time = (total - frame) as f32 / total as f32;
                // the last quarter fades to silence
                let fade = (left_time * 4.0).min(1.0);
                let gain = fade * fade * (3.0 - 2.0 * fade) * 32_000.0;
                left[frame] = (libm::tanhf(sums[0][offset] * drive) * gain) as i16;
                right[frame] = (libm::tanhf(sums[1][offset] * drive) * gain) as i16;
            }
            self.frame = to;
        }
        self.frame >= total
    }

    fn render(layer: &Layer, state: &mut LayerState, noise: &mut WhiteNoise, time: f32, next: f32, sums: &mut [[f32; CONTROL]; 2]) {
        let envelope = if next < layer.attack {
            let rise = next / layer.attack;
            rise * rise * (3.0 - 2.0 * rise)
        } else {
            libm::expf(-(next - layer.attack) / layer.decay)
        } * layer.level;
        let slope = (envelope - state.level) / CONTROL as f32;
        let mut values = [[0.0f32; CONTROL]; 2];
        match layer.source {
            Source::Notes {wave: shape, notes, spread, vibrato} => {
                let bend = sine(time * 5.0) * vibrato * (time * 2.0).min(1.0) / 100.0;
                for (voice, note) in notes.iter().enumerate() {
                    for channel in 0..2 {
                        for twin in 0..2 {
                            let detune = [[-1.0, 0.45], [1.0, -0.55]][channel][twin] * spread / 100.0;
                            let step = ROOT * semitones(note + bend + detune) / TONE_RATE;
                            let phase = &mut state.phases[channel][voice][twin];
                            if spread == 0.0 {*phase = if time == 0.0 {0.0} else {*phase};}
                            for value in values[channel].iter_mut() {
                                *value += wave(shape, *phase, step) * 0.5;
                                *phase += step;
                                if *phase >= 1.0 {*phase -= 1.0;}
                            }
                        }
                    }
                }
            }
            Source::Fm {notes, ratio, index, fade} => {
                let depth = index * libm::expf(-time / fade) / core::f32::consts::TAU;
                for (voice, note) in notes.iter().enumerate() {
                    for channel in 0..2 {
                        let step = ROOT * semitones(note + [-0.02, 0.02][channel]) / TONE_RATE;
                        let [carrier, modulator] = &mut state.phases[channel][voice];
                        if time == 0.0 {(*carrier, *modulator) = (0.0, 0.0);}
                        for value in values[channel].iter_mut() {
                            *value += sine(*carrier + sine(*modulator) * depth);
                            *carrier = (*carrier + step) % 1.0;
                            *modulator = (*modulator + step * ratio) % 1.0;
                        }
                    }
                }
            }
            Source::Partials {hertz, partials, beat} => for (voice, (ratio, level, decay)) in partials.iter().enumerate() {
                if hertz * ratio > TONE_RATE * 0.45 {continue;}
                let gain = level * libm::expf(-time / decay);
                for channel in 0..2 {
                    // two close partials beat against each other, each side in its own time
                    for twin in 0..2 {
                        let step = (hertz * ratio + [[0.0, beat], [0.1, -beat]][channel][twin]) / TONE_RATE;
                        let phase = &mut state.phases[channel][voice][twin];
                        if time == 0.0 {*phase = 0.0;}
                        let gain = gain * [0.7, 0.3][twin];
                        for value in values[channel].iter_mut() {
                            *value += sine(*phase) * gain;
                            *phase = (*phase + step) % 1.0;
                        }
                    }
                }
            },
            Source::Noise => for value in values.iter_mut().flatten() {*value = noise.next();},
            Source::Crackle(rate) => for value in values.iter_mut().flatten() {
                if (noise.next() + 1.0) * 0.5 < rate / TONE_RATE {*value = noise.next();} else {*value = 1.0e-9;}
            }
        }
        if let Some(Filter {band, hertz, q, sweep, fall, drift}) = layer.filter {
            let octaves = sweep * libm::expf(-time / fall) + drift * sine(time * 0.23 - 0.1);
            let coefficients = SvfCoefficients::new(hertz * libm::exp2f(octaves), q, TONE_RATE);
            for (values, filter) in values.iter_mut().zip(state.filters.iter_mut()) {
                for value in values.iter_mut() {
                    let SvfOutput {low, band: mid, high} = filter.process(*value, &coefficients);
                    *value = match band {Low => low, Mid => mid / q, High => high};
                }
            }
        }
        for (values, sums) in values.iter().zip(sums.iter_mut()) {
            let mut level = state.level;
            for (value, sum) in values.iter().zip(sums.iter_mut()) {
                level += slope;
                *sum += value * level;
            }
        }
        state.level = envelope;
    }
}
