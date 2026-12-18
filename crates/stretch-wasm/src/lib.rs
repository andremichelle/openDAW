//! The standalone analyzer wasm for the core-worker: one analysis pass (detect + describe) over
//! PCM, writing `stretch::TransientDescriptor` records (#[repr(C)], 64 bytes) — the SINGLE format
//! shared with the engine's SAB descriptor channel and the OPFS `markers.bin` cache. Runs in a
//! worker's own instance/memory — never the audio thread.

extern crate alloc;

use alloc::vec::Vec;
use signalsmith::SignalsmithStretch;
use stretch::spectral::SpectralStretcher;
use stretch::tempo;
use stretch::{Analyzer, TempoConfig, TransientDescriptor};

/// Allocate a buffer inside this module's memory (the worker copies PCM in, reads records out).
#[no_mangle]
pub extern "C" fn alloc_bytes(len: usize) -> *mut u8 {
    let mut buffer = Vec::<u8>::with_capacity(len);
    let ptr = buffer.as_mut_ptr();
    core::mem::forget(buffer);
    ptr
}

#[no_mangle]
pub extern "C" fn free_bytes(ptr: *mut u8, len: usize) {
    unsafe { drop(Vec::from_raw_parts(ptr, 0, len)) };
}

/// Analyze planar stereo PCM: writes up to `max_records` TransientDescriptors to `out_ptr`,
/// returns the count.
#[no_mangle]
pub extern "C" fn analyze(
    left_ptr: *const f32,
    right_ptr: *const f32,
    num_frames: usize,
    sample_rate: f32,
    out_ptr: *mut TransientDescriptor,
    max_records: usize
) -> usize {
    let left = unsafe { core::slice::from_raw_parts(left_ptr, num_frames) };
    let right = unsafe { core::slice::from_raw_parts(right_ptr, num_frames) };
    let analyzed = Analyzer::default().analyze(left, right, sample_rate);
    let count = analyzed.markers.len().min(max_records);
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, count) };
    out.copy_from_slice(&analyzed.markers[..count]);
    count
}

/// Estimate the tempo of planar stereo PCM. Returns 0.0 when the material has no measurable pulse,
/// which the host stores as `SampleMetaData.bpm = 0` and reads back as "unknown, leave it in seconds".
/// One f32 out and no records: the answer is one number, so the ABI stays a return value.
#[no_mangle]
pub extern "C" fn detect_bpm(
    left_ptr: *const f32,
    right_ptr: *const f32,
    num_frames: usize,
    sample_rate: f32
) -> f32 {
    let left = unsafe { core::slice::from_raw_parts(left_ptr, num_frames) };
    let right = unsafe { core::slice::from_raw_parts(right_ptr, num_frames) };
    let mono: Vec<f32> = left.iter().zip(right.iter()).map(|(l, r)| (l + r) * 0.5).collect();
    match tempo::detect(&mono, sample_rate, &TempoConfig::default()) {
        Some(estimate) => estimate.bpm as f32,
        None => 0.0
    }
}

/// Record size in bytes (layout guard for the JS side).
#[no_mangle]
pub extern "C" fn record_size() -> usize {
    core::mem::size_of::<TransientDescriptor>()
}

/// Format version for markers.bin / SAB records — bump to invalidate caches when the analyzer
/// changes behavior.
#[no_mangle]
pub extern "C" fn analyzer_version() -> u32 {
    1
}

/// Spectral (phase-vocoder) stretch of one mono plane by `ratio`, with phase resets at the given
/// sample positions (u32 array) — the measured remedy for dense textures where grain looping has
/// its floor. The host renders segment caches with this (its call, its cadence, its cache).
/// Returns the produced sample count (~frames * ratio); `out_ptr` must hold at least that many.
#[no_mangle]
pub extern "C" fn spectral_stretch(
    input_ptr: *const f32,
    num_frames: usize,
    ratio: f64,
    resets_ptr: *const u32,
    resets_len: usize,
    out_ptr: *mut f32,
    out_capacity: usize
) -> usize {
    let input = unsafe { core::slice::from_raw_parts(input_ptr, num_frames) };
    let resets: Vec<usize> = unsafe { core::slice::from_raw_parts(resets_ptr, resets_len) }
        .iter().map(|&position| position as usize).collect();
    let rendered = SpectralStretcher::new().stretch_with_resets(input, ratio, &resets);
    let count = rendered.len().min(out_capacity);
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr, count) };
    out.copy_from_slice(&rendered[..count]);
    count
}

