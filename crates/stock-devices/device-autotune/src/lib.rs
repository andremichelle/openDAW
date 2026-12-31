//! The Autotune AUDIO-EFFECT device: real-time pitch correction. `dsp::autotune::Autotune` (the
//! control core) detects the input's fundamental, snaps it to the key/scale, and glides the
//! correction; the audible shift runs through the zero-alloc `dsp::psola::Psola` (TD-PSOLA — pitch
//! changes with no doppler / speed-wobble). Per block: feed the input to the core, hand PSOLA the
//! detected period plus `core.current_semitones()` (correction + manual shift), then render.
//!
//! Parameters (`AutotuneDeviceBox`): key `[10]` (linear-integer 0..11, root pitch class), scale `[11]`
//! (linear-integer 0..7, adapter order Chrom/Major/Minor/MajPent/MinPent/Blues/Dorian/Mixo),
//! amount `[12]` (unipolar correction depth, square-law tapered), retune `[13]` (unipolar natural→hard-tune: glide speed +
//! vibrato-flatten depth),
//! shift `[14]` (linear -12..12 semitones, applied additively after the snap), smooth `[15]` (unipolar
//! damping of the correction ratio: rounds note-change transitions, does NOT flatten vibrato — that is the
//! retune knob), follow `[16]` (boolean) replaces key and scale with the project key at the block's position,
//! formant `[17]` (linear -12..12 semitones, vocal-tract formant shift independent of pitch),
//! humanize `[18]` (unipolar natural vibrato retention decoupled from retune speed),
//! vibrato-depth `[19]` (unipolar synthetic vibrato LFO depth, up to ±1 semitone),
//! vibrato-rate `[20]` (linear 1..12 Hz synthetic vibrato LFO rate),
//! harmony-mix `[21]` (unipolar secondary PSOLA synthesis voice blend),
//! harmony-interval `[22]` (linear-integer -12..12 semitones secondary voice interval).

#![cfg_attr(target_family = "wasm", no_std)]

#[cfg(target_family = "wasm")]
use core::panic::PanicInfo;
use abi::{bool_value, float_value, int_value, AudioEffect, Block, ParamValue, Ports};
use dsp::autotune::Autotune;
use dsp::psola::Psola;
use math::value_mapping::{Linear, LinearInteger};

#[cfg(target_family = "wasm")]
#[panic_handler]
fn panic(info: &PanicInfo) -> ! {
    abi::panic_to_host(info)
}

const KEY_FIELD: [u16; 1] = [10];
const SCALE_FIELD: [u16; 1] = [11];
const AMOUNT_FIELD: [u16; 1] = [12];
const RETUNE_FIELD: [u16; 1] = [13];
const SHIFT_FIELD: [u16; 1] = [14];
const SMOOTH_FIELD: [u16; 1] = [15];
const FOLLOW_FIELD: [u16; 1] = [16];
const FORMANT_FIELD: [u16; 1] = [17];
const HUMANIZE_FIELD: [u16; 1] = [18];
const VIBRATO_DEPTH_FIELD: [u16; 1] = [19];
const VIBRATO_RATE_FIELD: [u16; 1] = [20];
const HARMONY_MIX_FIELD: [u16; 1] = [21];
const HARMONY_INTERVAL_FIELD: [u16; 1] = [22];
const TUNER_FIELD: [u16; 1] = [0]; // live tuner telemetry broadcast at address.append(0): [detected_midi, target_note, voiced]

const KEY_MAPPING: LinearInteger = LinearInteger {min: 0, max: 11};
const SCALE_MAPPING: LinearInteger = LinearInteger {min: 0, max: 7};
const AMOUNT_MAPPING: Linear = Linear::unipolar();
const RETUNE_MAPPING: Linear = Linear::unipolar();
const SHIFT_MAPPING: Linear = Linear {min: -12.0, max: 12.0};
const SMOOTH_MAPPING: Linear = Linear::unipolar();
const FORMANT_MAPPING: Linear = Linear {min: -12.0, max: 12.0};
const HUMANIZE_MAPPING: Linear = Linear::unipolar();
const VIBRATO_DEPTH_MAPPING: Linear = Linear::unipolar();
const VIBRATO_RATE_MAPPING: Linear = Linear {min: 1.0, max: 12.0};
const HARMONY_MIX_MAPPING: Linear = Linear::unipolar();
const HARMONY_INTERVAL_MAPPING: LinearInteger = LinearInteger {min: -12, max: 12};

