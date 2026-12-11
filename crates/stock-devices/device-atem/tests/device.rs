mod common;
use common::*;
use device_atem::device::{self, param};

fn tail(mono: &[f32], seconds: f32) -> &[f32] {
    &mono[mono.len() - (seconds * RATE) as usize..]
}

fn mono(left: &[f32], right: &[f32]) -> Vec<f32> {
    left.iter().zip(right.iter()).map(|(l, r)| 0.5 * (l + r)).collect()
}

#[test]
fn every_preset_speaks_in_tune_across_its_range() {
    for preset in presets() {
        let (low, high) = preset.range;
        for note in [low, (low + high) / 2, high] {
            let rendered = play(&preset.patch, note, 1.2);
            let steady = tail(&rendered, 0.4);
            let found = pitch(steady).unwrap_or_else(|| panic!("{} {} is unpitched", preset.name, note));
            let off = cents(found, midi_hz(note));
            assert!(off.abs() < 10.0, "{} note {} is {} cents off", preset.name, note, off);
            let level = rms(steady);
            assert!(level > 0.02 && level < 0.35, "{} note {} level {}", preset.name, note, level);
        }
    }
}

#[test]
fn breath_sets_the_dynamics_of_every_mouthpiece() {
    for mouthpiece in 0..3 {
        let soft = rms(tail(&play(&Patch {mouthpiece, breath: 0.4, ..PATCH}, 60, 1.0), 0.3));
        let loud = rms(tail(&play(&Patch {mouthpiece, breath: 1.0, ..PATCH}, 60, 1.0), 0.3));
        assert!(loud > soft * 1.2, "mouthpiece {} soft {} loud {}", mouthpiece, soft, loud);
    }
}

#[test]
fn breath_automation_reaches_a_held_note() {
    let mut state = state();
    apply(&mut state, &Patch {breath: 0.9, ..PATCH});
    note_on(&mut state, 1, 60, 0.8);
    let (left, right) = render(&mut state, 48_000);
    let before = rms(tail(&mono(&left, &right), 0.3));
    set(&mut state, param::BREATH, 0.0);
    let (left, right) = render(&mut state, 24_000);
    let after = rms(tail(&mono(&left, &right), 0.2));
    assert!(after < before * 0.1, "before {} after {}", before, after);
}

#[test]
fn a_released_note_fades_and_frees_its_voice() {
    let mut state = state();
    apply(&mut state, &PATCH);
    set(&mut state, param::RELEASE, 0.1);
    note_on(&mut state, 1, 60, 0.8);
    render(&mut state, 24_000);
    assert_eq!(state.sounding(), 1);
    note_off(&mut state, 1);
    let (left, right) = render(&mut state, 48_000);
    assert!(peak(tail(&mono(&left, &right), 0.2)) < 1.0e-3);
    assert_eq!(state.sounding(), 0);
}

#[test]
fn silence_without_notes_and_after_reset() {
    let mut state = state();
    apply(&mut state, &PATCH);
    let (left, _) = render(&mut state, 4800);
    assert_eq!(peak(&left), 0.0);
    note_on(&mut state, 1, 60, 0.8);
    render(&mut state, 4800);
    <device::Device as abi::Instrument>::reset(&mut state);
    let (left, _) = render(&mut state, 4800);
    assert!(peak(&left) < 1.0e-3);
}

#[test]
fn mono_legato_glides_on_one_voice() {
    let mut state = state();
    apply(&mut state, &PATCH);
    set_int(&mut state, param::VOICING, device::MONO);
    set(&mut state, param::GLIDE, 0.2);
    note_on(&mut state, 1, 60, 0.8);
    render(&mut state, 24_000);
    note_on(&mut state, 2, 67, 0.8);
    let (left, right) = render(&mut state, 48_000);
    assert_eq!(state.sounding(), 1);
    let found = pitch(tail(&mono(&left, &right), 0.3)).expect("pitched");
    assert!(cents(found, midi_hz(67)).abs() < 10.0);
    note_off(&mut state, 2);
    let (left, right) = render(&mut state, 48_000);
    let found = pitch(tail(&mono(&left, &right), 0.3)).expect("pitched");
    assert!(cents(found, midi_hz(60)).abs() < 10.0, "falls back to the held note");
}

