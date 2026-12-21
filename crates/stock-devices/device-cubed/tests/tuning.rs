// #637: Cubed follows the project's A4. Its own binary, the native A4 is process-wide.

use device_cubed::{ensure_tables, Params, Voice303};

const SAMPLE_RATE: f64 = 48_000.0;
const BLOCK: usize = 128;

fn render(note: f64) -> Vec<f32> {
    let tables = unsafe {ensure_tables()};
    let mut voice = Voice303::new(SAMPLE_RATE);
    voice.params = Params::default();
    let mut output = vec![0.0f32; 100 * BLOCK];
    voice.note_on(note, false, false);
    for block in 0..100 {voice.process_block(tables, &mut output, block * BLOCK, BLOCK);}
    output
}

#[test]
fn a_semitone_higher_a4_plays_a_note_like_the_key_above() {
    let at_440 = render(61.0);
    let unmoved = render(60.0);
    abi::set_native_base_frequency(440.0 * libm::exp2f(1.0 / 12.0));
    let raised = render(60.0);
    abi::set_native_base_frequency(440.0);
    let distance = |a: &[f32], b: &[f32]| a.iter().zip(b).map(|(x, y)| (x - y).abs()).fold(0.0f32, f32::max);
    assert!(distance(&raised, &at_440) < 1.0e-3, "raised A4 at key 60 sounds like key 61, off by {}", distance(&raised, &at_440));
    assert!(distance(&unmoved, &at_440) > 1.0e-2, "the key above is audibly different");
    assert_eq!(render(60.0).iter().map(|sample| sample.to_bits()).collect::<Vec<_>>(),
        unmoved.iter().map(|sample| sample.to_bits()).collect::<Vec<_>>(), "440 renders as before");
}