pub struct AutotuneState {
    dsp: Psola,
    core: Autotune,
    key_id: u32,
    scale_id: u32,
    amount_id: u32,
    retune_id: u32,
    shift_id: u32,
    smooth_id: u32,
    follow_id: u32,
    formant_id: u32,
    humanize_id: u32,
    vibrato_depth_id: u32,
    vibrato_rate_id: u32,
    harmony_mix_id: u32,
    harmony_interval_id: u32,
    key: i32,
    scale: i32,
    follow: bool,
    harmony_interval: f32,
    tuner_id: u32,
    tuner_ptr: u32
}

pub struct AutotuneDevice;

fn follow_key(state: &mut AutotuneState, position: f64) {
    if !state.follow {return}
    let harmony = abi::harmony_at(position);
    state.core.set_key(harmony.root);
    state.core.set_mask(harmony.bits as u32);
}

impl AudioEffect for AutotuneDevice {
    type State = AutotuneState;

    fn init(state: &mut AutotuneState, sample_rate: f32) {
        state.dsp.prepare(sample_rate);
        state.core.prepare(sample_rate);
        state.key = 0;
        state.scale = 1;
        state.harmony_interval = 12.0;
        abi::set_latency(dsp::psola::LATENCY_FRAMES);
        state.key_id = abi::bind_parameter(&KEY_FIELD);
        state.scale_id = abi::bind_parameter(&SCALE_FIELD);
        state.amount_id = abi::bind_parameter(&AMOUNT_FIELD);
        state.retune_id = abi::bind_parameter(&RETUNE_FIELD);
        state.shift_id = abi::bind_parameter(&SHIFT_FIELD);
        state.smooth_id = abi::bind_parameter(&SMOOTH_FIELD);
        state.follow_id = abi::bind_parameter(&FOLLOW_FIELD);
        state.formant_id = abi::bind_parameter(&FORMANT_FIELD);
        state.humanize_id = abi::bind_parameter(&HUMANIZE_FIELD);
        state.vibrato_depth_id = abi::bind_parameter(&VIBRATO_DEPTH_FIELD);
        state.vibrato_rate_id = abi::bind_parameter(&VIBRATO_RATE_FIELD);
        state.harmony_mix_id = abi::bind_parameter(&HARMONY_MIX_FIELD);
        state.harmony_interval_id = abi::bind_parameter(&HARMONY_INTERVAL_FIELD);
        state.tuner_id = abi::bind_broadcast(&TUNER_FIELD, 3);
    }

    fn parameter_changed(state: &mut AutotuneState, id: u32, value: ParamValue) {
        if id == state.key_id {
            state.key = int_value(value, &KEY_MAPPING);
            if !state.follow {state.core.set_key(state.key)}
        } else if id == state.scale_id {
            state.scale = int_value(value, &SCALE_MAPPING);
            if !state.follow {state.core.set_scale(state.scale)}
        } else if id == state.follow_id {
            state.follow = bool_value(value);
            if !state.follow {
                state.core.set_key(state.key);
                state.core.set_scale(state.scale);
            }
        } else if id == state.amount_id {
            state.core.set_amount(float_value(value, &AMOUNT_MAPPING));
        } else if id == state.retune_id {
            state.core.set_retune(float_value(value, &RETUNE_MAPPING));
        } else if id == state.shift_id {
            state.core.set_shift(float_value(value, &SHIFT_MAPPING));
        } else if id == state.smooth_id {
            state.core.set_smooth(float_value(value, &SMOOTH_MAPPING));
        } else if id == state.formant_id {
            state.dsp.set_formant_semitones(float_value(value, &FORMANT_MAPPING));
        } else if id == state.humanize_id {
            state.core.set_humanize(float_value(value, &HUMANIZE_MAPPING));
        } else if id == state.vibrato_depth_id {
            state.core.set_vibrato_depth(float_value(value, &VIBRATO_DEPTH_MAPPING));
        } else if id == state.vibrato_rate_id {
            state.core.set_vibrato_rate(float_value(value, &VIBRATO_RATE_MAPPING));
        } else if id == state.harmony_mix_id {
            state.dsp.set_harmony_mix(float_value(value, &HARMONY_MIX_MAPPING));
        } else if id == state.harmony_interval_id {
            state.harmony_interval = int_value(value, &HARMONY_INTERVAL_MAPPING) as f32;
        }
    }

    fn reset(state: &mut AutotuneState) {
        state.dsp.reset();
        state.core.reset();
    }