#[test]
fn poly_plays_a_chord() {
    let mut state = state();
    apply(&mut state, &PATCH);
    set_int(&mut state, param::VOICING, 1);
    for (id, note) in [(1, 60), (2, 64), (3, 67)] {
        note_on(&mut state, id, note, 0.8);
    }
    let (left, _) = render(&mut state, 24_000);
    assert_eq!(state.sounding(), 3);
    assert!(rms(tail(&left, 0.2)) > 0.02);
}

fn pitch_spread(patch: &Patch) -> f32 {
    let rendered = play(patch, 69, 2.5);
    let window = (0.1 * RATE) as usize;
    let found: Vec<f32> = rendered[(1.2 * RATE) as usize..].chunks(window)
        .filter(|chunk| chunk.len() == window)
        .filter_map(pitch).map(|value| cents(value, 440.0)).collect();
    found.iter().fold(f32::MIN, |high, value| high.max(*value)) - found.iter().fold(f32::MAX, |low, value| low.min(*value))
}

#[test]
fn vibrato_bends_the_pitch() {
    let still = pitch_spread(&Patch {vibrato: 0.0, ..PATCH});
    let wobbly = pitch_spread(&Patch {vibrato: 1.0, ..PATCH});
    assert!(still < 3.0, "still {}", still);
    assert!(wobbly > 8.0, "wobbly {}", wobbly);
}

#[test]
fn detune_puts_each_note_slightly_off() {
    let offsets: Vec<f32> = (0..6).map(|seed| {
        let mut state = state();
        apply(&mut state, &Patch {detune: 1.0, ..PATCH});
        for _ in 0..seed {
            note_on(&mut state, 9, 60, 0.8);
            note_off(&mut state, 9);
        }
        note_on(&mut state, 1, 60, 0.8);
        let (left, right) = render(&mut state, 48_000);
        cents(pitch(tail(&mono(&left, &right), 0.3)).expect("pitched"), midi_hz(60))
    }).collect();
    assert!(offsets.iter().all(|offset| offset.abs() < 30.0), "{:?}", offsets);
    let spread = offsets.iter().fold(f32::MIN, |a, b| a.max(*b)) - offsets.iter().fold(f32::MAX, |a, b| a.min(*b));
    assert!(spread > 3.0, "{:?}", offsets);
}

#[test]
fn noise_adds_air() {
    let clean = centroid(tail(&play(&Patch {noise: 0.0, ..PATCH}, 60, 1.0), 0.1));
    let airy = centroid(tail(&play(&Patch {noise: 1.0, ..PATCH}, 60, 1.0), 0.1));
    assert!(airy > clean * 1.3, "clean {} airy {}", clean, airy);
}

#[test]
fn holes_and_bell_brighten_the_tone() {
    let dark = centroid(tail(&play(&Patch {holes: 0.1, bell: 0.1, ..PATCH}, 60, 1.0), 0.1));
    let bright = centroid(tail(&play(&Patch {holes: 0.9, bell: 0.9, ..PATCH}, 60, 1.0), 0.1));
    assert!(bright > dark * 1.5, "dark {} bright {}", dark, bright);
}

#[test]
fn overblowing_lips_climb_to_the_octave() {
    let rendered = play(&Patch {mouthpiece: 2, overblow: 1.0, ..PATCH}, 60, 1.2);
    let found = pitch(tail(&rendered, 0.4)).expect("pitched");
    assert!((cents(found, midi_hz(60)) - 1200.0).abs() < 15.0);
}

#[test]
fn the_register_vent_lifts_a_clarinet_a_twelfth() {
    let rendered = play(&Patch {mouthpiece: 1, overblow: 1.0, stiffness: 0.3, ..PATCH}, 50, 1.2);
    let found = pitch(tail(&rendered, 0.4)).expect("pitched");
    assert!((cents(found, midi_hz(50)) - 1902.0).abs() < 15.0);
}

