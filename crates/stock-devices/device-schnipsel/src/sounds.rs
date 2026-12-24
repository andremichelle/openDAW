//! The built in drums, each rendered once when a part first needs it.

use dsp::noise::WhiteNoise;
use dsp::svf::{Svf, SvfCoefficients};
use crate::tones::sine;

pub const SOUND_COUNT: usize = 70;
pub const SOUND_RATE: f32 = 48_000.0;
const FRAMES_PER_TENTH: usize = 4_800;
const FADE_FRAMES: usize = 480;

#[derive(Clone, Copy)]
enum Shape {Sine, Triangle, Saw, Square}

#[derive(Clone, Copy)]
struct Tone {
    shape: Shape,
    hertz: f32,
    /// How many times higher it starts, less one, and how fast that falls.
    bend: f32,
    fall: f32,
    /// Seconds to a third.
    decay: f32,
    level: f32
}

#[derive(Clone, Copy)]
enum Band {Low, Mid, High}

/// Filters a noise or all tones together.
#[derive(Clone, Copy)]
struct Filter {
    band: Band,
    hertz: f32,
    q: f32
}

#[derive(Clone, Copy)]
struct Noise {
    filter: Filter,
    attack: f32,
    decay: f32,
    level: f32,
    /// Short bursts before the tail, as hands that do not meet at once.
    bursts: usize
}

struct Recipe {
    tenths: usize,
    drive: f32,
    tones: [Tone; 6],
    tonal: Option<Filter>,
    noises: [Noise; 2]
}

const fn tone(shape: Shape, hertz: f32, bend: f32, fall: f32, decay: f32, level: f32) -> Tone {
    Tone {shape, hertz, bend, fall, decay, level}
}
const NO_TONES: [Tone; 6] = [tone(Shape::Sine, 0.0, 0.0, 1.0, 1.0, 0.0); 6];
const fn tones(list: &[Tone]) -> [Tone; 6] {
    let mut tones = NO_TONES;
    let mut index = 0;
    while index < list.len() {
        tones[index] = list[index];
        index += 1;
    }
    tones
}
const NO_NOISE: Noise = Noise {filter: Filter {band: Band::Low, hertz: 100.0, q: 1.0}, attack: 0.0, decay: 1.0, level: 0.0, bursts: 0};
const fn noises(list: &[Noise]) -> [Noise; 2] {
    let mut noises = [NO_NOISE; 2];
    let mut index = 0;
    while index < list.len() {
        noises[index] = list[index];
        index += 1;
    }
    noises
}
const METAL: [f32; 6] = [2050.0, 3044.0, 3650.0, 5222.0, 5402.0, 8000.0];
const fn metal(ratio: f32, decay: f32, level: f32) -> [Tone; 6] {
    let mut tones = [tone(Shape::Square, 0.0, 0.0, 1.0, decay, level); 6];
    let mut index = 0;
    while index < 6 {
        tones[index].hertz = METAL[index] * ratio;
        index += 1;
    }
    tones
}

use Band::{High, Low, Mid};
use Shape::{Saw, Sine, Square, Triangle};

