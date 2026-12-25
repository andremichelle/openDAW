//! One throat: folds, a mouth that shapes the vowels and a tongue that lifts a single harmonic out of the tone.

use core::f32::consts::TAU;
use dsp::noise::WhiteNoise;
use dsp::svf::{Svf, SvfCoefficients};
use dsp::vocal_folds::VocalFolds;

/// The mouth moves once in this many samples.
pub const CONTROL: usize = 32;

/// The three lowest resonances of a mouth in Hz and how loud the second and the third are.
type Vowel = [f32; 5];

// u, o, a, e, i. WASM CONTRACT: the order of ObertongesangSky.ts
const VOWELS: [Vowel; 5] = [
    [310.0, 680.0, 2350.0, 0.35, 0.06], [430.0, 800.0, 2500.0, 0.6, 0.12], [690.0, 1130.0, 2550.0, 0.75, 0.25],
    [430.0, 1850.0, 2550.0, 0.55, 0.35], [285.0, 2200.0, 2950.0, 0.45, 0.4]
];
/// Lips shut, the tone goes through the nose.
const HUM: Vowel = [240.0, 950.0, 2200.0, 0.08, 0.03];

fn vowel_at(place: f32, open: f32) -> Vowel {
    let at = place.clamp(0.0, 1.0) * (VOWELS.len() - 1) as f32;
    let index = (at as usize).min(VOWELS.len() - 2);
    let part = at - index as f32;
    core::array::from_fn(|field| {
        let vowel = VOWELS[index][field] + (VOWELS[index + 1][field] - VOWELS[index][field]) * part;
        HUM[field] + (vowel - HUM[field]) * open
    })
}

/// All from 0 to 1 but the frequency and the overtone.
#[derive(Clone, Copy, Debug)]
pub struct Song {
    pub frequency: f32,
    pub level: f32,
    /// u, o, a, e, i
    pub vowel: f32,
    /// from a hum to wide open
    pub open: f32,
    /// which harmonic the tongue lifts, 1 is the tone itself
    pub overtone: f32,
    /// how much it lifts it
    pub focus: f32,
    /// a second pair of folds that adds the octave below
    pub throat: f32,
    pub air: f32
}

#[derive(Clone, Copy, Default)]
struct Band {
    filter: Svf,
    coefficients: SvfCoefficients,
    gain: f32
}

impl Band {
    fn set(&mut self, frequency: f32, width: f32, gain: f32, sample_rate: f32) {
        let q = (frequency / width).max(0.5);
        self.coefficients = SvfCoefficients::new(frequency, q, sample_rate);
        self.gain = gain / q;
    }

    #[inline]
    fn process(&mut self, input: f32) -> f32 {self.filter.process(input, &self.coefficients).band * self.gain}
}

pub struct Singer {
    folds: VocalFolds,
    noise: WhiteNoise,
    mouth: [Band; 3],
    // two in a row, one alone would let the neighbours through
    tongue: [Band; 2],
    level: f32,
    drift: [f32; 3],
    loudness: f32,
    sample_rate: f32
}

impl Singer {
    /// `seed` makes every singer drift in another way.
    pub fn init(&mut self, seed: u32, sample_rate: f32) {
        let part = seed as f32 * 0.618;
        let part = part - libm::floorf(part);
        self.folds = VocalFolds::at(part);
        self.noise.reset(seed * 31 + 5);
        self.drift = [part, 1.0 - part, part * 0.5];
        self.sample_rate = sample_rate;
    }

    pub fn silence(&mut self) {
        self.mouth = [Band::default(); 3];
        self.tongue = [Band::default(); 2];
        self.level = 0.0;
        self.loudness = 0.0;
    }

    pub fn is_silent(&self) -> bool {self.level < 1.0e-4 && self.loudness < 1.0e-5}

    pub fn loudness(&self) -> f32 {self.loudness}

    /// Adds at most `CONTROL` samples.
    pub fn process(&mut self, song: Song, [left_gain, right_gain]: [f32; 2], left: &mut [f32], right: &mut [f32]) {
        let rate = self.sample_rate;
        let seconds = left.len() as f32 / rate;
        for (phase, speed) in self.drift.iter_mut().zip([0.17, 0.43, 5.1]) {
            *phase += seconds * speed;
            if *phase >= 1.0 {*phase -= 1.0;}
        }
        let [slow, middle, vibrato] = self.drift.map(|phase| libm::sinf(TAU * phase));
        let frequency = song.frequency * (1.0 + 0.0016 * slow + 0.001 * middle + 0.0014 * vibrato * (0.6 + 0.4 * slow));
        let open = (song.open + 0.03 * middle).clamp(0.0, 1.0);
        let [first, second, third, second_gain, third_gain] = vowel_at(song.vowel + 0.01 * slow, open);
        // the lowest resonance follows a tone above it, as singers do
        let first = first.max(frequency * 1.05);
        let rest = 1.0 - 0.72 * song.focus;
        self.mouth[0].set(first, 85.0 + first * 0.06, (1.0 - 0.35 * song.focus) * (0.7 + 0.3 * open), rate);
        self.mouth[1].set(second, 110.0, second_gain * 1.6 * rest, rate);
        self.mouth[2].set(third, 190.0, third_gain * 1.6 * rest, rate);
        // the harmonics get weaker further up, the tongue makes up for it
        let whistle = (frequency * song.overtone).min(rate * 0.2);
        self.tongue[0].set(whistle, 42.0 + whistle * 0.012, 1.0, rate);
        self.tongue[1].set(whistle, 60.0 + whistle * 0.02, song.focus * song.focus * (0.8 + song.overtone * 0.42), rate);
        let step = frequency / rate;
        let gap = 0.62 - 0.17 * song.focus;
        let rough = song.throat * 0.75;
        let mean = VocalFolds::mean(gap, rough);
        let level_step = (song.level - self.level) / left.len() as f32;
        let mut peak = 0.0f32;
        for (left, right) in left.iter_mut().zip(right.iter_mut()) {
            self.level += level_step;
            let folds = self.folds.next(step, gap, rough);
            let air = self.noise.next() * (0.008 + 0.16 * song.air) * (0.3 + folds.flow);
            let source = (folds.edge + air) * self.level;
            let vowel = self.mouth.iter_mut().fold(0.0, |sum, band| sum + band.process(source));
            let lifted = self.tongue[0].process(source);
            let sound = (vowel + self.tongue[1].process(lifted) + (folds.flow - mean) * self.level * 0.22) * 0.5;
            peak = peak.max(sound.abs());
            *left += sound * left_gain;
            *right += sound * right_gain;
        }
        self.level = song.level;
        self.loudness = peak.max(self.loudness * libm::expf(-seconds / 0.15));
    }
}