#[test]
fn extreme_settings_stay_finite_and_bounded() {
    let mut seed = 12345u32;
    let mut next = || {
        seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
        (seed >> 8) as f32 / 16_777_216.0
    };
    for round in 0..40 {
        let mut state = state();
        for index in 0..param::COUNT {
            match index {
                param::MOUTHPIECE => set_int(&mut state, index, (next() * 8.0) as i32),
                param::BORE => set_int(&mut state, index, (next() * 5.0) as i32),
                param::VOICING | param::BUGLE => set_int(&mut state, index, (next() * 2.0) as i32),
                param::ARTICULATION | param::MUTE => set_int(&mut state, index, (next() * 5.0) as i32),
                param::TUNING => set_int(&mut state, index, (next() * 7.0) as i32),
                param::DRONE_INTERVAL => set_int(&mut state, index, (next() * 3.0) as i32),
                param::HARMONIC => set_int(&mut state, index, 1 + (next() * 8.0) as i32),
                param::VOLUME => set(&mut state, index, 0.0),
                _ => device::apply_parameter(&mut state, index, abi::ParamValue::Unit(if next() < 0.3 {(next() > 0.5) as i32 as f32} else {next()}))
            }
        }
        for id in 0..3 {
            note_on(&mut state, id, 24 + ((next() * 84.0) as u32), next());
        }
        let (left, right) = render(&mut state, 24_000);
        assert!(left.iter().chain(right.iter()).all(|value| value.is_finite() && value.abs() <= 1.0), "round {}", round);
    }
}

fn held(patch: &Patch, note: u32, seconds: f32, setup: impl Fn(&mut device::State)) -> Vec<f32> {
    let mut state = state();
    apply(&mut state, patch);
    setup(&mut state);
    note_on(&mut state, 1, note, 0.8);
    let (left, right) = render(&mut state, (seconds * RATE) as usize);
    mono(&left, &right)
}

#[test]
fn every_new_mouthpiece_speaks_in_tune() {
    let cases: [(&str, i32, i32, i32, &[u32]); 7] = [
        ("double reed", 3, 1, 2, &[48, 60, 72, 81]), ("double reed cylinder", 3, 0, 2, &[48, 60, 72]),
        ("free reed", 4, 0, 2, &[48, 60, 72, 81]), ("vessel", 5, 0, 2, &[60, 72, 84, 93]),
        ("end-blown", 6, 0, 2, &[60, 72, 84, 93]), ("pan pipe", 0, 2, 2, &[60, 72, 84, 93]), ("didgeridoo", 7, 1, 1, &[31, 38, 45])];
    for (name, mouthpiece, bore, harmonic, notes) in cases {
        for &note in notes {
            let rendered = play(&Patch {mouthpiece, bore, harmonic, noise: 0.0, ..PATCH}, note, 1.2);
            let steady = tail(&rendered, 0.4);
            let found = pitch(steady).unwrap_or_else(|| panic!("{} {} is unpitched", name, note));
            let off = cents(found, midi_hz(note));
            assert!(off.abs() < 15.0, "{} note {} is {} cents off", name, note, off);
            let level = rms(steady);
            assert!(level > 0.01 && level < 0.4, "{} note {} level {}", name, note, level);
        }
    }
}

#[test]
fn tuning_tables_bend_the_scale_around_the_root() {
    let third = |tuning: i32| {
        let rendered = held(&Patch {mouthpiece: 1, ..PATCH}, 64, 1.2, |state| {
            set_int(state, param::TUNING, tuning);
            set_int(state, param::ROOT, 0);
        });
        cents(pitch(tail(&rendered, 0.4)).expect("pitched"), midi_hz(64))
    };
    assert!(third(0).abs() < 5.0);
    assert!((third(1) + 13.7).abs() < 5.0, "just third {}", third(1));
    assert!((third(4) + 50.0).abs() < 6.0, "rast third {}", third(4));
}

#[test]
fn shading_bends_down_a_quarter_tone() {
    let rendered = held(&Patch {mouthpiece: 6, ..PATCH}, 72, 1.2, |state| set(state, param::SHADE, 1.0));
    let off = cents(pitch(tail(&rendered, 0.4)).expect("pitched"), midi_hz(72));
    assert!((off + 50.0).abs() < 12.0, "shaded {}", off);
}

