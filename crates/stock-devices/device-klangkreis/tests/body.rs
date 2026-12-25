//! Bowls, gong and cymbals ring at their pitch, beat, end, and sing when they are rubbed.

use device_klangkreis::body::{Body, Kind, Params, Shape, CONTROL};

const RATE: f32 = 48_000.0;
const KINDS: [(Kind, f32); 7] = [
    (Kind::Deep, 130.0), (Kind::Bowl, 220.0), (Kind::Small, 587.0), (Kind::Crystal, 261.0), (Kind::Gong, 65.0), (Kind::Cymbals, 1568.0),
    (Kind::Strings, 65.0)
];

fn body(kind: Kind, frequency: f32, params: Params) -> Body {
    // SAFETY: the engine hands out a zeroed state as well, `init` fills it
    let mut body: Body = unsafe {core::mem::zeroed()};
    body.init(Shape {kind, frequency, ring: 4.0, swell: 2.5, panning: 0.0}, RATE);
    body.set_params(params);
    body
}

fn render(body: &mut Body, rub: f32, seconds: f32, chunk: usize) -> Vec<f32> {
    let frames = (seconds * RATE) as usize;
    let (mut left, mut right) = (vec![0.0; frames], vec![0.0; frames]);
    for (left, right) in left.chunks_mut(chunk).zip(right.chunks_mut(chunk)) {body.process(rub, 1.0, left, right);}
    left
}

fn peak(samples: &[f32]) -> f32 {samples.iter().fold(0.0, |peak, value| peak.max(value.abs()))}

fn frequency(samples: &[f32]) -> f32 {
    samples.windows(2).filter(|pair| pair[0] <= 0.0 && pair[1] > 0.0).count() as f32 * RATE / samples.len() as f32
}

#[test]
fn every_corner_is_audible_bounded_and_ends() {
    let corners = KINDS.iter().flat_map(|kind| (0..16).map(move |corner| (*kind, corner)));
    std::thread::scope(|scope| for ((kind, pitch), corner) in corners {
        scope.spawn(move || {
            let bit = |index: usize| (corner >> index & 1) as f32;
            let params = Params {transpose: bit(0) * 24.0 - 12.0, beating: bit(1), decay: bit(2), mallet: bit(3), swell: 1.0};
            let mut body = body(kind, pitch, params);
            body.strike(1.0);
            let loudest = peak(&render(&mut body, 0.0, 1.0, CONTROL));
            assert!(loudest > 0.05 && loudest < 1.2, "{kind:?} {corner} {loudest}");
            render(&mut body, 0.0, 30.0, CONTROL);
            assert!(body.is_silent(), "{kind:?} {corner} {}", body.loudness());
        });
    });
}

#[test]
fn a_strike_starts_without_a_jump() {
    for (kind, pitch) in KINDS {
        let mut body = body(kind, pitch, Params::default());
        body.strike(1.0);
        let samples = render(&mut body, 0.0, 0.01, CONTROL);
        println!("{kind:?} first {:?}", &samples[..3]);
        assert!(samples[0].abs() < 0.03, "{kind:?} {}", samples[0]);
    }
}

#[test]
fn rubbing_swells_slowly_to_the_pitch_and_holds() {
    for (kind, pitch) in KINDS {
        let mut body = body(kind, pitch, Params {beating: 0.0, ..Params::default()});
        let start = peak(&render(&mut body, 0.8, 0.2, CONTROL));
        render(&mut body, 0.8, 8.0, CONTROL);
        let held = render(&mut body, 0.8, 1.0, CONTROL);
        println!("{kind:?} {start:.4} {:.3}", peak(&held));
        assert!(peak(&held) > 0.05 && peak(&held) < 0.9 && start < peak(&held) * 0.3, "{kind:?} {start} {}", peak(&held));
        render(&mut body, 0.8, 60.0, CONTROL);
        assert!(peak(&render(&mut body, 0.8, 1.0, CONTROL)) < 0.9);
        if kind == Kind::Bowl {assert!((frequency(&held) / pitch - 1.0).abs() < 0.02, "{}", frequency(&held));}
    }
}

#[test]
fn a_bowl_beats_with_the_knob() {
    let swing = |beating| {
        let mut body = body(Kind::Bowl, 220.0, Params {beating, mallet: 0.0, decay: 1.0, ..Params::default()});
        body.strike(0.3);
        render(&mut body, 0.0, 1.0, CONTROL);
        let samples = render(&mut body, 0.0, 2.0, CONTROL);
        let levels: Vec<f32> = samples.chunks(2400).map(peak).collect();
        levels.iter().fold(f32::MAX, |low, level| low.min(*level)) / peak(&levels)
    };
    println!("{} {}", swing(0.0), swing(0.5));
    assert!(swing(0.5) < swing(0.0) * 0.5);
}

#[test]
fn short_blocks_sound_like_long_ones() {
    let level = |chunk| {
        let mut body = body(Kind::Bowl, 220.0, Params::default());
        body.strike(1.0);
        render(&mut body, 0.0, 1.0, chunk);
        body.loudness()
    };
    assert!((level(5) / level(CONTROL) - 1.0).abs() < 0.05, "{} {}", level(5), level(CONTROL));
}

#[test]
fn a_hand_ends_it() {
    let mut body = body(Kind::Gong, 65.0, Params::default());
    body.strike(1.0);
    assert!(peak(&render(&mut body, 0.0, 0.5, CONTROL)) > 0.05);
    body.damp();
    render(&mut body, 0.0, 1.5, CONTROL);
    assert!(body.is_silent());
}

#[test]
fn a_slow_swell_takes_longer() {
    let after = |swell| {
        let mut body = body(Kind::Bowl, 220.0, Params {swell, ..Params::default()});
        render(&mut body, 0.8, 1.5, CONTROL);
        body.loudness()
    };
    assert!(after(0.25) < after(1.0) * 0.6, "{} {}", after(0.25), after(1.0));
}

#[test]
fn a_gong_has_a_deep_tone() {
    let mut body = body(Kind::Gong, 65.0, Params {beating: 0.0, ..Params::default()});
    body.strike(0.8);
    render(&mut body, 0.0, 0.2, CONTROL);
    let samples = render(&mut body, 0.0, 1.0, CONTROL);
    let energy = |frequency: f32| {
        let (sine, cosine) = samples.iter().enumerate().fold((0.0, 0.0), |(sine, cosine), (index, value)| {
            let angle = std::f32::consts::TAU * (frequency * index as f32 / RATE).fract();
            (sine + value * angle.sin(), cosine + value * angle.cos())
        });
        (sine * sine + cosine * cosine) * 2.0 / RATE
    };
    let all: f32 = samples.iter().map(|value| value * value).sum();
    let harmonic: f32 = (1..=4).map(|index| energy(65.0 * index as f32)).sum();
    assert!(harmonic > all * 0.7, "{harmonic} {all}");
}
