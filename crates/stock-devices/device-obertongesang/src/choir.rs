//! Up to four throats on one tone, they breathe one after the other so the tone never stops.

use core::f32::consts::{FRAC_PI_4, TAU};
use crate::singer::{Singer, Song, CONTROL};

const SINGERS: usize = 4;
/// Who sings an octave higher, softly and without an overtone.
const HIGH: usize = 3;
const CENTS: [f32; SINGERS] = [0.0, -7.0, 6.0, 3.0];
const PANNING: [f32; SINGERS] = [0.0, -0.65, 0.65, 0.15];

/// How the breath moves the singers.
#[derive(Clone, Copy, Debug)]
pub struct Breath {
    /// where it is, from 0 to 1, out and in again
    pub place: f32,
    /// how much softer they get at its end
    pub depth: f32,
    /// from a held vowel to "aaa ooo mmm" in every breath, all of them together then
    pub chant: f32
}

/// The vowel and the opening of an "aum" at a place of the breath.
fn chant_at(place: f32) -> (f32, f32) {
    let ease = |from: f32, to: f32| {
        let part = ((place - from) / (to - from)).clamp(0.0, 1.0);
        part * part * (3.0 - 2.0 * part)
    };
    (0.5 - 0.42 * ease(0.2, 0.62), 0.9 * ease(0.0, 0.08) * (1.0 - ease(0.6, 0.78)))
}

pub struct Choir {
    singers: [Singer; SINGERS],
    /// the mouth of the first, for the editor
    vowel: f32,
    open: f32
}

impl Choir {
    pub fn init(&mut self, seed: u32, sample_rate: f32) {
        for (index, singer) in self.singers.iter_mut().enumerate() {singer.init(seed * SINGERS as u32 + index as u32 + 1, sample_rate);}
    }

    pub fn silence(&mut self) {
        for singer in self.singers.iter_mut() {singer.silence();}
    }

    pub fn is_silent(&self) -> bool {self.singers.iter().all(|singer| singer.is_silent())}

    pub fn loudness(&self) -> f32 {self.singers.iter().fold(0.0, |loudest, singer| singer.loudness().max(loudest))}

    pub fn mouth(&self) -> (f32, f32) {(self.vowel, self.open)}

    /// `size` from 0 to 1 is from one singer to all, adds at most `CONTROL` samples.
    pub fn process(&mut self, song: Song, size: f32, breath: Breath, left: &mut [f32], right: &mut [f32]) {
        debug_assert!(left.len() <= CONTROL);
        let loud = 1.0 / libm::sqrtf(1.0 + 1.3 * size);
        for (index, singer) in self.singers.iter_mut().enumerate() {
            let share = match index {
                0 => 1.0,
                HIGH => (size - 0.4).max(0.0) * 0.75,
                _ => (size * 1.4).min(1.0) * 0.8
            };
            if share == 0.0 && singer.is_silent() {continue;}
            let place = breath.place + index as f32 * 0.29 * (1.0 - 0.93 * breath.chant);
            let place = place - libm::floorf(place);
            // long out, short in
            let dip = libm::powf(0.5 + 0.5 * libm::cosf(TAU * place), 3.0);
            let (chant_vowel, chant_open) = chant_at(place);
            let vowel = song.vowel + (chant_vowel - song.vowel) * breath.chant;
            let open = song.open + (chant_open - song.open) * breath.chant;
            if index == 0 {
                self.vowel = vowel;
                self.open = open;
            }
            let octave = if index == HIGH {2.0} else {1.0};
            let angle = (PANNING[index] * size.max(0.3) + 1.0) * FRAC_PI_4;
            singer.process(Song {
                frequency: song.frequency * octave * libm::exp2f(CENTS[index] / 1200.0),
                level: song.level * share * loud * (1.0 - breath.depth * 0.92 * dip),
                vowel,
                open,
                focus: if index == HIGH {0.0} else {song.focus},
                throat: if index == HIGH {0.0} else {song.throat},
                press: if index == HIGH {0.0} else {song.press},
                ..song
            }, [libm::cosf(angle) * core::f32::consts::SQRT_2, libm::sinf(angle) * core::f32::consts::SQRT_2], left, right);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_aum_opens_and_ends_in_a_hum() {
        let (vowel, open) = chant_at(0.15);
        assert!(vowel > 0.45 && open > 0.85);
        let (vowel, open) = chant_at(0.58);
        assert!(vowel < 0.15 && open > 0.85);
        assert_eq!(chant_at(0.9).1, 0.0);
    }
}
