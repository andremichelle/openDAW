mod common;
#[path = "common/catalog.rs"]
mod catalog;
use catalog::{Value, CATALOG};
use common::*;
use device_atem::device::{self, param};
use abi::ParamValue;

// pitch is measured without the moving parts: vibrato, detune, scoop and the drone pipes
fn measured(preset: &catalog::CatalogPreset, note: u32) -> (Vec<f32>, f32) {
    let mut state = state();
    for (index, value) in preset.values {
        device::apply_parameter(&mut state, *index, match value {Value::Int(int) => ParamValue::Int(*int), Value::Float(float) => ParamValue::Float(*float)});
    }
    for index in [param::VIBRATO, param::DETUNE, param::SCOOP, param::DRONE] {
        set(&mut state, index, 0.0);
    }
    let tuned = 440.0 * 2.0f32.powf((state.tuned(note as f32) - 69.0) / 12.0);
    // a bugle sounds the natural harmonic of its root nearest to the played note
    let fundamental = 440.0 * 2.0f32.powf((36 + state.settings.root - 69) as f32 / 12.0);
    let expected = if state.settings.bugle == 1 {(tuned / fundamental).round().clamp(2.0, 24.0) * fundamental} else {tuned};
    note_on(&mut state, 1, note, 0.8);
    let (left, right) = render(&mut state, (1.2 * RATE) as usize);
    (left.iter().zip(right.iter()).map(|(l, r)| 0.5 * (l + r)).collect(), expected)
}

#[test]
fn every_catalog_preset_speaks_in_tune_across_its_range() {
    for preset in CATALOG {
        let (low, high) = preset.range;
        for note in [low, (low + high) / 2, high] {
            let (rendered, expected) = measured(preset, note);
            let steady = &rendered[rendered.len() - (0.4 * RATE) as usize..];
            let found = pitch(steady).unwrap_or_else(|| panic!("{} {} is unpitched", preset.slug, note));
            let level = rms(steady);
            let off = cents(found, expected);
            assert!(off.abs() < 10.0, "{} note {} is {} cents off", preset.slug, note, off);
            assert!(level > 0.02 && level < 0.35, "{} note {} level {}", preset.slug, note, level);
        }
    }
}