    fn process_audio(state: &mut AutotuneState, output: [&mut [f32]; 2], block: &Block) {
        let Some(input) = abi::resolve_input(abi::MAIN_INPUT) else {return};
        let [in_left, in_right] = input.channels();
        let [out_left, out_right] = output;
        let (from, to) = (block.s0 as usize, block.s1 as usize);
        follow_key(state, block.p0);
        state.core.feed(in_left, in_right, from, to);
        let lead_semitones = state.core.current_semitones();
        state.dsp.set_period(state.core.current_period_samples());
        state.dsp.set_ratio_semitones(lead_semitones);
        state.dsp.set_harmony_ratio_semitones(lead_semitones + state.harmony_interval);
        state.dsp.process(in_left, in_right, out_left, out_right, from, to);
        if state.tuner_ptr == 0 {
            state.tuner_ptr = abi::broadcast_ptr(state.tuner_id);
        }
        if state.tuner_ptr != 0 {
            let tuner = unsafe { core::slice::from_raw_parts_mut(state.tuner_ptr as *mut f32, 3) };
            tuner[0] = state.core.detected_midi();
            tuner[1] = state.core.target_note();
            tuner[2] = if state.core.is_voiced() {1.0} else {0.0};
        }
    }
}

#[no_mangle]
pub extern "C" fn kind() -> u32 {
    abi::DEVICE_KIND_AUDIO_EFFECT
}

#[no_mangle]
pub extern "C" fn state_size(_sample_rate: f32) -> u32 {
    core::mem::size_of::<AutotuneState>() as u32
}

#[no_mangle]
pub extern "C" fn process(desc_ptr: u32) {
    let ports = unsafe { Ports::<AutotuneState>::from_descriptor(desc_ptr) };
    abi::render_effect::<AutotuneDevice>(ports);
}

#[no_mangle]
pub extern "C" fn init(state_ptr: u32, sample_rate: f32) {
    unsafe { abi::with_state(state_ptr, |state| <AutotuneDevice as AudioEffect>::init(state, sample_rate)) }
}

#[no_mangle]
pub extern "C" fn parameter_changed(state_ptr: u32, id: u32, kind: u32, value: f32, modulation: f32) {
    unsafe { abi::with_state(state_ptr, |state| <AutotuneDevice as AudioEffect>::parameter_changed(state, id, ParamValue::from_wire(kind, value, modulation))) }
}

#[no_mangle]
pub extern "C" fn map_parameter(id: u32, unit: f32) -> f32 {
    let value = ParamValue::Unit(unit);
    match id {
        0 => int_value(value, &KEY_MAPPING) as f32,
        1 => int_value(value, &SCALE_MAPPING) as f32,
        2 => float_value(value, &AMOUNT_MAPPING),
        3 => float_value(value, &RETUNE_MAPPING),
        4 => float_value(value, &SHIFT_MAPPING),
        5 => float_value(value, &SMOOTH_MAPPING),
        6 => if bool_value(value) {1.0} else {0.0},
        7 => float_value(value, &FORMANT_MAPPING),
        8 => float_value(value, &HUMANIZE_MAPPING),
        9 => float_value(value, &VIBRATO_DEPTH_MAPPING),
        10 => float_value(value, &VIBRATO_RATE_MAPPING),
        11 => float_value(value, &HARMONY_MIX_MAPPING),
        12 => int_value(value, &HARMONY_INTERVAL_MAPPING) as f32,
        _ => f32::NAN
    }
}

#[no_mangle]
pub extern "C" fn reset(state_ptr: u32) {
    unsafe { abi::with_state(state_ptr, <AutotuneDevice as AudioEffect>::reset) }
}

#[cfg(test)]
mod tests {
    use super::{follow_key, AutotuneDevice, AutotuneState};
    use abi::{AudioEffect, Harmony, ParamValue};

    extern crate alloc;
    use alloc::boxed::Box;
    use alloc::vec;

    fn state() -> Box<AutotuneState> {
        let mut state: Box<AutotuneState> = unsafe { Box::new(core::mem::zeroed()) };
        AutotuneDevice::init(&mut state, 48_000.0);
        state.key_id = 1;
        state.scale_id = 2;
        state.amount_id = 3;
        state.retune_id = 4;
        state.shift_id = 5;
        state.smooth_id = 6;
        state.follow_id = 7;
        state.formant_id = 8;
        state.humanize_id = 9;
        state.vibrato_depth_id = 10;
        state.vibrato_rate_id = 11;
        state.harmony_mix_id = 12;
        state.harmony_interval_id = 13;
        state
    }

