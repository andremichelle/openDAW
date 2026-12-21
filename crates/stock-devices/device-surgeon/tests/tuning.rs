// #637: Surgeon follows the project's A4. Its own binary, the native A4 is process-wide.

use device_surgeon::engine::{Engine, Slot, MAX_FRAMES};
use device_surgeon::pattern::Pattern;

const RATE: f32 = 48_000.0;

fn render(pitch: f32) -> Vec<f32> {
    let mut engine = Engine::new(RATE);
    for (index, pattern) in engine.patterns.iter_mut().enumerate() {*pattern = Pattern::random(index as u32 + 1);}
    engine.select(Slot::Off);
    let mut output = vec![0.0; 100 * MAX_FRAMES];
    for block in 0..100 {
        if block == 0 {engine.note_on(1, pitch, 0.8);}
        engine.process(0.0, 0.0, false, false, &mut output[block * MAX_FRAMES..(block + 1) * MAX_FRAMES]);
    }
    output
}

#[test]
fn a_semitone_higher_a4_plays_a_note_like_the_key_above() {
    let at_440 = render(58.0);
    let unmoved = render(57.0);
    abi::set_native_base_frequency(440.0 * libm::exp2f(1.0 / 12.0));
    let raised = render(57.0);
    abi::set_native_base_frequency(440.0);
    let distance = |a: &[f32], b: &[f32]| a.iter().zip(b).map(|(x, y)| (x - y).abs()).fold(0.0f32, f32::max);
    assert!(distance(&raised, &at_440) < 1.0e-3, "raised A4 at key 57 sounds like key 58, off by {}", distance(&raised, &at_440));
    assert!(distance(&unmoved, &at_440) > 1.0e-2, "the key above is audibly different");
}
