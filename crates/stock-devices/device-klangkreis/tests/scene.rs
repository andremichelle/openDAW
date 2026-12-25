//! What pours, rolls, tinkles and beats is heard, stays bounded, ends and can be damped.

use device_klangkreis::body::{Params, CONTROL};
use device_klangkreis::scene::{Kind, Motion, Scene};

const RATE: f32 = 48_000.0;
const KINDS: [(Kind, f32); 4] = [(Kind::Rain, 2600.0), (Kind::Ocean, 2000.0), (Kind::Chimes, 523.25), (Kind::Drum, 98.0)];

fn scene(kind: Kind, frequency: f32, params: Params) -> Scene {
    // SAFETY: the engine hands out a zeroed state as well, `init` fills it
    let mut scene: Scene = unsafe {core::mem::zeroed()};
    scene.init(kind, frequency, 0.0, RATE);
    scene.set_params(params);
    scene
}

fn render(scene: &mut Scene, speed: f32, steady: Option<f32>, seconds: f32) -> Vec<f32> {
    let frames = (seconds * RATE) as usize;
    let (mut left, mut right) = (vec![0.0; frames], vec![0.0; frames]);
    for (left, right) in left.chunks_mut(CONTROL).zip(right.chunks_mut(CONTROL)) {scene.process(Motion {speed, steady}, 1.0, left, right);}
    left
}

fn peak(samples: &[f32]) -> f32 {samples.iter().fold(0.0, |peak, value| peak.max(value.abs()))}

#[test]
fn every_corner_is_audible_bounded_and_ends() {
    let corners = KINDS.iter().flat_map(|kind| (0..8).map(move |corner| (*kind, corner)));
    std::thread::scope(|scope| for ((kind, frequency), corner) in corners {
        scope.spawn(move || {
            let bit = |index: usize| (corner >> index & 1) as f32;
            let mut scene = scene(kind, frequency, Params {transpose: bit(0) * 24.0 - 12.0, decay: bit(1), mallet: bit(2), ..Params::default()});
            scene.strike(1.0);
            let loudest = peak(&render(&mut scene, 0.0, None, 2.0));
            assert!(loudest > 0.02 && loudest < 1.2, "{kind:?} {corner} {loudest}");
            let moved = peak(&render(&mut scene, 1.0, None, 6.0));
            assert!(moved > 0.02 && moved < 1.2, "{kind:?} {corner} {moved}");
            render(&mut scene, 0.0, None, 60.0);
            assert!(scene.is_silent(), "{kind:?} {corner} {}", scene.loudness());
        });
    });
}

#[test]
fn a_hand_ends_it() {
    for (kind, frequency) in KINDS {
        let mut scene = scene(kind, frequency, Params::default());
        scene.strike(1.0);
        render(&mut scene, 0.0, None, 1.0);
        scene.damp();
        render(&mut scene, 0.0, None, 1.5);
        assert!(scene.is_silent(), "{kind:?} {}", scene.loudness());
    }
}

#[test]
fn a_drum_left_alone_keeps_its_beat_while_it_breathes() {
    let beats = |speed: f32| {
        let mut scene = scene(Kind::Drum, 98.0, Params {decay: 0.0, ..Params::default()});
        let samples = render(&mut scene, speed, Some(0.5), 10.0);
        let levels: Vec<f32> = samples.chunks(2400).map(peak).collect();
        levels.windows(2).filter(|pair| pair[1] > pair[0] * 1.8).count()
    };
    assert_eq!(beats(0.5), beats(0.25));
    assert!((10..14).contains(&beats(0.5)), "{}", beats(0.5));
}
