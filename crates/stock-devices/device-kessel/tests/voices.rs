//! Every sound is audible, bounded, ends, and starts without a jump when it cuts itself.

use device_kessel::pattern::channel_of;
use device_kessel::voices::{Params, Voices, CLAP, CLOSED, KICK, LOW, OPEN};

const RATE: f32 = 48_000.0;

fn render(voices: &mut Voices, seconds: f32) -> Vec<f32> {
    let mut output = vec![0.0; (seconds * RATE) as usize];
    for chunk in output.chunks_mut(128) {voices.process(&Params::default(), chunk);}
    output
}

fn peak(samples: &[f32]) -> f32 {samples.iter().fold(0.0, |peak, value| peak.max(value.abs()))}

#[test]
fn every_sound_is_audible_bounded_and_ends() {
    for key in [36, 38, 41, 45, 48, 37, 39, 56, 49, 46, 42, 64, 63, 62, 75, 70] {
        let (channel, second) = channel_of(key).expect("a mapped key");
        let mut voices = Voices::new(RATE);
        voices.trigger(channel, second, 1.0, &Params::default());
        let samples = render(&mut voices, 6.0);
        let energy = samples.iter().map(|value| value * value).sum::<f32>();
        let crossings = samples[..4800].windows(2).filter(|pair| pair[0] * pair[1] < 0.0).count();
        println!("key {key}: peak {:.3} energy {energy:.1} brightness {} Hz", peak(&samples), crossings * 5);
        assert!(peak(&samples) > 0.1 && peak(&samples) < 1.0, "key {key} peaks at {}", peak(&samples));
        assert!(voices.is_silent(), "key {key} never ends");
    }
}

#[test]
fn a_repeated_kick_does_not_jump() {
    let mut voices = Voices::new(RATE);
    let params = Params {kick_tone: 0.0, kick_decay: 1.0, ..Params::default()};
    voices.trigger(LOW, false, 1.0, &params);
    let before = render(&mut voices, 0.0131);
    voices.trigger(LOW, false, 1.0, &params);
    let after = render(&mut voices, 0.001);
    assert!((after[0] - before[before.len() - 1]).abs() < 0.06);
    voices.trigger(KICK, false, 1.0, &params);
    assert!(!voices.is_silent());
}

#[test]
fn the_closed_hat_closes_the_open_one() {
    let mut voices = Voices::new(RATE);
    voices.trigger(OPEN, false, 1.0, &Params::default());
    render(&mut voices, 0.02);
    let mut closed = Voices::new(RATE);
    closed.trigger(OPEN, false, 1.0, &Params::default());
    render(&mut closed, 0.02);
    closed.trigger(CLOSED, false, 0.0, &Params::default());
    assert!(peak(&render(&mut closed, 0.1)[2400..]) < 0.2 * peak(&render(&mut voices, 0.1)[2400..]));
}

#[test]
fn the_clap_has_several_onsets() {
    let mut voices = Voices::new(RATE);
    voices.trigger(CLAP, false, 1.0, &Params::default());
    let samples = render(&mut voices, 0.05);
    let level = |milliseconds: f32| {
        let start = (milliseconds * RATE / 1000.0) as usize;
        samples[start..start + 120].iter().map(|value| value.abs()).sum::<f32>()
    };
    assert!(level(11.0) > level(7.5) && level(21.5) > level(18.0) && level(32.0) > level(28.5));
}