#[test]
fn drones_sound_with_the_notes_and_stop_after() {
    let mut state = state();
    apply(&mut state, &PATCH);
    set(&mut state, param::DRONE, 1.0);
    set_int(&mut state, param::DRONE_INTERVAL, 1);
    set(&mut state, param::RELEASE, 0.05);
    note_on(&mut state, 1, 62, 0.8);
    render(&mut state, 24_000);
    assert_eq!(state.drones_sounding(), 2);
    note_off(&mut state, 1);
    render(&mut state, 96_000);
    assert_eq!(state.drones_sounding(), 0);
    assert_eq!(state.sounding(), 0);
}

#[test]
fn scoop_starts_below_and_fall_drops_after_release() {
    let scooped = held(&PATCH, 60, 1.2, |state| set(state, param::SCOOP, 1.0));
    let early = cents(pitch(&scooped[2400..2400 + 4800]).expect("pitched"), midi_hz(60));
    let late = cents(pitch(tail(&scooped, 0.3)).expect("pitched"), midi_hz(60));
    assert!(early < -40.0, "early {}", early);
    assert!(late.abs() < 10.0, "late {}", late);
    let mut state = state();
    apply(&mut state, &PATCH);
    set(&mut state, param::FALL, 1.0);
    set(&mut state, param::RELEASE, 1.0);
    note_on(&mut state, 1, 60, 0.8);
    render(&mut state, 48_000);
    note_off(&mut state, 1);
    let (left, right) = render(&mut state, 14_400);
    let falling = cents(pitch(tail(&mono(&left, &right), 0.1)).expect("pitched"), midi_hz(60));
    assert!(falling < -100.0, "falling {}", falling);
}

fn envelope_ripple(signal: &[f32]) -> f32 {
    let levels: Vec<f32> = signal.chunks(480).map(rms).collect();
    let mean = levels.iter().sum::<f32>() / levels.len() as f32;
    (levels.iter().map(|level| (level - mean) * (level - mean)).sum::<f32>() / levels.len() as f32).sqrt() / mean
}

#[test]
fn growl_and_flutter_roughen_the_tone() {
    let plain = envelope_ripple(tail(&held(&PATCH, 60, 1.5, |_| {}), 0.6));
    let growl = envelope_ripple(tail(&held(&PATCH, 60, 1.5, |state| set(state, param::GROWL, 1.0)), 0.6));
    let flutter = envelope_ripple(tail(&held(&PATCH, 60, 1.5, |state| set(state, param::FLUTTER, 1.0)), 0.6));
    assert!(growl > plain * 2.0, "plain {} growl {}", plain, growl);
    assert!(flutter > plain * 2.0, "plain {} flutter {}", plain, flutter);
}

#[test]
fn double_tonguing_articulates_twice() {
    let dips = |articulation: i32| {
        let rendered = held(&PATCH, 60, 0.4, |state| set_int(state, param::ARTICULATION, articulation));
        let levels: Vec<f32> = rendered[2400..(0.3 * RATE) as usize].chunks(240).map(rms).collect();
        let high = levels.iter().fold(0.0f32, |a, b| a.max(*b));
        levels.windows(3).filter(|window| window[1] < window[0] && window[1] < window[2] && window[1] < 0.6 * high).count()
    };
    assert_eq!(dips(1), 0);
    assert!(dips(3) >= 1, "double {}", dips(3));
}

#[test]
fn mutes_reshape_a_trumpet() {
    let trumpet = Patch {mouthpiece: 2, harmonic: 3, ..PATCH};
    let open = centroid(tail(&held(&trumpet, 64, 1.0, |_| {}), 0.1));
    let cup = centroid(tail(&held(&trumpet, 64, 1.0, |state| set_int(state, param::MUTE, 2)), 0.1));
    let straight = centroid(tail(&held(&trumpet, 64, 1.0, |state| set_int(state, param::MUTE, 1)), 0.1));
    assert!(cup < open * 0.85, "open {} cup {}", open, cup);
    assert!(straight > cup, "straight {} cup {}", straight, cup);
}

