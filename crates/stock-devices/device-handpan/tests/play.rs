//! Tones ring in tune and end, the hands stay on the instrument.

use device_handpan::hands::{Hands, FIELDS};
use device_handpan::tone::{Kind, Params, Tone, CONTROL};

const RATE: f32 = 48_000.0;

fn render(tone: &mut Tone, seconds: f32) -> Vec<f32> {
    let frames = (seconds * RATE) as usize;
    let (mut left, mut right) = (vec![0.0; frames], vec![0.0; frames]);
    for (left, right) in left.chunks_mut(CONTROL).zip(right.chunks_mut(CONTROL)) {tone.process(1.0, left, right);}
    left
}

fn peak(samples: &[f32]) -> f32 {samples.iter().fold(0.0, |peak, value| peak.max(value.abs()))}

fn at(samples: &[f32], frequency: f32) -> f32 {
    let (cosine, sine) = samples.iter().enumerate().fold((0.0f64, 0.0f64), |(cosine, sine), (index, value)| {
        let angle = core::f64::consts::TAU * frequency as f64 * index as f64 / RATE as f64;
        (cosine + *value as f64 * angle.cos(), sine + *value as f64 * angle.sin())
    });
    (cosine.hypot(sine) / samples.len() as f64) as f32
}

fn tone(params: Params, frequency: f32) -> Tone {
    // SAFETY: the engine hands out a zeroed state as well, `init` fills it
    let mut tone: Tone = unsafe {core::mem::zeroed()};
    tone.init(1, params, RATE);
    tone.set_pitch(frequency, 0.0);
    tone
}

#[test]
fn every_corner_is_audible_bounded_and_ends() {
    for kind in [Kind::Pan, Kind::Tongue] {
        for corner in 0..8 {
            let bit = |index: usize| (corner >> index & 1) as f32;
            for frequency in [73.0, 220.0, 1100.0] {
                let mut tone = tone(Params {kind, touch: bit(0), ring: bit(1) * 0.5, shimmer: bit(2)}, frequency);
                tone.strike(1.0);
                let loudest = peak(&render(&mut tone, 0.5));
                assert!(loudest > 0.05 && loudest < 0.9, "{kind:?} {corner} {frequency} {loudest}");
                render(&mut tone, 40.0);
                assert!(tone.is_silent(), "{kind:?} {corner} {frequency} {}", tone.loudness());
            }
        }
    }
}

#[test]
fn a_pan_has_its_octave_and_twelfth_and_a_tongue_hardly() {
    let share = |kind: Kind| {
        let mut tone = tone(Params {kind, touch: 0.35, ring: 0.5, shimmer: 0.0}, 220.0);
        tone.strike(0.7);
        let samples = render(&mut tone, 1.0);
        let lowest = at(&samples, 220.0);
        (at(&samples, 440.0) / lowest, at(&samples, 660.0) / lowest)
    };
    let (pan_octave, pan_twelfth) = share(Kind::Pan);
    let (tongue_octave, _) = share(Kind::Tongue);
    assert!(pan_octave > 0.25 && pan_octave < 0.9 && pan_twelfth > 0.06, "{pan_octave} {pan_twelfth}");
    assert!(tongue_octave < pan_octave * 0.5, "{tongue_octave}");
}

#[test]
fn a_harder_strike_is_brighter() {
    let bright = |velocity: f32| {
        let mut tone = tone(Params {kind: Kind::Pan, touch: 0.5, ring: 0.5, shimmer: 0.0}, 220.0);
        tone.strike(velocity);
        let samples = render(&mut tone, 0.5);
        at(&samples, 660.0) / at(&samples, 220.0)
    };
    assert!(bright(1.0) > bright(0.2) * 1.15);
}

#[test]
fn hands_wander_over_all_fields_and_rest() {
    // SAFETY: as above
    let mut hands: Hands = unsafe {core::mem::zeroed()};
    hands.init();
    for (pace, least, most) in [(0.0, 10, 40), (1.0, 130, 420)] {
        hands.rest();
        let touches: Vec<_> = (0..6000).filter_map(|_| hands.next(0.01, pace)).collect();
        assert!((least..most).contains(&touches.len()), "{pace} {}", touches.len());
        assert_eq!(touches[0].field, 0);
        assert!(touches.iter().all(|touch| touch.field < FIELDS && touch.second.unwrap_or(0) < FIELDS && touch.velocity > 0.3 && touch.velocity < 0.8));
        if pace == 1.0 {assert!((0..FIELDS).all(|field| touches.iter().any(|touch| touch.field == field)));}
    }
}
