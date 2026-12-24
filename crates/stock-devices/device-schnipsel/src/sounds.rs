//! The built in drums, each rendered once by its openDrum engine when a part first needs it.

use opendrum::bell::{Bell, BellParams};
use opendrum::clap::{Clap, ClapParams};
use opendrum::cymbal::{Cymbal, CymbalParams};
use opendrum::hat::{Hat, HatParams};
use opendrum::kick::{Kick, KickParams};
use opendrum::perc::{Perc, PercParams};
use opendrum::rim::{Rim, RimParams};
use opendrum::shaker::{Shaker, ShakerParams};
use opendrum::snare::{Snare, SnareParams};
use opendrum::tom::{Tom, TomParams};

const KIND_COUNT: usize = 10;
const KINDS: usize = 7;
pub const SOUND_COUNT: usize = KINDS * KIND_COUNT;
pub const SOUND_RATE: f32 = 48_000.0;
const FRAMES_PER_TENTH: usize = 4_800;
const FADE_FRAMES: usize = 480;
const CHUNK: usize = 128;
// a rumble follows the tempo, a sample can not
const BPM: f32 = 124.0;
/// How loud the loudest moment of every kind is.
const PEAKS: [f32; KINDS] = [0.92, 0.9, 0.86, 0.88, 0.84, 0.86, 0.84];
/// How far every kind is pushed into the ceiling, as a mixed sample is.
const PUSHES: [f32; KINDS] = [1.5, 2.4, 1.4, 2.6, 2.2, 1.8, 1.6];
// room for what is louder before it is levelled
const HEADROOM: f32 = 8_000.0;

const TENTHS: [usize; SOUND_COUNT] = [
    6, 12, 5, 4, 14, 6, 4, 7, 6, 9,
    5, 5, 4, 6, 4, 7, 3, 5, 5, 4,
    6, 6, 5, 8, 9, 5, 5, 6, 4, 8,
    5, 5, 3, 8, 4, 6, 2, 2, 2, 3,
    2, 1, 2, 2, 2, 9, 6, 12, 7, 9,
    15, 18, 12, 13, 14, 16, 12, 7, 16, 12,
    2, 5, 4, 5, 3, 2, 4, 2, 2, 4
];

enum Drum {
    Kick(KickParams), Snare(SnareParams), Tom(TomParams), Clap(ClapParams), Rim(RimParams), Hat(HatParams), Cymbal(CymbalParams),
    Shaker(ShakerParams), Bell(BellParams), Perc(PercParams)
}

fn kick(tune: f32, pitch: f32, sweep: f32, decay: f32, click: f32, tone: f32, drive: f32) -> KickParams {
    KickParams {tune, pitch, sweep, decay, click, tone, drive, drift: 1.0, ..KickParams::default()}
}
fn snare(tune: f32, decay: f32, level: f32, wire_decay: f32, width: f32, click: f32) -> SnareParams {
    SnareParams {tune, decay, level, wire_decay, width, click, ..SnareParams::default()}
}
fn tom(tune: f32, pitch: f32, sweep: f32, decay: f32, noise: f32) -> TomParams {
    TomParams {tune, pitch, sweep, decay, noise, noise_decay: decay * 0.4, drift: 1.0, ..TomParams::default()}
}
fn clap(hands: f32, gap: f32, tone: f32, decay: f32, room: f32, room_decay: f32) -> ClapParams {
    ClapParams {hands, gap, tone, decay, room, room_decay, ..ClapParams::default()}
}
fn hat(tune: f32, color: f32, hold: f32, decay: f32) -> HatParams {HatParams {tune, color, hold, decay, ..HatParams::default()}}
fn cymbal(tune: f32, tone: f32, decay: f32) -> CymbalParams {CymbalParams {tune, tone, decay, ..CymbalParams::default()}}
fn rim(tune: f32, ratio: f32, ring: f32, decay: f32, drive: f32) -> RimParams {RimParams {tune, ratio, ring, decay, drive, ..RimParams::default()}}
fn perc(tune: f32, ratio: f32, index: f32, pitch: f32, sweep: f32, decay: f32) -> PercParams {
    PercParams {tune, ratio, index, pitch, sweep, decay, ..PercParams::default()}
}

