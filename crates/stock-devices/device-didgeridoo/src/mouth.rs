//! Lips on a wooden tube: their buzz, a voice sung into it and air go through the mouth, whose shape gives the vowels.

use core::f32::consts::TAU;
use dsp::noise::WhiteNoise;
use dsp::svf::{Svf, SvfCoefficients};
use dsp::vocal_folds::VocalFolds;

/// The mouth moves once in this many samples.
pub const CONTROL: usize = 32;
/// Where the tube sounds when it is blown harder, a little below its third harmonic as it is wider at the end.
const HORN: f32 = 2.76;

/// A sound of the player's voice, called into the tube.
#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Call {None, Dingo, Kookaburra, Frog, Horn}

impl Call {
    // WASM CONTRACT: the order of DidgeridooCalls.ts
    pub fn of(index: usize) -> Self {
        match index {
            1 => Call::Dingo,
            2 => Call::Kookaburra,
            3 => Call::Frog,
            4 => Call::Horn,
            _ => Call::None
        }
    }

    /// The pitch above the drone and the loudness of the voice after some seconds.
    fn voice(&self, seconds: f32) -> (f32, f32) {
        match self {
            Call::Dingo => {
                let rise = 1.0 - libm::expf(-seconds / 0.35);
                (3.0 + 3.0 * rise - 1.2 * (1.0 - libm::expf(-(seconds - 0.9).max(0.0) / 0.8)) + 0.06 * libm::sinf(TAU * 5.5 * seconds), 1.0)
            }
            Call::Kookaburra => {
                let beat = seconds * (5.0 + 2.0 * (seconds / 1.5).min(1.0));
                let place = beat - libm::floorf(beat);
                (4.0 + 2.2 * libm::sinf(core::f32::consts::PI * place) + 0.6 * (seconds / 1.5).min(1.0), libm::sinf(core::f32::consts::PI * place).max(0.0))
            }
            Call::Frog => {
                let beat = seconds * 2.6;
                let place = beat - libm::floorf(beat);
                (1.06 + 0.5 * place, if place < 0.62 {1.0} else {0.0})
            }
            Call::None | Call::Horn => (1.498, 0.0)
        }
    }
}

/// All from 0 to 1 but the frequency.
#[derive(Clone, Copy, Debug)]
pub struct Blow {
    pub frequency: f32,
    /// how loud the lips buzz
    pub level: f32,
    /// from "u" to "i"
    pub tongue: f32,
    /// from shut to wide open
    pub open: f32,
    /// a voice humming a fifth above, both together growl an octave below
    pub voice: f32,
    pub air: f32,
    pub call: Call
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

pub struct Mouth {
    lips: VocalFolds,
    throat: VocalFolds,
    noise: WhiteNoise,
    bands: [Band; 4],
    body: Svf,
    dull: Svf,
    // everything that must not jump
    level: f32,
    voice: f32,
    ratio: f32,
    horn: f32,
    // of the call
    call: Call,
    seconds: f32,
    // the slow unrest of a living player
    drift: [f32; 3],
    loudness: f32,
    sample_rate: f32
}

impl Mouth {
    pub fn init(&mut self, sample_rate: f32) {
        self.noise.reset(77);
        self.ratio = 1.498;
        self.call = Call::None;
        self.drift = [0.0, 0.3, 0.6];
        self.sample_rate = sample_rate;
    }

    pub fn silence(&mut self) {
        self.bands = [Band::default(); 4];
        self.body.reset();
        self.dull.reset();
        self.level = 0.0;
        self.voice = 0.0;
        self.horn = 0.0;
        self.loudness = 0.0;
    }

    pub fn is_silent(&self) -> bool {self.level < 1.0e-4 && self.loudness < 1.0e-5}

    pub fn loudness(&self) -> f32 {self.loudness}

