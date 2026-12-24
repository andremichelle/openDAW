//! The built in sounds, each rendered once when a part first needs it.

use core::f32::consts::TAU;
use dsp::noise::WhiteNoise;
use dsp::svf::{Svf, SvfCoefficients};

pub const SOUND_COUNT: usize = 20;
pub const SOUND_RATE: f32 = 48_000.0;
pub const SOUND_FRAMES: usize = 48_000;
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

/// Filters the noise, or the tones when `tonal`.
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
    seconds: f32,
    drive: f32,
    tones: &'static [Tone],
    tonal: Option<Filter>,
    noises: &'static [Noise]
}

const fn tone(shape: Shape, hertz: f32, bend: f32, fall: f32, decay: f32, level: f32) -> Tone {
    Tone {shape, hertz, bend, fall, decay, level}
}
const fn noise(band: Band, hertz: f32, q: f32, decay: f32, level: f32) -> Noise {
    Noise {filter: Filter {band, hertz, q}, attack: 0.0, decay, level, bursts: 0}
}
const METAL: [f32; 6] = [2050.0, 3044.0, 3650.0, 5222.0, 5402.0, 8000.0];
const fn metal(decay: f32, level: f32) -> [Tone; 6] {
    let mut tones = [tone(Shape::Square, 0.0, 0.0, 1.0, decay, level); 6];
    let mut index = 0;
    while index < 6 {
        tones[index].hertz = METAL[index];
        index += 1;
    }
    tones
}
static CLOSED: [Tone; 6] = metal(0.03, 0.35);
static OPEN: [Tone; 6] = metal(0.22, 0.35);
static CRASH: [Tone; 6] = metal(0.45, 0.2);
const BRIGHT: Option<Filter> = Some(Filter {band: Band::High, hertz: 7000.0, q: 0.8});

use Band::{High, Low, Mid};
use Shape::{Saw, Sine, Square, Triangle};