    // Mirror `process_audio` without the engine: feed the core, hand PSOLA the period + ratios, render.
    fn render_block(state: &mut AutotuneState, input: &[f32], left: &mut [f32], right: &mut [f32], from: usize, to: usize) {
        follow_key(state, 0.0);
        state.core.feed(input, input, from, to);
        let lead_semitones = state.core.current_semitones();
        state.dsp.set_period(state.core.current_period_samples());
        state.dsp.set_ratio_semitones(lead_semitones);
        state.dsp.set_harmony_ratio_semitones(lead_semitones + state.harmony_interval);
        state.dsp.process(input, input, left, right, from, to);
    }

    // The output frequency over the settled tail, via zero crossings.
    fn tail_frequency(left: &[f32], sample_rate: f32) -> f32 {
        let tail = &left[left.len() / 2..];
        let mut crossings: alloc::vec::Vec<usize> = alloc::vec::Vec::new();
        for index in 1..tail.len() {
            if tail[index - 1] <= 0.0 && tail[index] > 0.0 {crossings.push(index);}
        }
        assert!(crossings.len() > 8, "not enough crossings");
        let spans: f32 = crossings.windows(2).map(|pair| (pair[1] - pair[0]) as f32).sum();
        sample_rate / (spans / (crossings.len() - 1) as f32)
    }

    fn render(state: &mut AutotuneState, input: &[f32]) -> alloc::vec::Vec<f32> {
        let frames = input.len();
        let (mut left, mut right) = (vec![0.0f32; frames], vec![0.0f32; frames]);
        let mut offset = 0usize;
        while offset < frames {
            let end = core::cmp::min(offset + 128, frames);
            render_block(state, input, &mut left, &mut right, offset, end);
            offset = end;
        }
        left
    }

    fn tone(frequency_hz: f32, sample_rate: f32, frames: usize) -> alloc::vec::Vec<f32> {
        (0..frames).map(|index| 0.5 * libm::sinf(2.0 * math::PI * frequency_hz * index as f32 / sample_rate)).collect()
    }

    // Harmonic-rich tone (like real audio) — unlike a pure sine it does not self-cancel under a full-octave shift.
    fn rich(frequency_hz: f32, sample_rate: f32, frames: usize) -> alloc::vec::Vec<f32> {
        let mut phase = 0.0f32;
        (0..frames).map(|_| {
            phase += 2.0 * math::PI * frequency_hz / sample_rate;
            (1..=6).map(|harmonic| libm::sinf(harmonic as f32 * phase) / harmonic as f32).sum::<f32>() * 0.3
        }).collect()
    }

    #[test]
    fn amount_zero_preserves_the_pitch() {
        let sample_rate = 48_000.0f32;
        let mut state = state();
        let amount = state.amount_id;
        AutotuneDevice::parameter_changed(&mut state, amount, ParamValue::Float(0.0));
        let left = render(&mut state, &tone(220.0, sample_rate, 24_000));
        assert!((tail_frequency(&left, sample_rate) - 220.0).abs() < 6.0, "amount 0 must keep the input pitch");
    }

    #[test]
    fn full_shift_raises_by_an_octave() {
        let sample_rate = 48_000.0f32;
        let mut state = state();
        let (amount, shift) = (state.amount_id, state.shift_id);
        AutotuneDevice::parameter_changed(&mut state, amount, ParamValue::Float(0.0)); // shift only
        AutotuneDevice::parameter_changed(&mut state, shift, ParamValue::Float(12.0));
        let left = render(&mut state, &rich(220.0, sample_rate, 24_000));
        assert!((tail_frequency(&left, sample_rate) - 440.0).abs() < 12.0, "+12 st must double the pitch");
    }

    #[test]
    fn detuned_tone_is_corrected_to_the_scale_note() {
        let sample_rate = 48_000.0f32;
        let mut state = state();
        let (key, retune, smooth) = (state.key_id, state.retune_id, state.smooth_id);
        AutotuneDevice::parameter_changed(&mut state, key, ParamValue::Int(9)); // A
        AutotuneDevice::parameter_changed(&mut state, retune, ParamValue::Float(1.0));
        AutotuneDevice::parameter_changed(&mut state, smooth, ParamValue::Float(0.0));
        let left = render(&mut state, &tone(430.0, sample_rate, 48_000));
        let frequency = tail_frequency(&left, sample_rate);
        assert!((frequency - 440.0).abs() < 8.0, "expected ~440Hz (430 corrected to A), measured {frequency}");
    }

