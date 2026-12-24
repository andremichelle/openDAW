//! The built in sounds are audible, and a part plays its sample as its knobs say.

use device_schnipsel::sounds::{self, render, SOUND_COUNT};
use device_schnipsel::tones::{range, Rendering, TONE_COUNT};
use device_schnipsel::voice::{Knobs, Trigger, Voice, DECAY, DEFAULTS, HI_CUT, LENGTH, LEVEL, PAN, PITCH_INT, SPEED, START};

const RATE: f32 = 48_000.0;
const PLAIN: Trigger = Trigger {velocity: 1.0, backwards: false, looped: false, delay: 0.0, order: 1, note: None};

fn with(changes: &[(usize, f32)]) -> Knobs {
    let mut knobs = DEFAULTS;
    knobs[LEVEL] = 1.0;
    for (knob, value) in changes {knobs[*knob] = *value;}
    knobs
}

fn play(sample: &[f32], trigger: Trigger, knobs: &Knobs, frames: usize) -> [Vec<f32>; 2] {
    let mut voice = Voice::new();
    voice.start(trigger);
    let [mut left, mut right] = [vec![0.0; frames], vec![0.0; frames]];
    for (left, right) in left.chunks_mut(128).zip(right.chunks_mut(128)) {
        voice.process(knobs, false, [sample, sample], 1.0, RATE, [left, right]);
    }
    [left, right]
}

fn sine(frames: usize) -> Vec<f32> {(0..frames).map(|frame| (frame as f32 * 440.0 / RATE * core::f32::consts::TAU).sin() * 0.5).collect()}
fn ramp(frames: usize) -> Vec<f32> {(0..frames).map(|frame| frame as f32 / frames as f32).collect()}
fn peak(samples: &[f32]) -> f32 {samples.iter().fold(0.0, |peak, value| peak.max(value.abs()))}
fn frequency(samples: &[f32]) -> f32 {
    samples.windows(2).filter(|pair| pair[0] <= 0.0 && pair[1] > 0.0).count() as f32 * RATE / samples.len() as f32
}

#[test]
fn every_sound_is_audible_and_ends() {
    for index in 0..SOUND_COUNT {
        let count = sounds::range(index).len();
        let mut frames = vec![0i16; count];
        let started = std::time::Instant::now();
        render(index, &mut frames);
        let took = started.elapsed().as_secs_f32() * 1000.0;
        let level = frames[..count].iter().map(|value| value.unsigned_abs()).max().unwrap_or(0) as f32 / 32768.0;
        let loud = frames[..count].iter().map(|value| (*value as f64 / 32768.0).powi(2)).sum::<f64>().sqrt();
        println!("{index}: {count} frames, peak {level:.2}, energy {loud:.1}, {took:.1} ms");
        assert!((0.35..0.99).contains(&level), "sound {index} peaks at {level}");
        assert!(frames[count - 1].abs() < 300, "sound {index} ends at {}", frames[count - 1]);
    }
}

#[test]
fn every_tone_is_audible_wide_and_ends() {
    let mut failures = Vec::new();
    for index in 0..TONE_COUNT {
        let [mut left, mut right] = [vec![0i16; range(index).len()], vec![0i16; range(index).len()]];
        let mut rendering = Rendering::new(index);
        let started = std::time::Instant::now();
        while !rendering.advance([&mut left, &mut right], 512) {}
        let took = started.elapsed().as_secs_f32() * 1000.0;
        let level = left.iter().chain(right.iter()).map(|value| value.unsigned_abs()).max().unwrap_or(0) as f32 / 32768.0;
        let loud = left.iter().map(|value| (*value as f64 / 32768.0).powi(2)).sum::<f64>().sqrt() / (left.len() as f64).sqrt();
        let early = left[..1_600].iter().map(|value| value.unsigned_abs()).max().unwrap_or(0) as f32 / 32768.0;
        println!("{index}: peak {level:.2}, rms {loud:.3}, start {early:.2}, {took:.1} ms");
        if let Ok(folder) = std::env::var("TONES") {
            let bytes: Vec<u8> = left.iter().zip(right.iter()).flat_map(|(left, right)| [left.to_le_bytes(), right.to_le_bytes()].concat()).collect();
            std::fs::write(format!("{folder}/{index}.raw"), bytes).expect("written");
        }
        if !(0.3..0.98).contains(&level) || left[left.len() - 1].abs() > 30 {failures.push((index, level, left[left.len() - 1]));}
    }
    assert!(failures.is_empty(), "{failures:?}");
}