static RECIPES: [Recipe; SOUND_COUNT] = [
    // kick, snare, clap, rim, tom
    Recipe {seconds: 0.6, drive: 1.6, tones: &[tone(Sine, 50.0, 4.0, 28.0, 0.18, 1.0), tone(Sine, 180.0, 3.0, 90.0, 0.012, 0.5)], tonal: None, noises: &[]},
    Recipe {seconds: 0.45, drive: 1.3, tones: &[tone(Triangle, 185.0, 0.6, 60.0, 0.06, 0.7), tone(Sine, 330.0, 0.4, 60.0, 0.04, 0.35)], tonal: None,
        noises: &[noise(High, 1800.0, 0.7, 0.09, 0.6)]},
    Recipe {seconds: 0.5, drive: 1.5, tones: &[], tonal: None,
        noises: &[Noise {filter: Filter {band: Mid, hertz: 1250.0, q: 1.6}, attack: 0.0, decay: 0.08, level: 1.6, bursts: 3}]},
    Recipe {seconds: 0.12, drive: 1.4, tones: &[tone(Triangle, 1720.0, 0.1, 200.0, 0.012, 0.8), tone(Triangle, 480.0, 0.2, 100.0, 0.016, 0.7)], tonal: None,
        noises: &[noise(High, 3000.0, 0.7, 0.004, 0.4)]},
    Recipe {seconds: 0.6, drive: 1.2, tones: &[tone(Sine, 110.0, 0.8, 22.0, 0.16, 1.0)], tonal: None, noises: &[noise(Low, 900.0, 0.7, 0.03, 0.3)]},
    // shaker, bass, stab, closed hat, open hat
    Recipe {seconds: 0.2, drive: 1.0, tones: &[], tonal: None,
        noises: &[Noise {filter: Filter {band: Band::High, hertz: 6500.0, q: 1.0}, attack: 0.025, decay: 0.03, level: 1.2, bursts: 0}]},
    Recipe {seconds: 0.8, drive: 1.6, tones: &[tone(Saw, 55.0, 0.0, 1.0, 0.35, 0.5), tone(Sine, 55.0, 0.0, 1.0, 0.4, 0.6), tone(Square, 55.2, 0.0, 1.0, 0.1, 0.25)],
        tonal: Some(Filter {band: Low, hertz: 620.0, q: 1.4}), noises: &[]},
    Recipe {seconds: 0.9, drive: 1.2, tones: &[tone(Saw, 220.0, 0.0, 1.0, 0.2, 0.3), tone(Saw, 261.63, 0.0, 1.0, 0.2, 0.3), tone(Saw, 329.63, 0.0, 1.0, 0.2, 0.3),
        tone(Saw, 392.0, 0.0, 1.0, 0.2, 0.3)], tonal: Some(Filter {band: Low, hertz: 2200.0, q: 1.1}), noises: &[]},
    Recipe {seconds: 0.15, drive: 1.2, tones: &CLOSED, tonal: BRIGHT, noises: &[noise(High, 8000.0, 0.8, 0.02, 0.35)]},
    Recipe {seconds: 0.9, drive: 1.2, tones: &OPEN, tonal: BRIGHT, noises: &[noise(High, 8000.0, 0.8, 0.18, 0.3)]},
    // deep kick, hard kick, noise snare, snap, cowbell
    Recipe {seconds: 1.0, drive: 1.3, tones: &[tone(Sine, 42.0, 2.0, 18.0, 0.35, 1.0)], tonal: None, noises: &[]},
    Recipe {seconds: 0.45, drive: 5.0, tones: &[tone(Sine, 54.0, 6.0, 34.0, 0.14, 1.0)], tonal: None, noises: &[noise(High, 2500.0, 0.7, 0.006, 0.4)]},
    Recipe {seconds: 0.5, drive: 1.6, tones: &[tone(Triangle, 160.0, 1.0, 50.0, 0.04, 0.5)], tonal: None, noises: &[noise(Mid, 3200.0, 0.6, 0.12, 1.0)]},
    Recipe {seconds: 0.2, drive: 1.3, tones: &[], tonal: None,
        noises: &[Noise {filter: Filter {band: Mid, hertz: 2100.0, q: 2.6}, attack: 0.0, decay: 0.022, level: 2.4, bursts: 1}]},
    Recipe {seconds: 0.5, drive: 1.3, tones: &[tone(Square, 540.0, 0.0, 1.0, 0.09, 0.5), tone(Square, 800.0, 0.0, 1.0, 0.09, 0.5)],
        tonal: Some(Filter {band: Mid, hertz: 900.0, q: 1.0}), noises: &[]},
    // conga, crash, pluck, voice, zap
    Recipe {seconds: 0.4, drive: 1.1, tones: &[tone(Sine, 230.0, 0.25, 60.0, 0.09, 1.0), tone(Sine, 470.0, 0.2, 60.0, 0.03, 0.25)], tonal: None,
        noises: &[noise(Mid, 1600.0, 1.0, 0.006, 0.6)]},
    Recipe {seconds: 1.0, drive: 1.1, tones: &CRASH, tonal: Some(Filter {band: Band::High, hertz: 4500.0, q: 0.7}), noises: &[noise(High, 5000.0, 0.7, 0.4, 0.5)]},
    Recipe {seconds: 0.7, drive: 1.1, tones: &[tone(Triangle, 440.0, 0.0, 1.0, 0.16, 0.7), tone(Saw, 441.5, 0.0, 1.0, 0.06, 0.4)],
        tonal: Some(Filter {band: Low, hertz: 3200.0, q: 1.0}), noises: &[]},
    Recipe {seconds: 0.9, drive: 2.0, tones: &[tone(Saw, 196.0, 0.03, 8.0, 0.35, 0.9), tone(Saw, 197.3, 0.03, 8.0, 0.35, 0.9)],
        tonal: Some(Filter {band: Mid, hertz: 850.0, q: 4.0}), noises: &[noise(High, 6000.0, 0.7, 0.03, 0.05)]},
    Recipe {seconds: 0.35, drive: 1.4, tones: &[tone(Saw, 90.0, 24.0, 22.0, 0.09, 0.8)], tonal: Some(Filter {band: Low, hertz: 5200.0, q: 0.8}), noises: &[]}
];

fn wave(shape: Shape, phase: f32) -> f32 {
    match shape {
        Sine => libm::sinf(phase * TAU),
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

/// Writes sound `index` and returns its frames.
pub fn render(index: usize, output: &mut [i16]) -> usize {
    let Recipe {seconds, drive, tones, tonal, noises} = &RECIPES[index];
    let frames = ((seconds * SOUND_RATE) as usize).min(output.len());
    output.fill(0);
    let mut phases = [0.0f32; 6];
    let mut body = tonal.map(Pass::new);
    let mut hiss = WhiteNoise::default();
    hiss.reset(0x5EED + index as u32);
    let mut airs: [Option<Pass>; 2] = core::array::from_fn(|index| noises.get(index).map(|noise| Pass::new(noise.filter)));
    for (frame, output) in output[..frames].iter_mut().enumerate() {
        let time = frame as f32 / SOUND_RATE;
        let mut sum = 0.0;
        for (tone, phase) in tones.iter().zip(phases.iter_mut()) {
            sum += wave(tone.shape, *phase) * libm::expf(-time / tone.decay) * tone.level;
            *phase += tone.hertz * (1.0 + tone.bend * libm::expf(-time * tone.fall)) / SOUND_RATE;
            *phase -= libm::floorf(*phase);
        }
        if let Some(body) = &mut body {sum = body.process(sum);}
        let white = hiss.next();
        for (noise, air) in noises.iter().zip(airs.iter_mut().flatten()) {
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
    frames
}