// WASM CONTRACT: the order of the labels in schema.json, ten of a kind
fn drum(index: usize) -> Drum {
    use Drum::*;
    match index {
        // kicks, the first follow the hits measured in opendrum-lab
        0 => Kick(KickParams {punch: 0.3, shape: 0.33, skin: 0.3, ..kick(47.5, 27.5, 0.0115, 0.36, 0.35, 3200.0, 3.0)}),
        1 => Kick(KickParams {drift: 5.0, skin: 0.18, ..kick(49.8, 26.8, 0.0027, 1.1, 0.05, 1100.0, 0.5)}),
        2 => Kick(KickParams {punch: 0.2, shape: 0.35, ..kick(47.0, 25.0, 0.012, 0.32, 0.35, 2600.0, 14.0)}),
        3 => Kick(KickParams {punch: 0.4, shape: 0.35, ..kick(49.0, 26.6, 0.0085, 0.2, 0.6, 1800.0, 2.0)}),
        4 => Kick(KickParams {drift: 5.2, punch: -0.12, ..kick(48.0, 27.0, 0.0024, 1.9, 0.03, 900.0, 2.0)}),
        5 => Kick(KickParams {punch: 0.25, shape: 0.35, skin: 0.6, ..kick(51.0, 26.6, 0.0085, 0.4, 0.5, 1400.0, 4.0)}),
        6 => Kick(KickParams {punch: 0.3, shape: 0.3, ..kick(61.0, 28.0, 0.006, 0.17, 0.5, 3600.0, 3.0)}),
        7 => Kick(KickParams {drift: 2.0, ..kick(52.0, 13.0, 0.016, 0.5, 0.02, 700.0, 0.0)}),
        8 => Kick(KickParams {shape: 0.5, ..kick(50.0, 24.0, 0.012, 0.4, 0.4, 2600.0, 22.0)}),
        9 => Kick(KickParams {rumble: 0.55, length: 0.25, bright: 0.2, shape: 0.3, ..kick(45.0, 24.0, 0.012, 0.32, 0.3, 2400.0, 8.0)}),
        // snares
        10 => Snare(SnareParams {ratio: 1.75, pitch: 9.0, sweep: 0.011, ..snare(188.0, 0.16, -5.0, 0.24, 0.6, 0.3)}),
        11 => Snare(SnareParams {ratio: 1.97, balance: 0.35, pitch: 3.0, sweep: 0.004, ..snare(172.0, 0.2, -9.0, 0.2, 0.35, 0.1)}),
        12 => Snare(SnareParams {pitch: 10.0, tone: 6000.0, ..snare(214.0, 0.12, -5.0, 0.18, 0.7, 0.5)}),
        13 => Snare(SnareParams {pitch: 10.0, drive: 10.0, skin: 0.4, ..snare(168.0, 0.26, -4.0, 0.34, 0.5, 0.4)}),
        14 => Snare(SnareParams {pitch: 12.0, sweep: 0.006, tone: 6500.0, ..snare(240.0, 0.08, -5.0, 0.14, 0.6, 0.6)}),
        15 => Snare(SnareParams {balance: 0.2, pitch: 2.0, punch: -0.3, curve: -0.5, ..snare(155.0, 0.1, -4.0, 0.45, 0.8, 0.0)}),
        16 => Snare(SnareParams {pitch: 9.0, tone: 7500.0, ..snare(290.0, 0.07, -7.0, 0.08, 0.5, 0.7)}),
        17 => Snare(SnareParams {skin: 0.7, pitch: 6.0, ..snare(196.0, 0.4, -9.0, 0.22, 0.45, 0.3)}),
        18 => Snare(SnareParams {drive: 18.0, shape: 0.4, pitch: 11.0, tone: 2600.0, ..snare(152.0, 0.2, -4.0, 0.2, 0.4, 0.4)}),
        19 => Rim(rim(476.0, 3.6, 0.15, 0.03, 6.0)),
        // toms
        20 => Tom(tom(110.0, 5.0, 0.02, 0.5, -28.0)),
        21 => Tom(tom(146.0, 5.0, 0.02, 0.45, -28.0)),
        22 => Tom(tom(196.0, 5.0, 0.018, 0.38, -28.0)),
        23 => Tom(TomParams {drift: 1.5, sub: 0.2, ..tom(82.0, 4.0, 0.04, 0.72, -26.0)}),
        24 => Tom(TomParams {sub: 0.3, drive: 6.0, ..tom(65.0, 6.0, 0.03, 0.85, -26.0)}),
        25 => Tom(tom(130.0, 19.0, 0.05, 0.42, -40.0)),
        26 => Tom(tom(175.0, 19.0, 0.05, 0.4, -40.0)),
        27 => Tom(TomParams {shape: 0.4, drive: 12.0, ..tom(98.0, 14.0, 0.02, 0.45, -22.0)}),
        28 => Tom(TomParams {top: 0.3, length: 0.05, ..tom(262.0, 2.0, 0.018, 0.26, -34.0)}),
        29 => Tom(TomParams {top: 0.35, ratio: 1.5, ..tom(73.0, 2.0, 0.05, 0.75, -20.0)}),
        // claps and snaps
        30 => Clap(clap(4.0, 0.0115, 1000.0, 0.027, -4.0, 0.25)),
        31 => Clap(ClapParams {last: 0.7, snap: 0.4, ..clap(4.0, 0.0105, 1250.0, 0.03, -5.0, 0.3)}),
        32 => Clap(clap(3.0, 0.009, 1500.0, 0.02, -14.0, 0.1)),
        33 => Clap(ClapParams {spread: 0.5, tail: 0.5, resonance: 0.4, ..clap(6.0, 0.013, 900.0, 0.03, -1.0, 0.6)}),
        34 => Clap(ClapParams {snap: 0.6, ..clap(3.0, 0.01, 2100.0, 0.02, -7.0, 0.18)}),
        35 => Clap(ClapParams {drive: 14.0, ..clap(5.0, 0.0125, 850.0, 0.03, -4.0, 0.3)}),
        36 => Clap(ClapParams {snap: 0.8, resonance: 0.8, ..clap(1.0, 0.01, 2300.0, 0.014, -16.0, 0.08)}),
        37 => Clap(ClapParams {snap: 0.9, resonance: 0.9, ..clap(1.0, 0.01, 2900.0, 0.01, -18.0, 0.06)}),
        38 => Clap(ClapParams {resonance: 0.8, ..clap(2.0, 0.006, 1600.0, 0.018, -14.0, 0.08)}),
        39 => Clap(ClapParams {snap: 0.5, ..clap(1.0, 0.01, 3300.0, 0.04, -10.0, 0.15)}),
        // hats
        40 => Hat(hat(1.0, 7600.0, 0.0, 0.09)),
        41 => Hat(hat(1.0, 8600.0, 0.0, 0.045)),
        42 => Hat(HatParams {spread: 0.4, ..hat(1.2, 8400.0, 0.0, 0.14)}),
        43 => Hat(HatParams {ring: 0.8, reso: 0.35, ..hat(0.86, 5400.0, 0.0, 0.08)}),
        44 => Shaker(ShakerParams {color: 9000.0, attack: 0.004, decay: 0.04, ..ShakerParams::default()}),
        45 => Hat(hat(1.0, 7200.0, 0.03, 0.65)),
        46 => Hat(hat(1.0, 8200.0, 0.02, 0.38)),
        47 => Hat(HatParams {curve: -0.2, ..hat(0.9, 6600.0, 0.05, 1.0)}),
        48 => Hat(HatParams {spread: 0.6, curve: 0.4, ..hat(1.1, 7800.0, 0.02, 0.5)}),
        49 => Hat(HatParams {ring: 0.7, reso: 0.5, ..hat(1.3, 5800.0, 0.03, 0.7)}),
        // cymbals
        50 => Cymbal(cymbal(1.0, 0.3, 1.3)),
        51 => Cymbal(cymbal(0.85, 0.2, 1.7)),
        52 => Cymbal(cymbal(1.25, 0.5, 1.0)),
        53 => Cymbal(cymbal(0.7, 0.1, 1.2)),
        54 => Cymbal(cymbal(1.1, 0.7, 1.3)),
        55 => Cymbal(cymbal(0.94, 0.55, 1.6)),
        56 => Bell(BellParams {tune: 845.0, ratio: 1.527, color: 2600.0, decay: 1.1, ..BellParams::default()}),
        57 => Cymbal(cymbal(1.4, 0.45, 0.6)),
        58 => Cymbal(CymbalParams {attack: 0.04, ..cymbal(1.05, 0.9, 1.6)}),
        59 => Cymbal(cymbal(1.0, 0.5, 1.2)),
        // percussion
        60 => Rim(RimParams {click: 0.4, ..rim(920.0, 1.52, 0.05, 0.022, 3.0)}),
        61 => Bell(BellParams {decay: 0.45, ..BellParams::default()}),
        62 => Tom(tom(230.0, 1.5, 0.01, 0.3, -40.0)),
        63 => Tom(tom(165.0, 1.5, 0.01, 0.42, -38.0)),
        64 => Tom(tom(390.0, 2.0, 0.008, 0.2, -36.0)),
        65 => Shaker(ShakerParams {decay: 0.03, ..ShakerParams::default()}),
        66 => Perc(PercParams {bite: 0.5, ..perc(2850.0, 1.42, 0.22, 0.0, 0.03, 0.36)}),
        67 => Rim(RimParams {balance: 0.0, click: 0.0, cut: 900.0, ..rim(2422.0, 1.02, 0.09, 0.05, 0.0)}),
        68 => Rim(RimParams {balance: 0.35, ..rim(810.0, 1.6, 0.05, 0.03, 0.0)}),
        _ => Perc(PercParams {bite: 0.08, ..perc(120.0, 1.0, 0.25, 46.0, 0.05, 0.36)})
    }
}