#[test]
fn speed_and_the_pitch_envelope_transpose() {
    let sample = sine(96_000);
    let plain = frequency(&play(&sample, PLAIN, &with(&[]), 24_000)[0]);
    let high = frequency(&play(&sample, PLAIN, &with(&[(SPEED, 12.0)]), 24_000)[0]);
    let bent = frequency(&play(&sample, PLAIN, &with(&[(PITCH_INT, -1.0 / 3.0), (6, 1.0)]), 24_000)[0]);
    assert!((plain - 440.0).abs() < 5.0 && (high - 880.0).abs() < 5.0 && (bent - 220.0).abs() < 5.0, "{plain} {high} {bent}");
}

#[test]
fn start_length_reverse_and_loop_choose_what_plays() {
    let sample = ramp(10_000);
    let part = with(&[(START, 0.5), (LENGTH, 0.2)]);
    let [forward, _] = play(&sample, PLAIN, &part, 6_000);
    assert!((forward[1_000] - 0.6).abs() < 0.01 && peak(&forward[3_000..]) < 0.001, "{}", forward[1_000]);
    let [backward, _] = play(&sample, Trigger {backwards: true, ..PLAIN}, &part, 6_000);
    assert!((backward[500] - 0.65).abs() < 0.01 && backward[1_500] < backward[500] && peak(&backward[3_000..]) < 0.001);
    let [looped, _] = play(&sample, Trigger {looped: true, ..PLAIN}, &part, 6_000);
    assert!((looped[5_000] - 0.6).abs() < 0.01, "{}", looped[5_000]);
    let [late, _] = play(&sample, Trigger {delay: 0.05, ..PLAIN}, &part, 6_000);
    assert!(peak(&late[..2_300]) < 0.001 && peak(&late) > 0.5);
}

#[test]
fn pan_decay_and_cut_shape_it() {
    let sample = sine(48_000);
    let [left, right] = play(&sample, PLAIN, &with(&[(PAN, 1.0)]), 4_000);
    assert!(peak(&left) < 0.001 && peak(&right) > 0.4);
    let [short, _] = play(&sample, PLAIN, &with(&[(DECAY, 0.2)]), 24_000);
    assert!(peak(&short[..500]) > 0.3 && peak(&short[12_000..]) < 0.001);
    let [dark, _] = play(&sample, PLAIN, &with(&[(HI_CUT, 0.0)]), 24_000);
    assert!(peak(&dark[4_000..]) < 0.05);
}

#[test]
fn a_new_start_does_not_jump() {
    let sample = vec![0.8f32; 48_000];
    let knobs = with(&[]);
    let mut voice = Voice::new();
    let [mut left, mut right] = [vec![0.0; 2_048], vec![0.0; 2_048]];
    for (index, (left, right)) in left.chunks_mut(512).zip(right.chunks_mut(512)).enumerate() {
        if index == 0 {voice.start(PLAIN);}
        if index == 2 {voice.fade_out();}
        voice.process(&knobs, false, [&sample, &sample], 1.0, RATE, [left, right]);
    }
    let jump = left[600..].windows(2).map(|pair| (pair[1] - pair[0]).abs()).fold(0.0, f32::max);
    assert!(jump < 0.02 && peak(&left[1_600..]) < 0.001, "{jump}");
}