static RECIPES: [Recipe; SOUND_COUNT] = LIST;
// WASM CONTRACT: the order of the labels in schema.json, ten of a kind
const LIST: [Recipe; SOUND_COUNT] = [
    // kicks
    Recipe {tenths: 6, drive: 1.6, tones: tones(&[tone(Sine, 50.0, 4.0, 28.0, 0.18, 1.0), tone(Sine, 175.0, 3.0, 90.0, 0.012, 0.4)]), tonal: None, noises: noises(&[])},
    Recipe {tenths: 10, drive: 1.3, tones: tones(&[tone(Sine, 42.0, 2.0, 18.0, 0.35, 1.0), tone(Sine, 147.0, 3.0, 90.0, 0.012, 0.4)]), tonal: None, noises: noises(&[])},
    Recipe {tenths: 5, drive: 5.0, tones: tones(&[tone(Sine, 54.0, 6.0, 34.0, 0.14, 1.0), tone(Sine, 189.0, 3.0, 90.0, 0.012, 0.4)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 2500.0, q: 0.7}, attack: 0.0, decay: 0.004, level: 0.4, bursts: 0}])},
    Recipe {tenths: 5, drive: 1.8, tones: tones(&[tone(Sine, 58.0, 5.0, 45.0, 0.1, 1.0), tone(Sine, 203.0, 3.0, 90.0, 0.012, 0.4)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 3500.0, q: 0.7}, attack: 0.0, decay: 0.004, level: 0.3, bursts: 0}])},
    Recipe {tenths: 12, drive: 1.2, tones: tones(&[tone(Sine, 46.0, 1.2, 12.0, 0.5, 1.0), tone(Sine, 161.0, 3.0, 90.0, 0.012, 0.4)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 3000.0, q: 0.7}, attack: 0.0, decay: 0.004, level: 0.05, bursts: 0}])},
    Recipe {tenths: 6, drive: 2.4, tones: tones(&[tone(Sine, 52.0, 3.0, 24.0, 0.17, 1.0), tone(Sine, 182.0, 3.0, 90.0, 0.012, 0.4)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 1800.0, q: 0.7}, attack: 0.0, decay: 0.004, level: 0.5, bursts: 0}, Noise {filter: Filter {band: Low, hertz: 900.0, q: 0.7}, attack: 0.0, decay: 0.03, level: 0.5, bursts: 0}])},
    Recipe {tenths: 4, drive: 2.0, tones: tones(&[tone(Sine, 64.0, 7.0, 60.0, 0.08, 1.0), tone(Sine, 224.0, 3.0, 90.0, 0.012, 0.4)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 4000.0, q: 0.7}, attack: 0.0, decay: 0.004, level: 0.5, bursts: 0}])},
    Recipe {tenths: 7, drive: 1.5, tones: tones(&[tone(Sine, 48.0, 4.0, 22.0, 0.2, 1.0), tone(Sine, 168.0, 3.0, 90.0, 0.012, 0.4)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 2000.0, q: 0.7}, attack: 0.0, decay: 0.004, level: 0.12, bursts: 0}, Noise {filter: Filter {band: Mid, hertz: 350.0, q: 0.8}, attack: 0.0, decay: 0.05, level: 0.7, bursts: 0}])},
    Recipe {tenths: 6, drive: 3.2, tones: tones(&[tone(Sine, 60.0, 2.4, 30.0, 0.16, 1.0), tone(Sine, 210.0, 3.0, 90.0, 0.012, 0.4)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 5000.0, q: 0.7}, attack: 0.0, decay: 0.004, level: 0.7, bursts: 0}])},
    Recipe {tenths: 9, drive: 2.6, tones: tones(&[tone(Sine, 45.0, 8.0, 40.0, 0.28, 1.0), tone(Sine, 157.5, 3.0, 90.0, 0.012, 0.4)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 3000.0, q: 0.7}, attack: 0.0, decay: 0.004, level: 0.25, bursts: 0}])},
    // snares
    Recipe {tenths: 5, drive: 1.3, tones: tones(&[tone(Triangle, 185.0, 0.6, 60.0, 0.06, 0.7), tone(Sine, 329.3, 0.4, 60.0, 0.041999999999999996, 0.35)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 1800.0, q: 0.7}, attack: 0.0, decay: 0.09, level: 0.6, bursts: 0}])},
    Recipe {tenths: 5, drive: 1.6, tones: tones(&[tone(Triangle, 160.0, 0.6, 60.0, 0.04, 0.7), tone(Sine, 284.8, 0.4, 60.0, 0.027999999999999997, 0.35)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: Mid, hertz: 3200.0, q: 0.6}, attack: 0.0, decay: 0.12, level: 1.0, bursts: 0}])},
    Recipe {tenths: 4, drive: 1.5, tones: tones(&[tone(Triangle, 210.0, 0.6, 60.0, 0.05, 0.7), tone(Sine, 373.8, 0.4, 60.0, 0.034999999999999996, 0.35)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 2500.0, q: 0.7}, attack: 0.0, decay: 0.05, level: 0.7, bursts: 0}])},
    Recipe {tenths: 6, drive: 1.8, tones: tones(&[tone(Triangle, 170.0, 0.6, 60.0, 0.09, 0.7), tone(Sine, 302.6, 0.4, 60.0, 0.063, 0.35)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 1400.0, q: 0.7}, attack: 0.0, decay: 0.14, level: 0.7, bursts: 0}])},
    Recipe {tenths: 4, drive: 1.3, tones: tones(&[tone(Triangle, 240.0, 0.6, 60.0, 0.03, 0.7), tone(Sine, 427.2, 0.4, 60.0, 0.020999999999999998, 0.35)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 4000.0, q: 0.7}, attack: 0.0, decay: 0.07, level: 0.8, bursts: 0}])},
    Recipe {tenths: 7, drive: 1.2, tones: tones(&[tone(Triangle, 150.0, 0.6, 60.0, 0.08, 0.7), tone(Sine, 267.0, 0.4, 60.0, 0.055999999999999994, 0.35)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 1100.0, q: 0.7}, attack: 0.0, decay: 0.18, level: 0.7, bursts: 0}])},
    Recipe {tenths: 3, drive: 1.8, tones: tones(&[tone(Triangle, 280.0, 0.6, 60.0, 0.03, 0.7), tone(Sine, 498.40000000000003, 0.4, 60.0, 0.020999999999999998, 0.35)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 3000.0, q: 0.7}, attack: 0.0, decay: 0.035, level: 0.7, bursts: 0}])},
    Recipe {tenths: 5, drive: 1.4, tones: tones(&[tone(Triangle, 195.0, 0.6, 60.0, 0.12, 0.7), tone(Sine, 347.1, 0.4, 60.0, 0.08399999999999999, 0.35)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 2200.0, q: 0.7}, attack: 0.0, decay: 0.08, level: 0.4, bursts: 0}])},
    Recipe {tenths: 5, drive: 3.0, tones: tones(&[tone(Triangle, 175.0, 0.6, 60.0, 0.05, 0.7), tone(Sine, 311.5, 0.4, 60.0, 0.034999999999999996, 0.35)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: Mid, hertz: 1700.0, q: 1.2}, attack: 0.0, decay: 0.1, level: 1.6, bursts: 0}])},
    Recipe {tenths: 4, drive: 1.2, tones: tones(&[tone(Triangle, 330.0, 0.6, 60.0, 0.02, 0.7), tone(Sine, 587.4, 0.4, 60.0, 0.013999999999999999, 0.35)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 5000.0, q: 0.7}, attack: 0.0, decay: 0.09, level: 0.5, bursts: 0}])},
    // toms
    Recipe {tenths: 6, drive: 1.3, tones: tones(&[tone(Sine, 110.0, 0.8, 22.0, 0.16, 1.0), tone(Triangle, 165.0, 0.8, 22.0, 0.064, 0.2)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: Low, hertz: 900.0, q: 0.7}, attack: 0.0, decay: 0.03, level: 0.3, bursts: 0}])},
    Recipe {tenths: 6, drive: 1.3, tones: tones(&[tone(Sine, 146.0, 0.8, 24.0, 0.14, 1.0), tone(Triangle, 219.0, 0.8, 24.0, 0.05600000000000001, 0.2)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: Low, hertz: 900.0, q: 0.7}, attack: 0.0, decay: 0.03, level: 0.3, bursts: 0}])},
    Recipe {tenths: 5, drive: 1.3, tones: tones(&[tone(Sine, 196.0, 0.8, 26.0, 0.12, 1.0), tone(Triangle, 294.0, 0.8, 26.0, 0.048, 0.2)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: Low, hertz: 900.0, q: 0.7}, attack: 0.0, decay: 0.03, level: 0.25, bursts: 0}])},
    Recipe {tenths: 8, drive: 1.3, tones: tones(&[tone(Sine, 82.0, 0.7, 18.0, 0.24, 1.0), tone(Triangle, 123.0, 0.7, 18.0, 0.096, 0.2)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: Low, hertz: 900.0, q: 0.7}, attack: 0.0, decay: 0.03, level: 0.3, bursts: 0}])},
    Recipe {tenths: 9, drive: 1.3, tones: tones(&[tone(Sine, 65.0, 0.8, 16.0, 0.3, 1.0), tone(Triangle, 97.5, 0.8, 16.0, 0.12, 0.2)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: Low, hertz: 900.0, q: 0.7}, attack: 0.0, decay: 0.03, level: 0.2, bursts: 0}])},
    Recipe {tenths: 5, drive: 1.3, tones: tones(&[tone(Sine, 130.0, 2.2, 14.0, 0.13, 1.0), tone(Triangle, 195.0, 2.2, 14.0, 0.052000000000000005, 0.2)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: Low, hertz: 900.0, q: 0.7}, attack: 0.0, decay: 0.03, level: 0.05, bursts: 0}])},
    Recipe {tenths: 5, drive: 1.3, tones: tones(&[tone(Sine, 175.0, 2.2, 14.0, 0.12, 1.0), tone(Triangle, 262.5, 2.2, 14.0, 0.048, 0.2)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: Low, hertz: 900.0, q: 0.7}, attack: 0.0, decay: 0.03, level: 0.05, bursts: 0}])},
    Recipe {tenths: 6, drive: 1.3, tones: tones(&[tone(Sine, 98.0, 3.0, 30.0, 0.15, 1.0), tone(Triangle, 147.0, 3.0, 30.0, 0.06, 0.2)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: Low, hertz: 900.0, q: 0.7}, attack: 0.0, decay: 0.03, level: 0.6, bursts: 0}])},
    Recipe {tenths: 4, drive: 1.3, tones: tones(&[tone(Sine, 262.0, 0.5, 40.0, 0.08, 1.0), tone(Triangle, 393.0, 0.5, 40.0, 0.032, 0.2)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: Low, hertz: 900.0, q: 0.7}, attack: 0.0, decay: 0.03, level: 0.4, bursts: 0}])},
    Recipe {tenths: 8, drive: 1.3, tones: tones(&[tone(Sine, 73.0, 0.25, 10.0, 0.26, 1.0), tone(Triangle, 109.5, 0.25, 10.0, 0.10400000000000001, 0.2)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: Low, hertz: 900.0, q: 0.7}, attack: 0.0, decay: 0.03, level: 0.15, bursts: 0}])},
    // claps and snaps
    Recipe {tenths: 5, drive: 1.5, tones: NO_TONES, tonal: None, noises: noises(&[Noise {filter: Filter {band: Mid, hertz: 1250.0, q: 1.6}, attack: 0.0, decay: 0.08, level: 1.6, bursts: 3}])},
    Recipe {tenths: 5, drive: 1.4, tones: NO_TONES, tonal: None, noises: noises(&[Noise {filter: Filter {band: Mid, hertz: 1700.0, q: 1.2}, attack: 0.0, decay: 0.11, level: 1.3, bursts: 4}])},
    Recipe {tenths: 3, drive: 1.6, tones: NO_TONES, tonal: None, noises: noises(&[Noise {filter: Filter {band: Mid, hertz: 1500.0, q: 2.0}, attack: 0.0, decay: 0.035, level: 2.0, bursts: 2}])},
    Recipe {tenths: 8, drive: 1.3, tones: NO_TONES, tonal: None, noises: noises(&[Noise {filter: Filter {band: Mid, hertz: 1100.0, q: 1.1}, attack: 0.0, decay: 0.17, level: 1.3, bursts: 4}])},
    Recipe {tenths: 4, drive: 1.5, tones: NO_TONES, tonal: None, noises: noises(&[Noise {filter: Filter {band: Mid, hertz: 2300.0, q: 1.4}, attack: 0.0, decay: 0.06, level: 1.5, bursts: 3}])},
    Recipe {tenths: 6, drive: 1.8, tones: NO_TONES, tonal: None, noises: noises(&[Noise {filter: Filter {band: Mid, hertz: 900.0, q: 1.8}, attack: 0.0, decay: 0.1, level: 1.9, bursts: 5}])},
    Recipe {tenths: 2, drive: 1.3, tones: NO_TONES, tonal: None, noises: noises(&[Noise {filter: Filter {band: Mid, hertz: 2100.0, q: 2.6}, attack: 0.0, decay: 0.022, level: 2.4, bursts: 1}])},
    Recipe {tenths: 2, drive: 1.3, tones: NO_TONES, tonal: None, noises: noises(&[Noise {filter: Filter {band: Mid, hertz: 2700.0, q: 3.2}, attack: 0.0, decay: 0.016, level: 2.8, bursts: 1}])},
    Recipe {tenths: 2, drive: 1.3, tones: NO_TONES, tonal: None, noises: noises(&[Noise {filter: Filter {band: Mid, hertz: 1600.0, q: 2.2}, attack: 0.0, decay: 0.03, level: 2.2, bursts: 1}])},
    Recipe {tenths: 3, drive: 1.3, tones: NO_TONES, tonal: None, noises: noises(&[Noise {filter: Filter {band: Mid, hertz: 3300.0, q: 1.4}, attack: 0.0, decay: 0.045, level: 1.6, bursts: 1}])},
    // hats
    Recipe {tenths: 2, drive: 1.2, tones: metal(1.0, 0.03, 0.35), tonal: Some(Filter {band: High, hertz: 7000.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 8000.0, q: 0.8}, attack: 0.0, decay: 0.02, level: 0.35, bursts: 0}])},
    Recipe {tenths: 1, drive: 1.2, tones: metal(1.0, 0.014, 0.4), tonal: Some(Filter {band: High, hertz: 7000.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 8000.0, q: 0.8}, attack: 0.0, decay: 0.012, level: 0.5, bursts: 0}])},
    Recipe {tenths: 2, drive: 1.2, tones: metal(1.2, 0.045, 0.25), tonal: Some(Filter {band: High, hertz: 8000.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 9000.0, q: 0.8}, attack: 0.0, decay: 0.05, level: 0.35, bursts: 0}])},
    Recipe {tenths: 2, drive: 1.2, tones: metal(0.85, 0.025, 0.5), tonal: Some(Filter {band: High, hertz: 6000.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 7000.0, q: 0.8}, attack: 0.0, decay: 0.02, level: 0.1, bursts: 0}])},
    Recipe {tenths: 2, drive: 1.2, tones: metal(1.0, 0.02, 0.05), tonal: Some(Filter {band: High, hertz: 9000.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 10000.0, q: 0.8}, attack: 0.0, decay: 0.04, level: 0.9, bursts: 0}])},
    Recipe {tenths: 9, drive: 1.2, tones: metal(1.0, 0.22, 0.35), tonal: Some(Filter {band: High, hertz: 7000.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 8000.0, q: 0.8}, attack: 0.0, decay: 0.18, level: 0.3, bursts: 0}])},
    Recipe {tenths: 6, drive: 1.2, tones: metal(1.0, 0.12, 0.35), tonal: Some(Filter {band: High, hertz: 8000.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 9000.0, q: 0.8}, attack: 0.0, decay: 0.1, level: 0.35, bursts: 0}])},
    Recipe {tenths: 12, drive: 1.2, tones: metal(0.9, 0.35, 0.3), tonal: Some(Filter {band: High, hertz: 6500.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 7500.0, q: 0.8}, attack: 0.0, decay: 0.3, level: 0.2, bursts: 0}])},
    Recipe {tenths: 7, drive: 1.2, tones: metal(1.0, 0.1, 0.1), tonal: Some(Filter {band: High, hertz: 7500.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 8500.0, q: 0.8}, attack: 0.0, decay: 0.16, level: 0.7, bursts: 0}])},
    Recipe {tenths: 9, drive: 1.2, tones: metal(1.15, 0.26, 0.42), tonal: Some(Filter {band: High, hertz: 5500.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 6500.0, q: 0.8}, attack: 0.0, decay: 0.12, level: 0.12, bursts: 0}])},
    // cymbals
    Recipe {tenths: 15, drive: 1.2, tones: metal(1.0, 0.45, 0.2), tonal: Some(Filter {band: High, hertz: 4500.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 5500.0, q: 0.8}, attack: 0.0, decay: 0.4, level: 0.5, bursts: 0}])},
    Recipe {tenths: 18, drive: 1.2, tones: metal(0.8, 0.55, 0.2), tonal: Some(Filter {band: High, hertz: 3500.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 4500.0, q: 0.8}, attack: 0.0, decay: 0.5, level: 0.6, bursts: 0}])},
    Recipe {tenths: 12, drive: 1.2, tones: metal(1.3, 0.3, 0.25), tonal: Some(Filter {band: High, hertz: 6000.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 7000.0, q: 0.8}, attack: 0.0, decay: 0.3, level: 0.5, bursts: 0}])},
    Recipe {tenths: 13, drive: 1.8, tones: metal(0.62, 0.32, 0.4), tonal: Some(Filter {band: High, hertz: 2800.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 3800.0, q: 0.8}, attack: 0.0, decay: 0.22, level: 0.5, bursts: 0}])},
    Recipe {tenths: 14, drive: 1.2, tones: metal(1.1, 0.42, 0.3), tonal: Some(Filter {band: High, hertz: 5200.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 6200.0, q: 0.8}, attack: 0.0, decay: 0.05, level: 0.3, bursts: 0}])},
    Recipe {tenths: 16, drive: 1.2, tones: metal(0.94, 0.55, 0.24), tonal: Some(Filter {band: High, hertz: 4200.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 5200.0, q: 0.8}, attack: 0.0, decay: 0.04, level: 0.2, bursts: 0}])},
    Recipe {tenths: 12, drive: 1.2, tones: tones(&[tone(Square, 845.0, 0.0, 1.0, 0.3, 0.3), tone(Square, 1290.0, 0.0, 1.0, 0.32, 0.3), tone(Square, 2110.0, 0.0, 1.0, 0.25, 0.2), tone(Square, 3370.0, 0.0, 1.0, 0.2, 0.2)]), tonal: Some(Filter {band: High, hertz: 2200.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 6000.0, q: 0.8}, attack: 0.0, decay: 0.1, level: 0.15, bursts: 0}])},
    Recipe {tenths: 7, drive: 1.2, tones: metal(1.4, 0.12, 0.2), tonal: Some(Filter {band: High, hertz: 5500.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 6500.0, q: 0.8}, attack: 0.0, decay: 0.14, level: 0.6, bursts: 0}])},
    Recipe {tenths: 16, drive: 1.2, tones: metal(1.0, 0.2, 0.1), tonal: Some(Filter {band: High, hertz: 7500.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 8500.0, q: 0.8}, attack: 0.0, decay: 0.5, level: 0.45, bursts: 0}])},
    Recipe {tenths: 12, drive: 1.2, tones: NO_TONES, tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 5000.0, q: 0.7}, attack: 1.0, decay: 0.02, level: 1.0, bursts: 0}])},
    // percussion
    Recipe {tenths: 2, drive: 1.4, tones: tones(&[tone(Triangle, 1720.0, 0.1, 200.0, 0.012, 0.8), tone(Triangle, 480.0, 0.2, 100.0, 0.016, 0.7)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 3000.0, q: 0.7}, attack: 0.0, decay: 0.004, level: 0.4, bursts: 0}])},
    Recipe {tenths: 5, drive: 1.3, tones: tones(&[tone(Square, 540.0, 0.0, 1.0, 0.09, 0.5), tone(Square, 800.0, 0.0, 1.0, 0.09, 0.5)]), tonal: Some(Filter {band: Mid, hertz: 900.0, q: 1.0}), noises: noises(&[])},
    Recipe {tenths: 4, drive: 1.1, tones: tones(&[tone(Sine, 230.0, 0.25, 60.0, 0.09, 1.0), tone(Sine, 469.2, 0.2, 60.0, 0.0315, 0.25)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: Mid, hertz: 1610.0, q: 1.0}, attack: 0.0, decay: 0.006, level: 0.6, bursts: 0}])},
    Recipe {tenths: 5, drive: 1.1, tones: tones(&[tone(Sine, 165.0, 0.25, 60.0, 0.13, 1.0), tone(Sine, 336.6, 0.2, 60.0, 0.0455, 0.25)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: Mid, hertz: 1155.0, q: 1.0}, attack: 0.0, decay: 0.006, level: 0.5, bursts: 0}])},
    Recipe {tenths: 3, drive: 1.1, tones: tones(&[tone(Sine, 390.0, 0.3, 60.0, 0.05, 1.0), tone(Sine, 795.6, 0.24, 60.0, 0.017499999999999998, 0.25)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: Mid, hertz: 2730.0, q: 1.0}, attack: 0.0, decay: 0.006, level: 0.8, bursts: 0}])},
    Recipe {tenths: 2, drive: 1.0, tones: NO_TONES, tonal: None, noises: noises(&[Noise {filter: Filter {band: High, hertz: 6500.0, q: 1.0}, attack: 0.025, decay: 0.03, level: 1.2, bursts: 0}])},
    Recipe {tenths: 4, drive: 1.2, tones: metal(1.7, 0.06, 0.15), tonal: Some(Filter {band: High, hertz: 6500.0, q: 0.8}), noises: noises(&[Noise {filter: Filter {band: High, hertz: 7500.0, q: 0.8}, attack: 0.0, decay: 0.07, level: 0.8, bursts: 0}])},
    Recipe {tenths: 2, drive: 1.2, tones: tones(&[tone(Sine, 2490.0, 0.0, 1.0, 0.025, 0.9), tone(Sine, 5100.0, 0.0, 1.0, 0.006, 0.2)]), tonal: None, noises: noises(&[])},
    Recipe {tenths: 2, drive: 1.3, tones: tones(&[tone(Sine, 810.0, 0.15, 150.0, 0.022, 0.9), tone(Triangle, 1290.0, 0.1, 150.0, 0.014, 0.4)]), tonal: None, noises: noises(&[Noise {filter: Filter {band: Mid, hertz: 1800.0, q: 1.0}, attack: 0.0, decay: 0.004, level: 0.5, bursts: 0}])},
    Recipe {tenths: 4, drive: 1.4, tones: tones(&[tone(Saw, 90.0, 24.0, 22.0, 0.09, 0.8)]), tonal: Some(Filter {band: Low, hertz: 5200.0, q: 0.8}), noises: noises(&[])}
];