#[test]
fn bugle_mode_snaps_to_natural_harmonics() {
    let rendered = held(&Patch {mouthpiece: 2, ..PATCH}, 66, 1.2, |state| {
        set_int(state, param::BUGLE, 1);
        set_int(state, param::ROOT, 0);
    });
    let found = pitch(tail(&rendered, 0.4)).expect("pitched");
    let partial = found / midi_hz(36);
    assert!((partial - libm::roundf(partial)).abs() < 0.03, "partial {}", partial);
    assert!(cents(found, midi_hz(66)).abs() > 20.0, "snapped away from the key, {}", found);
}

#[test]
fn key_clicks_add_a_transient() {
    let quiet = peak(&held(&PATCH, 60, 0.05, |_| {})[..1200]);
    let clicky = peak(&held(&PATCH, 60, 0.05, |state| set(state, param::CLICKS, 1.0))[..1200]);
    assert!(clicky > quiet * 2.0, "quiet {} clicky {}", quiet, clicky);
}

#[test]
fn the_breath_curve_shapes_soft_notes() {
    let soft = |curve: f32| {
        let mut state = state();
        apply(&mut state, &PATCH);
        set(&mut state, param::CURVE, curve);
        note_on(&mut state, 1, 60, 0.4);
        let (left, right) = render(&mut state, 48_000);
        rms(tail(&mono(&left, &right), 0.3))
    };
    assert!(soft(1.0) > soft(0.0) * 1.1, "steep {} gentle {}", soft(0.0), soft(1.0));
}

#[test]
fn hybrid_and_flared_bores_speak_in_tune() {
    let cases: [(&str, i32, i32, &[u32]); 4] = [("reed", 1, 2, &[50, 62, 74]), ("lips", 2, 3, &[52, 64, 76]),
        ("double reed", 3, 2, &[55, 67, 79]), ("didgeridoo", 7, 1, &[31, 38, 43])];
    for (name, mouthpiece, harmonic, notes) in cases {
        for bore in [3, 4] {
            for &note in notes {
                let rendered = held(&Patch {mouthpiece, harmonic, noise: 0.0, ..PATCH}, note, 1.2, |state| set_int(state, param::BORE, bore));
                let steady = tail(&rendered, 0.4);
                let found = pitch(steady).unwrap_or_else(|| panic!("{} bore {} note {} is unpitched", name, bore, note));
                let off = cents(found, midi_hz(note));
                assert!(off.abs() < 15.0, "{} bore {} note {} is {} cents off", name, bore, note, off);
                let level = rms(steady);
                assert!(level > 0.02 && level < 0.35, "{} bore {} note {} level {}", name, bore, note, level);
            }
        }
    }
}

#[test]
fn a_flare_changes_the_colour() {
    let colour = |mouthpiece: i32, bore: i32| centroid(tail(&held(&Patch {mouthpiece, harmonic: 3, noise: 0.0, ..PATCH}, 62, 1.2,
        |state| set_int(state, param::BORE, bore)), 0.4));
    assert!(colour(1, 3) < 0.8 * colour(1, 0), "a hybrid reed is darker");
    assert!(colour(2, 3) > 1.15 * colour(2, 0), "a hybrid brass tube is brighter");
}

#[test]
fn a_narrow_bore_is_brighter_at_a_similar_level() {
    let render_with = |diameter: f32| {
        let rendered = held(&Patch {mouthpiece: 1, noise: 0.0, ..PATCH}, 62, 1.2, |state| set(state, param::DIAMETER, diameter));
        let steady = tail(&rendered, 0.4).to_vec();
        (centroid(&steady), rms(&steady), pitch(&steady).expect("pitched"))
    };
    let (narrow, wide) = (render_with(0.0), render_with(1.0));
    assert!(narrow.0 > 2.0 * wide.0, "narrow {} wide {}", narrow.0, wide.0);
    assert!((20.0 * (narrow.1 / wide.1).log10()).abs() < 6.0, "levels {} {}", narrow.1, wide.1);
    assert!(cents(narrow.2, midi_hz(62)).abs() < 10.0 && cents(wide.2, midi_hz(62)).abs() < 10.0);
}

