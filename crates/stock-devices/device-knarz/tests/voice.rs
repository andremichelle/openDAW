//! The bass is audible and bounded at every setting, plays in tune, opens its filter, slides and ends.

use device_knarz::voice::{Params, Voice, ALL};

const RATE: f32 = 48_000.0;

fn render(voice: &mut Voice, params: &Params, seconds: f32) -> Vec<f32> {
    let mut output = vec![0.0; (seconds * RATE) as usize];
    for chunk in output.chunks_mut(128) {voice.process(params, chunk);}
    output
}

fn play(params: &Params, note: f32, gate: f32, seconds: f32) -> Vec<f32> {
    let mut voice = Voice::new(RATE);
    voice.trigger(ALL, note, gate, false, params);
    render(&mut voice, params, seconds)
}

fn peak(samples: &[f32]) -> f32 {samples.iter().fold(0.0, |peak, value| peak.max(value.abs()))}
fn brightness(samples: &[f32]) -> f32 {
    let slope: f32 = samples.windows(2).map(|pair| (pair[1] - pair[0]).powi(2)).sum();
    slope / samples.iter().map(|value| value * value).sum::<f32>()
}
fn frequency(samples: &[f32]) -> f32 {
    samples.windows(2).filter(|pair| pair[0] <= 0.0 && pair[1] > 0.0).count() as f32 * RATE / samples.len() as f32
}

// one dark oscillator that holds, so its zero crossings are its pitch
fn plain() -> Params {
    Params {pitch: [0.0; 3], mute: [false, true, true], cutoff: 0.25, peak: 0.0, eg_int: 0.0, sustain: true, ..Params::default()}
}

#[test]
fn every_corner_is_bounded_and_the_default_is_audible() {
    let level = peak(&play(&Params::default(), 24.0, 0.2, 0.5));
    println!("default peak {level:.3}");
    assert!(level > 0.2 && level < 1.0, "{level}");
    for corner in 0..2048 {
        let bit = |index: usize| corner >> index & 1 == 1;
        let unit = |index: usize| if bit(index) {1.0} else {0.0};
        let params = Params {
            peak: unit(0), cutoff: unit(1), attack: unit(2) * 0.5, decay: unit(3), eg_int: unit(4), lfo_rate: unit(5), lfo_int: unit(6),
            square: [bit(7); 3], lfo_amp: bit(8), lfo_pitch: bit(8), lfo_square: bit(9), sustain: bit(10), ..Params::default()
        };
        let level = peak(&play(&params, 36.0, 0.1, 0.2));
        assert!(level.is_finite() && level < 1.0, "corner {corner:b} peaks at {level}");
    }
}

#[test]
fn it_plays_in_tune_and_slides_without_a_new_attack() {
    let params = plain();
    let mut voice = Voice::new(RATE);
    voice.trigger(ALL, 12.0, f32::INFINITY, false, &params);
    let low = render(&mut voice, &params, 1.0);
    assert!((frequency(&low[12_000..]) - 55.0).abs() < 2.0, "{}", frequency(&low[12_000..]));
    voice.trigger(ALL, 24.0, f32::INFINITY, true, &params);
    let high = render(&mut voice, &params, 1.0);
    assert!((frequency(&high[24_000..]) - 110.0).abs() < 3.0, "{}", frequency(&high[24_000..]));
}

#[test]
fn cutoff_and_envelope_open_the_filter() {
    let of = |cutoff, eg_int| brightness(&play(&Params {cutoff, eg_int, peak: 0.0, ..Params::default()}, 24.0, 0.2, 0.2));
    assert!(of(0.9, 0.0) > of(0.2, 0.0) * 2.0);
    assert!(of(0.2, 0.8) > of(0.2, 0.0) * 1.5);
}

#[test]
fn sustain_and_gate_hold_the_note_and_it_ends() {
    let late = 9600..12_000;
    let short = Params {decay: 0.2, ..Params::default()};
    let held = Params {sustain: true, ..short};
    assert!(peak(&play(&held, 24.0, 0.3, 0.3)[late.clone()]) > peak(&play(&short, 24.0, 0.3, 0.3)[late]) * 4.0);
    // without the envelope the gate alone opens the amplifier
    let gate = play(&Params {amp_eg: false, ..short}, 24.0, 0.3, 0.6);
    assert!(peak(&gate[9600..14_000]) > 0.1 && peak(&gate[16_000..]) < 0.001);
    let mut voice = Voice::new(RATE);
    voice.trigger(ALL, 24.0, 0.1, false, &Params::default());
    render(&mut voice, &Params {decay: 1.0, ..Params::default()}, 20.0);
    assert!(voice.is_silent());
}

#[test]
fn oscillators_play_alone() {
    let params = Params {cutoff: 1.0, ..plain()};
    let mut voice = Voice::new(RATE);
    voice.trigger(0b010, 24.0, 0.2, false, &params);
    assert!(peak(&render(&mut voice, &params, 0.1)) < 0.001, "it is muted");
    voice.trigger(0b001, 24.0, 0.2, false, &params);
    assert!(peak(&render(&mut voice, &params, 0.1)) > 0.05);
}