    // the native harmony is process-wide, tests that set it must not overlap
    static HARMONY_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

    // A#4 is outside C major but inside F major: with Follow on an F major project key it must pass.
    fn corrected_a_sharp(follow: bool) -> f32 {
        let sample_rate = 48_000.0f32;
        let mut state = state();
        let (retune, smooth, follow_id) = (state.retune_id, state.smooth_id, state.follow_id);
        AutotuneDevice::parameter_changed(&mut state, retune, ParamValue::Float(1.0));
        AutotuneDevice::parameter_changed(&mut state, smooth, ParamValue::Float(0.0));
        AutotuneDevice::parameter_changed(&mut state, follow_id, ParamValue::Bool(follow));
        tail_frequency(&render(&mut state, &tone(466.16, sample_rate, 48_000)), sample_rate)
    }

    #[test]
    fn follow_snaps_to_the_project_key() {
        let _lock = HARMONY_LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner());
        abi::set_native_harmony(Harmony {root: 5, bits: math::harmony::MAJOR_BITS, chord: None});
        let followed = corrected_a_sharp(true);
        let own = corrected_a_sharp(false);
        abi::set_native_harmony(Harmony {root: 0, bits: math::harmony::MAJOR_BITS, chord: None});
        assert!((followed - 466.16).abs() < 8.0, "F major keeps A#4, measured {followed}");
        assert!((own - 466.16).abs() > 15.0, "C major moves A#4 away, measured {own}");
    }

    fn goertzel(samples: &[f32], sample_rate: f32, hz: f32) -> f32 {
        let coeff = 2.0 * libm::cosf(2.0 * math::PI * hz / sample_rate);
        let (mut s1, mut s2) = (0.0f32, 0.0f32);
        for &sample in samples {
            let next = sample + coeff * s1 - s2;
            s2 = s1;
            s1 = next;
        }
        libm::sqrtf((s1 * s1 + s2 * s2 - coeff * s1 * s2).max(0.0)) / samples.len() as f32
    }

    #[test]
    fn harmony_voice_tracks_corrected_lead_at_interval() {
        let sample_rate = 48_000.0f32;
        let mut state = state();
        let (key, retune, smooth, mix, interval) = (
            state.key_id, state.retune_id, state.smooth_id, state.harmony_mix_id, state.harmony_interval_id,
        );
        AutotuneDevice::parameter_changed(&mut state, key, ParamValue::Int(9)); // A major
        AutotuneDevice::parameter_changed(&mut state, retune, ParamValue::Float(1.0));
        AutotuneDevice::parameter_changed(&mut state, smooth, ParamValue::Float(0.0));
        AutotuneDevice::parameter_changed(&mut state, mix, ParamValue::Float(1.0)); // pure harmony voice
        AutotuneDevice::parameter_changed(&mut state, interval, ParamValue::Int(7)); // +7 st (E4 = 329.6 Hz)
        let left = render(&mut state, &rich(215.0, sample_rate, 48_000)); // flat A3 -> snaps to 220 -> +7 st = 329.6 Hz
        let tail = &left[left.len() / 2..];
        let at_fifth = goertzel(tail, sample_rate, 329.63);
        let at_lead = goertzel(tail, sample_rate, 220.0);
        assert!(at_fifth > 0.05 && at_fifth > at_lead * 8.0, "expected strong 329.6 Hz fifth ({at_fifth}) over lead ({at_lead})");
    }

    #[test]
    fn formant_and_vibrato_parameters_apply_without_instability() {
        let sample_rate = 48_000.0f32;
        let mut state = state();
        let (formant, humanize, vib_depth, vib_rate) = (
            state.formant_id, state.humanize_id, state.vibrato_depth_id, state.vibrato_rate_id,
        );
        AutotuneDevice::parameter_changed(&mut state, formant, ParamValue::Float(5.0));
        AutotuneDevice::parameter_changed(&mut state, humanize, ParamValue::Float(0.5));
        AutotuneDevice::parameter_changed(&mut state, vib_depth, ParamValue::Float(0.6));
        AutotuneDevice::parameter_changed(&mut state, vib_rate, ParamValue::Float(6.0));
        let left = render(&mut state, &rich(220.0, sample_rate, 24_000));
        assert!(left.iter().all(|s| s.is_finite() && s.abs() < 2.0), "output must stay finite and bounded");
        assert!(left[12_000..].iter().any(|s| s.abs() > 0.05), "output must contain audible signal");
    }
}