const OFFSETS: [usize; SOUND_COUNT + 1] = {
    let mut offsets = [0; SOUND_COUNT + 1];
    let mut index = 0;
    while index < SOUND_COUNT {
        offsets[index + 1] = offsets[index] + LIST[index].tenths;
        index += 1;
    }
    offsets
};
/// The frames of all drums together, one after the other.
pub const SOUND_FRAMES: usize = OFFSETS[SOUND_COUNT] * FRAMES_PER_TENTH;

/// Where a drum lies among all frames.
pub fn range(index: usize) -> core::ops::Range<usize> {OFFSETS[index] * FRAMES_PER_TENTH..OFFSETS[index + 1] * FRAMES_PER_TENTH}

fn wave(shape: Shape, phase: f32) -> f32 {
    match shape {
        Sine => sine(phase),
        Triangle => 1.0 - 4.0 * (phase - 0.5).abs(),
        Saw => 1.0 - 2.0 * phase,
        Square => if phase < 0.5 {0.7} else {-0.7}
    }
}

struct Pass {
    band: Band,
    coefficients: SvfCoefficients,
    filter: Svf
}

impl Pass {
    fn new(Filter {band, hertz, q}: Filter) -> Self {Self {band, coefficients: SvfCoefficients::new(hertz, q, SOUND_RATE), filter: Svf::default()}}

