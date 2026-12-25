//! Every corner of the mouth is audible, stays in bounds and ends.

use device_didgeridoo::mouth::{Blow, Call, Mouth, CONTROL};

const RATE: f32 = 48_000.0;

fn play(mouth: &mut Mouth, blow: Blow, seconds: f32) -> f32 {
    (0..(seconds * RATE) as usize / CONTROL).fold(0.0f32, |peak, _| {
        let mut output = [0.0; CONTROL];
        mouth.process(blow, &mut output);
        output.iter().fold(peak, |peak, value| {
            assert!(value.is_finite());
            peak.max(value.abs())
        })
    })
}

#[test]
fn every_corner_is_audible_bounded_and_ends() {
    for corner in 0..32 {
        let part = |bit: usize| (corner >> bit & 1) as f32;
        for frequency in [36.7, 73.42, 440.0] {
            for call in 0..5 {
                // SAFETY: the engine hands out a zeroed state as well, `init` fills it
                let mut mouth: Mouth = unsafe {core::mem::zeroed()};
                mouth.init(RATE);
                let blow = Blow {
                    frequency, level: 1.0, tongue: part(0), open: part(1), voice: part(2), air: part(3) * part(4), call: Call::of(call)
                };
                let peak = play(&mut mouth, blow, 0.4);
                assert!(peak > 0.05 && peak < 3.0, "{blow:?} {peak}");
                play(&mut mouth, Blow {level: 0.0, ..blow}, 2.5);
                assert!(mouth.is_silent(), "{blow:?}");
            }
        }
    }
}