/// Pitch-shift planar stereo PCM by `cents` (Signalsmith) at unchanged length, so a pad's trim still holds.
#[no_mangle]
pub extern "C" fn transpose(
    left_ptr: *const f32,
    right_ptr: *const f32,
    num_frames: usize,
    sample_rate: f32,
    cents: f32,
    out_left_ptr: *mut f32,
    out_right_ptr: *mut f32
) {
    let left = unsafe { core::slice::from_raw_parts(left_ptr, num_frames) };
    let right = unsafe { core::slice::from_raw_parts(right_ptr, num_frames) };
    let out_left = unsafe { core::slice::from_raw_parts_mut(out_left_ptr, num_frames) };
    let out_right = unsafe { core::slice::from_raw_parts_mut(out_right_ptr, num_frames) };
    transpose_planes(left, right, sample_rate, cents, out_left, out_right);
}

fn transpose_planes(left: &[f32], right: &[f32], sample_rate: f32, cents: f32, out_left: &mut [f32], out_right: &mut [f32]) {
    let mut stretch = SignalsmithStretch::preset_default(2, sample_rate);
    stretch.reset_stream(0.0);
    stretch.process_stream_stereo(left, right, out_left, out_right, 1.0, (cents / 1200.0).exp2(), 1.0);
}

#[cfg(test)]
mod tests {
    use super::transpose_planes;

    const RATE: f32 = 48_000.0;

    fn sine(frequency: f32, frames: usize) -> Vec<f32> {
        (0..frames).map(|frame| (core::f32::consts::TAU * frequency * frame as f32 / RATE).sin()).collect()
    }

    fn frequency_of(plane: &[f32]) -> f32 {
        let crossings = plane.windows(2).filter(|pair| pair[0] <= 0.0 && pair[1] > 0.0).count();
        crossings as f32 * RATE / plane.len() as f32
    }

    #[test]
    fn an_octave_up_doubles_the_frequency_and_keeps_the_length() {
        let source = sine(220.0, RATE as usize);
        let mut left = vec![0.0; source.len()];
        let mut right = vec![0.0; source.len()];
        transpose_planes(&source, &source, RATE, 1200.0, &mut left, &mut right);
        let middle = source.len() / 4..source.len() * 3 / 4;
        assert!((frequency_of(&left[middle.clone()]) - 440.0).abs() < 4.0, "left {}", frequency_of(&left[middle.clone()]));
        assert!((frequency_of(&right[middle.clone()]) - 440.0).abs() < 4.0);
        let level = |plane: &[f32]| (plane.iter().map(|value| value * value).sum::<f32>() / plane.len() as f32).sqrt();
        assert!((level(&left[middle.clone()]) - level(&source[middle])).abs() < 0.1);
    }

    #[test]
    fn a_hit_stays_at_the_start() {
        let mut source = vec![0.0f32; RATE as usize];
        for (frame, value) in sine(180.0, 4_800).into_iter().enumerate() {
            source[frame] = value * (1.0 - frame as f32 / 4_800.0);
        }
        let mut left = vec![0.0; source.len()];
        let mut right = vec![0.0; source.len()];
        transpose_planes(&source, &source, RATE, -300.0, &mut left, &mut right);
        let energy = |plane: &[f32]| plane.iter().map(|value| value * value).sum::<f32>();
        assert!(energy(&left[..4_800]) > 0.8 * energy(&left), "the hit moved off the start");
        assert!(energy(&left[24_000..]) < 1e-3 * energy(&left));
    }
}