    fn process(&mut self, input: f32) -> f32 {
        let output = self.filter.process(input, &self.coefficients);
        match self.band {
            Low => output.low,
            Mid => output.band,
            High => output.high
        }
    }
}

/// Writes sound `index`, `output` is as long as its [`range`].
pub fn render(index: usize, output: &mut [i16]) {
    let Recipe {drive, tones, tonal, noises, ..} = &RECIPES[index];
    let frames = output.len();
    let mut phases = [0.0f32; 6];
    let mut levels = tones.map(|tone| tone.level);
    let mut bends = tones.map(|tone| tone.bend);
    let decays = tones.map(|tone| libm::expf(-1.0 / (tone.decay * SOUND_RATE)));
    let falls = tones.map(|tone| libm::expf(-tone.fall / SOUND_RATE));
    let sounding = tones.iter().filter(|tone| tone.level > 0.0).count();
    let mut body = tonal.map(Pass::new);
    let mut hiss = WhiteNoise::default();
    hiss.reset(0x5EED + index as u32);
    let mut airs = noises.map(|noise| Pass::new(noise.filter));
    for (frame, output) in output.iter_mut().enumerate() {
        let time = frame as f32 / SOUND_RATE;
        let mut sum = 0.0;
        for voice in 0..sounding {
            let Tone {shape, hertz, ..} = tones[voice];
            sum += wave(shape, phases[voice]) * levels[voice];
            phases[voice] = (phases[voice] + hertz * (1.0 + bends[voice]) / SOUND_RATE) % 1.0;
            levels[voice] *= decays[voice];
            bends[voice] *= falls[voice];
        }
        if let Some(body) = &mut body {sum = body.process(sum);}
        let white = hiss.next();
        for (noise, air) in noises.iter().zip(airs.iter_mut()).filter(|(noise, _)| noise.level > 0.0) {
            const BURST: f32 = 0.011;
            let tail = noise.bursts as f32 * BURST;
            let envelope = if time < tail {libm::expf(-(time % BURST) / 0.003)}
                else if time < tail + noise.attack {(time - tail) / noise.attack}
                else {libm::expf(-(time - tail - noise.attack) / noise.decay)};
            sum += air.process(white) * envelope * noise.level;
        }
        let fade = ((frames - frame) as f32 / FADE_FRAMES as f32).min(1.0);
        *output = (libm::tanhf(sum * drive) * fade * 32_000.0) as i16;
    }
}
