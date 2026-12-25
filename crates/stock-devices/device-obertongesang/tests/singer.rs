//! Every corner of a singer is audible, stays in bounds and ends.

use device_obertongesang::singer::{Singer, Song, CONTROL};

const RATE: f32 = 48_000.0;

fn play(singer: &mut Singer, song: Song, seconds: f32) -> f32 {
    (0..(seconds * RATE) as usize / CONTROL).fold(0.0f32, |peak, _| {
        let (mut left, mut right) = ([0.0; CONTROL], [0.0; CONTROL]);
        singer.process(song, [1.0, 1.0], &mut left, &mut right);
        left.iter().fold(peak, |peak, value| {
            assert!(value.is_finite());
            peak.max(value.abs())
        })
    })
}

#[test]
fn every_corner_is_audible_bounded_and_ends() {
    for corner in 0..32 {
        let part = |bit: usize| (corner >> bit & 1) as f32;
        for frequency in [65.4, 130.81, 523.25] {
            for overtone in [4.0, 9.5, 16.0] {
                // SAFETY: the engine hands out a zeroed state as well, `init` fills it
                let mut singer: Singer = unsafe {core::mem::zeroed()};
                singer.init(3, RATE);
                let song = Song {
                    frequency, level: 1.0, vowel: part(0), open: part(1), overtone, focus: part(2), throat: part(3), press: part(2), trill: part(0), air: part(4)
                };
                let peak = play(&mut singer, song, 0.5);
                assert!(peak > 0.02 && peak < 2.0, "{song:?} {peak}");
                play(&mut singer, Song {level: 0.0, ..song}, 2.5);
                assert!(singer.is_silent(), "{song:?}");
            }
        }
    }
}