/// The one that swells instead of fading.
const REVERSED: usize = 59;

const OFFSETS: [usize; SOUND_COUNT + 1] = {
    let mut offsets = [0; SOUND_COUNT + 1];
    let mut index = 0;
    while index < SOUND_COUNT {
        offsets[index + 1] = offsets[index] + TENTHS[index];
        index += 1;
    }
    offsets
};
/// The frames of all drums together, one after the other.
pub const SOUND_FRAMES: usize = OFFSETS[SOUND_COUNT] * FRAMES_PER_TENTH;

/// Where a drum lies among all frames.
pub fn range(index: usize) -> core::ops::Range<usize> {OFFSETS[index] * FRAMES_PER_TENTH..OFFSETS[index + 1] * FRAMES_PER_TENTH}

/// Writes sound `index`, `output` is as long as its [`range`].
pub fn render(index: usize, output: &mut [i16]) {
    macro_rules! play {
        ($engine:ident, $params:expr $(, $bpm:expr)?) => {{
            let mut engine = $engine::new(SOUND_RATE);
            engine.note_on(0, 1.0, 0.0, &$params);
            for output in output.chunks_mut(CHUNK) {
                let mut chunk = [0.0; CHUNK];
                if !engine.is_silent() {engine.process(&$params, $($bpm,)? &mut chunk[..output.len()]);}
                for (output, value) in output.iter_mut().zip(chunk.iter()) {*output = (*value * HEADROOM) as i16;}
            }
        }};
    }
    match drum(index) {
        Drum::Kick(params) => play!(Kick, params, BPM),
        Drum::Snare(params) => play!(Snare, params),
        Drum::Tom(params) => play!(Tom, params),
        Drum::Clap(params) => play!(Clap, params),
        Drum::Rim(params) => play!(Rim, params),
        Drum::Hat(params) => play!(Hat, params),
        Drum::Cymbal(params) => play!(Cymbal, params),
        Drum::Shaker(params) => play!(Shaker, params),
        Drum::Bell(params) => play!(Bell, params),
        Drum::Perc(params) => play!(Perc, params)
    }
    let frames = output.len();
    let highest = output.iter().map(|value| value.unsigned_abs()).max().unwrap_or(0).max(1) as f32;
    let push = PUSHES[index / KIND_COUNT];
    let level = PEAKS[index / KIND_COUNT] * 32_767.0 / libm::tanhf(push);
    if index == REVERSED {output.reverse();}
    for (frame, value) in output.iter_mut().enumerate() {
        let fade = ((frames - 1 - frame) as f32 / FADE_FRAMES as f32).min(1.0);
        *value = (libm::tanhf(*value as f32 * push / highest) * level * fade) as i16;
    }
}