    /// Adds at most `CONTROL` samples.
    pub fn process(&mut self, blow: Blow, output: &mut [f32]) {
        let rate = self.sample_rate;
        let seconds = output.len() as f32 / rate;
        for (phase, speed) in self.drift.iter_mut().zip([0.13, 0.31, 4.7]) {
            *phase += seconds * speed;
            if *phase >= 1.0 {*phase -= 1.0;}
        }
        let [slow, middle, shiver] = self.drift.map(|phase| libm::sinf(TAU * phase));
        if blow.call != self.call {
            self.call = blow.call;
            self.seconds = 0.0;
        }
        self.seconds += seconds;
        let (ratio, called) = self.call.voice(self.seconds);
        let follow = |seconds_to: f32| 1.0 - libm::expf(-seconds / seconds_to);
        self.horn += (if self.call == Call::Horn {1.0} else {0.0} - self.horn) * follow(0.03);
        self.ratio += (ratio - self.ratio) * follow(if self.voice < 0.01 {0.001} else {0.012});
        let voice_step = ((called * 0.9).max(blow.voice) - self.voice) * follow(0.03) / output.len() as f32;
        let level_step = (blow.level - self.level) / output.len() as f32;
        let frequency = blow.frequency * (1.0 + 0.0022 * slow + 0.0012 * middle + 0.0007 * shiver);
        let buzz = frequency * (1.0 + (HORN - 1.0) * self.horn);
        let (lip_step, voice_pitch) = (buzz / rate, frequency * self.ratio / rate);
        let tongue = (blow.tongue + 0.03 * middle + 0.15 * called).clamp(0.0, 1.0);
        let open = (blow.open + 0.02 * slow).clamp(0.0, 1.0);
        let bright = 0.25 + 0.75 * open;
        let first = 260.0 + 360.0 * open * (1.0 - 0.45 * tongue);
        let second = 620.0 * libm::powf(3.7, tongue);
        self.bands[0].set(first, 95.0, 1.0, rate);
        self.bands[1].set(second, 90.0 + second * 0.045, (0.95 + 1.9 * tongue) * bright, rate);
        self.bands[2].set(second * 1.35 + 900.0, 260.0, 1.3 * bright * bright, rate);
        self.bands[3].set((frequency * HORN).max(90.0), frequency * 0.7, 0.45, rate);
        let body = SvfCoefficients::new((frequency * 2.1).clamp(90.0, 420.0), 0.8, rate);
        let dull = SvfCoefficients::new(1300.0 + 7500.0 * open, 0.6, rate);
        // lips press harder the harder one blows
        let gap = 0.68 - 0.2 * blow.level.min(1.0) + 0.15 * self.horn;
        let (lips_mean, throat_mean) = (VocalFolds::mean(gap, 0.33, 0.0), VocalFolds::mean(0.6, 0.33, 0.0));
        // the horn hits the tube's own tone and the voice comes on top
        let loud = 0.3 * (1.0 - 0.62 * self.horn) * (1.0 - 0.4 * self.voice);
        let mut peak = 0.0f32;
        for output in output.iter_mut() {
            self.level += level_step;
            self.voice += voice_step;
            let lips = self.lips.next(lip_step, gap, 0.33, 0.0);
            let throat = self.throat.next(voice_pitch, 0.6, 0.33, 0.0);
            // the lips let the voice through in their own rhythm, this makes the growl
            let sung = self.voice * (throat.edge * 0.5 + (throat.flow - throat_mean) * lips.edge * 1.6);
            let air = self.noise.next() * (0.02 + 0.2 * blow.air) * (0.25 + lips.flow);
            let source = (lips.edge + sung + air) * self.level;
            let round = (lips.flow - lips_mean) * self.level;
            let low = self.body.process(round, &body).low * 0.75;
            let vowel = self.bands.iter_mut().fold(0.0, |sum, band| sum + band.process(source));
            let sound = self.dull.process(low + vowel * 4.2, &dull).low * loud;
            peak = peak.max(sound.abs());
            *output += sound;
        }
        self.level = blow.level;
        self.loudness = peak.max(self.loudness * libm::expf(-seconds / 0.15));
    }
}
