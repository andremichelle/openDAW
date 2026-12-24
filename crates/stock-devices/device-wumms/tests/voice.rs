//! The kick is audible and bounded at every knob setting, ends, falls to its pitch and starts without a jump.

use device_wumms::voice::{Hit, Knobs, Voice, ATTACK, BEND, COLOUR, DECAY, DEFAULTS, DRIVE, LEVEL, PITCH, TIME, TONE};

const RATE: f32 = 48_000.0;
const HIT: Hit = Hit {note: 0.0, velocity: 1.0, gate: 0.2, legato: false, reverse: false};

fn render(voice: &mut Voice, knobs: &Knobs, sustain: bool, seconds: f32) -> Vec<f32> {
    let mut output = vec![0.0; (seconds * RATE) as usize];
    for chunk in output.chunks_mut(128) {voice.process(knobs, 0.0, sustain, chunk);}
    output
}

fn hit(knobs: &Knobs, hit: Hit, sustain: bool, seconds: f32) -> Vec<f32> {
    let mut voice = Voice::new(RATE);
    voice.trigger(hit);
    render(&mut voice, knobs, sustain, seconds)
}

fn peak(samples: &[f32]) -> f32 {samples.iter().fold(0.0, |peak, value| peak.max(value.abs()))}

fn frequency(samples: &[f32]) -> f32 {
    samples.windows(2).filter(|pair| pair[0] <= 0.0 && pair[1] > 0.0).count() as f32 * RATE / samples.len() as f32
}

fn with(changes: &[(usize, f32)]) -> Knobs {
    let mut knobs = DEFAULTS;
    for (knob, value) in changes {knobs[*knob] = *value;}
    knobs
}

const CLEAN: [(usize, f32); 4] = [(LEVEL, 0.0), (DRIVE, 0.0), (TONE, 1.0), (DECAY, 1.0)];

#[test]
fn every_corner_is_audible_and_bounded() {
    let default = peak(&hit(&DEFAULTS, HIT, false, 1.0));
    println!("default peak {default:.3}");
    assert!(default > 0.4 && default < 1.0, "{default}");
    for corner in 0..512 {
        let knobs: Knobs = core::array::from_fn(|knob| {
            let value = (corner >> knob & 1) as f32;
            if knob == PITCH {value * 60.0} else {value}
        });
        let level = peak(&hit(&knobs, HIT, false, 0.5));
        assert!(level.is_finite() && level < 2.0, "corner {corner:b} peaks at {level}");
    }
}

#[test]
fn it_ends() {
    let mut voice = Voice::new(RATE);
    voice.trigger(HIT);
    render(&mut voice, &with(&[(DECAY, 1.0), (ATTACK, 1.0)]), false, 16.0);
    assert!(voice.is_silent());
}

#[test]
fn it_falls_to_its_pitch_and_reverse_rises_to_it() {
    let mut changes = CLEAN.to_vec();
    changes.extend([(PITCH, 24.0), (BEND, 0.5), (TIME, 0.5)]);
    let knobs = with(&changes);
    let falling = hit(&knobs, HIT, false, 1.0);
    let rising = hit(&knobs, Hit {reverse: true, ..HIT}, false, 1.0);
    let early = |samples: &[f32]| frequency(&samples[..2400]);
    assert!(early(&falling) > 180.0, "{}", early(&falling));
    assert!(early(&rising) < 100.0, "{}", early(&rising));
    for samples in [&falling, &rising] {
        let end = frequency(&samples[24_000..48_000]);
        assert!((end - 110.0).abs() < 4.0, "ends at {end}");
    }
}

#[test]
fn sustain_holds_until_the_gate_closes() {
    let knobs = with(&[(DECAY, 0.3)]);
    let short = hit(&knobs, HIT, false, 0.4);
    let held = hit(&knobs, HIT, true, 0.8);
    let window = 7200..9600;
    assert!(peak(&held[window.clone()]) > peak(&short[window]) * 3.0);
    assert!(peak(&held[28_000..]) < 0.1);
}

#[test]
fn a_slide_glides_without_a_new_attack() {
    let mut changes = CLEAN.to_vec();
    changes.extend([(PITCH, 24.0), (BEND, 1.0), (TIME, 0.0)]);
    let knobs = with(&changes);
    let mut voice = Voice::new(RATE);
    voice.trigger(HIT);
    let before = render(&mut voice, &knobs, false, 0.2);
    voice.trigger(Hit {note: 12.0, legato: true, ..HIT});
    let after = render(&mut voice, &knobs, false, 0.6);
    assert!(peak(&after[..4800]) <= peak(&before[4800..]) * 1.02);
    assert!((frequency(&after[14_400..28_800]) - 220.0).abs() < 6.0);
}

#[test]
fn a_repeated_hit_does_not_jump() {
    let mut changes = CLEAN.to_vec();
    changes.extend([(BEND, 0.0), (ATTACK, 0.2)]);
    let knobs = with(&changes);
    for offset in [500, 777, 1300, 2100] {
        let mut voice = Voice::new(RATE);
        voice.trigger(HIT);
        let before = render(&mut voice, &knobs, false, offset as f32 / RATE);
        voice.trigger(HIT);
        let after = render(&mut voice, &knobs, false, 0.01);
        assert!((after[0] - before[before.len() - 1]).abs() < 0.05);
    }
}

#[test]
fn the_pulse_brightens_with_its_colour() {
    let click = |colour: f32| {
        let samples = hit(&with(&[(COLOUR, colour), (LEVEL, 1.0), (DRIVE, 0.0), (TONE, 1.0), (BEND, 0.0)]), HIT, false, 0.02);
        samples.windows(2).fold(0.0f32, |steepest, pair| steepest.max((pair[1] - pair[0]).abs()))
    };
    assert!(click(1.0) > click(0.0) * 4.0);
}