#[test]
fn vibrato_type_moves_the_wobble_from_pitch_to_breath() {
    let measure = |kind: f32| {
        let rendered = held(&Patch {mouthpiece: 1, vibrato: 1.0, noise: 0.0, ..PATCH}, 69, 2.5, |state| set(state, param::VIBRATO_TYPE, kind));
        let window = (0.05 * RATE) as usize;
        let chunks: Vec<&[f32]> = rendered[(1.2 * RATE) as usize..].chunks(window).filter(|chunk| chunk.len() == window).collect();
        let found: Vec<f32> = chunks.iter().filter_map(|chunk| pitch(chunk)).map(|value| cents(value, 440.0)).collect();
        let levels: Vec<f32> = chunks.iter().map(|chunk| rms(chunk)).collect();
        let spread = |values: &[f32]| values.iter().fold(f32::MIN, |high, value| high.max(*value)) - values.iter().fold(f32::MAX, |low, value| low.min(*value));
        let mean = levels.iter().sum::<f32>() / levels.len() as f32;
        (spread(&found), spread(&levels) / mean)
    };
    let (jaw_pitch, jaw_level) = measure(0.0);
    let (natural_pitch, _) = measure(0.5);
    let (breath_pitch, breath_level) = measure(1.0);
    assert!(jaw_pitch > 8.0 && natural_pitch > 8.0, "jaw {} natural {}", jaw_pitch, natural_pitch);
    assert!(breath_pitch < jaw_pitch * 0.5, "breath {} jaw {}", breath_pitch, jaw_pitch);
    assert!(breath_level > jaw_level * 1.5, "breath level {} jaw level {}", breath_level, jaw_level);
}

fn steepest(signal: &[f32]) -> f32 {
    signal.windows(2).map(|pair| (pair[1] - pair[0]).abs()).fold(0.0f32, f32::max)
}

#[test]
fn back_to_back_mono_notes_keep_sounding() {
    for articulation in [1, 2] {
        for mouthpiece in 0..8 {
            let mut state = state();
            apply(&mut state, &Patch {mouthpiece, ..PATCH});
            set_int(&mut state, param::VOICING, 0);
            set_int(&mut state, param::ARTICULATION, articulation);
            note_on(&mut state, 1, 62, 0.8);
            let (left, right) = render(&mut state, (0.6 * RATE) as usize);
            let before = mono(&left, &right);
            note_off(&mut state, 1);
            note_on(&mut state, 2, 64, 0.8);
            let (left, right) = render(&mut state, (0.02 * RATE) as usize);
            let after = mono(&left, &right);
            let inside = steepest(tail(&before, 0.05));
            let across = steepest(&[&before[before.len() - 1..], &after[..]].concat());
            assert!(inside > 0.0005, "mouthpiece {} is silent", mouthpiece);
            assert!(across < inside * 2.0, "mouthpiece {} articulation {}: inside {} across {}", mouthpiece, articulation, inside, across);
            assert!(rms(&after) > rms(tail(&before, 0.02)) * 0.5, "mouthpiece {} drops out", mouthpiece);
        }
    }
}

#[test]
fn a_stolen_poly_voice_keeps_sounding() {
    let mut state = state();
    apply(&mut state, &PATCH);
    for (index, key) in [60, 62, 64, 65, 67, 69].iter().enumerate() {
        note_on(&mut state, index as u32 + 1, *key, 0.8);
    }
    let (left, right) = render(&mut state, (0.6 * RATE) as usize);
    let before = mono(&left, &right);
    note_on(&mut state, 7, 71, 0.8);
    let (left, right) = render(&mut state, 128);
    let after = mono(&left, &right);
    let inside = steepest(tail(&before, 0.05));
    let across = steepest(&[&before[before.len() - 1..], &after[..]].concat());
    assert!(across < inside * 2.0, "inside {} across {}", inside, across);
}
