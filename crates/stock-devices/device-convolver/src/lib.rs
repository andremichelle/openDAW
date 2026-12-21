//! The Convolver AUDIO-EFFECT device: convolves the signal with an impulse-response SAMPLE via
//! `dsp::convolution::Convolver` (zero-latency non-uniform partitioned convolution, SIMD128).
//!
//! The IR is the `file` pointer `[10]`, observed with `abi::observe_sample` and resolved to planar
//! frames each block (`resolve_sample`), resampled to the engine rate at load time. The transform runs
//! on the plugin's worker, the old IR plays until the result is taken over whole. Without a worker it
//! is TIME-DISTRIBUTED (a budget of partitions per block), so an IR swap never spikes the render.
//!
//! Parameters: wet `[11]` / dry `[12]` (decibel), pre-delay `[13]` (pow-by-center 0..0.5 s). Normalize
//! `[14]` and reverse `[15]` are PLAIN FIELDS (observed, deliberately not automatable) that
//! retransform the IR.
//!
//! Exports: `kind()`, `state_size()`, `process(desc_ptr)`, `init(...)`, `parameter_changed(...)`,
//! `field_changed(...)`, `sample_changed(...)`, `reset(...)`, `map_parameter(...)`.

#![cfg_attr(target_family = "wasm", no_std)]

#[cfg(target_family = "wasm")]
use core::panic::PanicInfo;
use core::sync::atomic::{AtomicUsize, Ordering};
use abi::{float_value, AudioEffect, Block, FieldValue, Job, JobStatus, ParamValue, Ports, SampleRef};
use dsp::convolution::ir_job::{self, HEADER_WORDS};
use dsp::convolution::{Convolver, IR_FLOATS};
use dsp::db_to_gain;
use math::value_mapping::{Decibel, Power};

#[cfg(target_family = "wasm")]
#[panic_handler]
fn panic(info: &PanicInfo) -> ! {
    abi::panic_to_host(info)
}

const FILE_POINTER: [u16; 1] = [10];
const WET_FIELD: [u16; 1] = [11];
const DRY_FIELD: [u16; 1] = [12];
const PRE_DELAY_FIELD: [u16; 1] = [13];
const NORMALIZE_FIELD: [u16; 1] = [14];
const REVERSE_FIELD: [u16; 1] = [15];

const GAIN_MAPPING: Decibel = Decibel::default_volume();
// TS `ValueMapping.powerByCenter(0.050, 0.0, 0.500)`: reaches a true 0 ms, 50 ms at knob center
fn pre_delay_mapping() -> Power {
    Power::by_center(0.050, 0.0, 0.500)
}

// per-block IR transform budget in 8192-partition units (a full 8 s IR loads in ~24 blocks), without a worker
const LOAD_BUDGET: usize = 2;
// the plugin's worker (plugin.json `workers`) and its method
const WORKER: u32 = 0;
const TRANSFORM: &str = "transform";

pub struct ConvolverState {
    convolver: Convolver,
    sample_rate: f32,
    sample: Option<u32>,
    reload: bool,
    normalize: bool,
    reverse: bool,
    wet_id: u32,
    dry_id: u32,
    pre_delay_id: u32,
    normalize_id: u32,
    reverse_id: u32,
    sample_id: u32,
    // the worker transforms the IR into `staging`, the playing IR stays until it is taken over
    job: Option<Job>,
    // the worker failed for this IR, it loads in the device
    local: bool,
    job_header: [u32; HEADER_WORDS],
    staging: [f32; IR_FLOATS]
}

fn bytes<T>(values: &[T]) -> &[u8] {
    unsafe { core::slice::from_raw_parts(values.as_ptr().cast::<u8>(), core::mem::size_of_val(values)) }
}

pub struct ConvolverDevice;

impl ConvolverDevice {
    fn maintain_ir(state: &mut ConvolverState) {
        if let Some(job) = state.job {
            let wanted = !state.reload && state.sample.is_some();
            match abi::poll_job(job) {
                JobStatus::Pending => return,
                JobStatus::Done(written) => {
                    state.job = None;
                    let length = (written as usize / 4).min(IR_FLOATS);
                    if wanted && !state.convolver.import_ir(&state.staging[..length]) {
                        state.reload = true;
                        state.local = true;
                    }
                }
                JobStatus::Failed => {
                    state.job = None;
                    state.reload |= wanted;
                    state.local |= wanted;
                }
            }
        }
        let Some(handle) = state.sample else { return };
        if !state.reload && !state.convolver.loading() {
            return;
        }
        let Some(sample) = abi::resolve_sample(handle) else { return };
        let stereo = sample.channel_count > 1;
        let ratio = if sample.sample_rate > 0.0 { sample.sample_rate / state.sample_rate } else { 1.0 };
        if state.reload && !state.local {
            if let Some(job) = Self::submit(state, &sample, stereo, ratio) {
                state.job = Some(job);
                state.reload = false;
                return;
            }
        }
        abi::with_planes!(sample, |left, right| {
            if state.reload {
                state.convolver.begin_load(left, right, stereo, state.normalize, state.reverse, ratio);
                state.reload = false;
                state.local = false;
            }
            state.convolver.load_step(left, right, LOAD_BUDGET);
        });
    }

    // hands the IR planes to the worker, None when there is no worker to take it
    fn submit(state: &mut ConvolverState, sample: &SampleRef, stereo: bool, ratio: f32) -> Option<Job> {
        let format = if sample.format == abi::SAMPLE_FORMAT_I16 { ir_job::FORMAT_I16 } else { ir_job::FORMAT_F32 };
        let staging = &mut state.staging;
        let header = &mut state.job_header;
        let (normalize, reverse) = (state.normalize, state.reverse);
        abi::with_planes!(sample, |left, right| {
            *header = ir_job::header(left.len() as u32, stereo, format, normalize, reverse, ratio);
            let output = unsafe { core::slice::from_raw_parts_mut(staging.as_mut_ptr().cast::<u8>(), IR_FLOATS * 4) };
            if stereo {
                abi::submit_job(WORKER, TRANSFORM, &[bytes(&header[..]), bytes(left), bytes(right)], output)
            } else {
                abi::submit_job(WORKER, TRANSFORM, &[bytes(&header[..]), bytes(left)], output)
            }
        })
    }

    fn sample_changed(state: &mut ConvolverState, id: u32, sample: Option<u32>) {
        if id != state.sample_id {
            return;
        }
        state.sample = sample;
        match sample {
            Some(_) => state.reload = true,
            None => {
                state.reload = false;
                state.convolver.unload();
            }
        }
    }

    fn field_changed(state: &mut ConvolverState, id: u32, value: FieldValue) {
        let FieldValue::Bool(flag) = value else { return };
        if id == state.normalize_id && flag != state.normalize {
            state.normalize = flag;
            state.reload = state.sample.is_some();
        } else if id == state.reverse_id && flag != state.reverse {
            state.reverse = flag;
            state.reload = state.sample.is_some();
        }
    }
}

impl AudioEffect for ConvolverDevice {
    type State = ConvolverState;

    fn init(state: &mut ConvolverState, sample_rate: f32) {
        state.convolver.init();
        state.sample_rate = sample_rate;
        state.sample = None;
        state.reload = false;
        state.job = None;
        state.local = false;
        state.normalize = true;
        state.reverse = false;
        state.wet_id = abi::bind_parameter(&WET_FIELD);
        state.dry_id = abi::bind_parameter(&DRY_FIELD);
        state.pre_delay_id = abi::bind_parameter(&PRE_DELAY_FIELD);
        state.normalize_id = abi::observe_field(&NORMALIZE_FIELD);
        state.reverse_id = abi::observe_field(&REVERSE_FIELD);
        state.sample_id = abi::observe_sample(&FILE_POINTER);
    }

    fn parameter_changed(state: &mut ConvolverState, id: u32, value: ParamValue) {
        if id == state.wet_id {
            state.convolver.wet_gain = db_to_gain(float_value(value, &GAIN_MAPPING));
        } else if id == state.dry_id {
            state.convolver.dry_gain = db_to_gain(float_value(value, &GAIN_MAPPING));
        } else if id == state.pre_delay_id {
            let seconds = float_value(value, &pre_delay_mapping());
            state.convolver.predelay_samples = libm::ceilf(seconds * state.sample_rate) as usize;
        }
    }

    fn reset(state: &mut ConvolverState) {
        state.convolver.clear_runtime();
    }

    fn process_audio(state: &mut ConvolverState, output: [&mut [f32]; 2], block: &Block) {
        let Some(input) = abi::resolve_input(abi::MAIN_INPUT) else { return };
        if block.s0 == 0 {
            Self::maintain_ir(state);
        }
        let [in_left, in_right] = input.channels();
        let [out_left, out_right] = output;
        state.convolver.process(in_left, in_right, out_left, out_right, block.s0 as usize, block.s1 as usize);
    }
}

#[no_mangle]
pub extern "C" fn kind() -> u32 {
    abi::DEVICE_KIND_AUDIO_EFFECT
}

#[no_mangle]
pub extern "C" fn state_size(_sample_rate: f32) -> u32 {
    core::mem::size_of::<ConvolverState>() as u32
}

#[no_mangle]
pub extern "C" fn process(desc_ptr: u32) {
    let ports = unsafe { Ports::<ConvolverState>::from_descriptor(desc_ptr) };
    abi::render_effect::<ConvolverDevice>(ports);
}

static INSTANCES: AtomicUsize = AtomicUsize::new(0);

#[no_mangle]
pub extern "C" fn init(state_ptr: u32, sample_rate: f32) {
    unsafe {
        abi::with_state(state_ptr, |state: &mut ConvolverState| {
            <ConvolverDevice as AudioEffect>::init(state, sample_rate);
            // per-instance period phase: heavy FFT quanta never align across instances
            state.convolver.set_stagger(Convolver::stagger_for_ordinal(INSTANCES.fetch_add(1, Ordering::Relaxed)));
        })
    }
}

#[no_mangle]
pub extern "C" fn parameter_changed(state_ptr: u32, id: u32, kind: u32, value: f32, modulation: f32) {
    unsafe { abi::with_state(state_ptr, |state| <ConvolverDevice as AudioEffect>::parameter_changed(state, id, ParamValue::from_wire(kind, value, modulation))) }
}

/// Apply an observed normalize/reverse FIELD value, by the id `observe_field` returned.
#[no_mangle]
pub extern "C" fn field_changed(state_ptr: u32, id: u32, kind: u32, bits: u32, len: u32) {
    let value = unsafe { FieldValue::from_wire(kind, bits, len) };
    unsafe { abi::with_state(state_ptr, |state| ConvolverDevice::field_changed(state, id, value)) }
}

/// Apply an observed `file` pointer change (the IR sample), by the id `observe_sample` returned.
#[no_mangle]
pub extern "C" fn sample_changed(state_ptr: u32, id: u32, handle: u32, present: u32) {
    let sample = if present != 0 { Some(handle) } else { None };
    unsafe { abi::with_state(state_ptr, |state| ConvolverDevice::sample_changed(state, id, sample)) }
}

/// Parity probe: the REAL value stored for a UNIT automation value, ids in `init` bind order.
#[no_mangle]
pub extern "C" fn map_parameter(id: u32, unit: f32) -> f32 {
    let value = ParamValue::Unit(unit);
    match id {
        0 | 1 => float_value(value, &GAIN_MAPPING),
        2 => float_value(value, &pre_delay_mapping()),
        _ => f32::NAN
    }
}

/// Transport STOP: the convolution tail dies, the IR spectra stay.
#[no_mangle]
pub extern "C" fn reset(state_ptr: u32) {
    unsafe { abi::with_state(state_ptr, <ConvolverDevice as AudioEffect>::reset) }
}

#[cfg(test)]
mod worker_tests {
    // The IR through the plugin's worker (the worker crate as the native job runner) against the load in the device:
    // both must play bit for bit alike, a failing worker falls back to the load in the device, and while a job runs
    // the playing IR keeps sounding.
    extern crate std;
    use std::boxed::Box;
    use std::vec::Vec;
    use super::{ConvolverDevice, ConvolverState, FILE_POINTER, IR_FLOATS};
    use abi::{AudioEffect, FieldValue};

    const SR: f32 = 48_000.0;
    const FRAMES: usize = 40_000;

    fn worker(_worker: u32, method: &str, input: &[&[u8]], output: &mut [u8]) -> i32 {
        if method != "transform" {return -2;}
        let joined: Vec<u8> = input.concat();
        let mut aligned = std::vec![0u32; joined.len().div_ceil(4)];
        unsafe { core::slice::from_raw_parts_mut(aligned.as_mut_ptr().cast::<u8>(), joined.len()) }.copy_from_slice(&joined);
        let input = unsafe { core::slice::from_raw_parts(aligned.as_ptr().cast::<u8>(), joined.len()) };
        let output = unsafe { core::slice::from_raw_parts_mut(output.as_mut_ptr().cast::<f32>(), output.len() / 4) };
        let written = convolver_worker::transform_into(input, output);
        if written < 0 { -2 } else { written * 4 }
    }

    fn failing(_worker: u32, _method: &str, _input: &[&[u8]], _output: &mut [u8]) -> i32 { -2 }

    fn pending(_worker: u32, _method: &str, _input: &[&[u8]], _output: &mut [u8]) -> i32 { -1 }

    fn sample(handle: u32, seed: u32) {
        let mut state = seed;
        let planar: Vec<f32> = (0..FRAMES * 2).map(|index| {
            state = state.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            if index % 997 == 0 { (state >> 8) as f32 / (1u32 << 24) as f32 - 0.5 } else { 0.0 }
        }).collect();
        abi::set_native_sample(handle, Box::leak(planar.into_boxed_slice()), 2, 44_100.0);
    }

    fn device(handle: u32) -> Box<ConvolverState> {
        let mut state: Box<ConvolverState> = unsafe {
            Box::from_raw(std::alloc::alloc_zeroed(std::alloc::Layout::new::<ConvolverState>()).cast::<ConvolverState>())
        };
        ConvolverDevice::init(&mut state, SR);
        state.convolver.dry_gain = 0.0;
        // normalize starts the load in the device at the gain of its first partitions, the import at the final one
        let normalize_id = state.normalize_id;
        ConvolverDevice::field_changed(&mut state, normalize_id, FieldValue::Bool(false));
        ConvolverDevice::sample_changed(&mut state, abi::observe_sample(&FILE_POINTER), Some(handle));
        state
    }

    // maintains the IR once per block until it is loaded, returns the blocks it took
    fn load(state: &mut ConvolverState) -> usize {
        let mut blocks = 0;
        loop {
            ConvolverDevice::maintain_ir(state);
            blocks += 1;
            if !state.reload && state.job.is_none() && !state.convolver.loading() {return blocks;}
            assert!(blocks < 1000, "the IR never loaded");
        }
    }

    fn render(state: &mut ConvolverState, blocks: usize) -> Vec<u32> {
        let mut seed = 77u32;
        let mut bits = Vec::new();
        for _ in 0..blocks {
            let input: Vec<f32> = (0..128).map(|_| {
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                (seed >> 8) as f32 / (1u32 << 24) as f32 - 0.5
            }).collect();
            let (mut left, mut right) = (std::vec![0.0f32; 128], std::vec![0.0f32; 128]);
            state.convolver.process(&input, &input, &mut left, &mut right, 0, 128);
            bits.extend(left.iter().chain(right.iter()).map(|value| value.to_bits()));
        }
        bits
    }

    // one test: the native job runner is process-wide
    #[test]
    fn worker_and_device_loads_play_alike() {
        sample(30, 0x1234_5678);
        sample(31, 0x0BAD_F00D);
        abi::set_native_job_runner(failing);
        let mut local = device(30);
        let local_blocks = load(&mut local);
        assert!(local_blocks > 2, "a failing worker falls back to the load in the device");
        abi::set_native_job_runner(worker);
        let mut remote = device(30);
        assert_eq!(load(&mut remote), 2, "submitted in one block, taken over in the next");
        assert_eq!(render(&mut local, 400), render(&mut remote, 400));
        assert_eq!(IR_FLOATS, remote.staging.len());
        ConvolverDevice::sample_changed(&mut remote, abi::observe_sample(&FILE_POINTER), Some(31));
        abi::set_native_job_runner(pending);
        ConvolverDevice::maintain_ir(&mut remote);
        assert!(remote.job.is_some(), "the new IR is on its way");
        ConvolverDevice::maintain_ir(&mut remote);
        assert!(remote.job.is_some(), "still on its way");
        assert_eq!(render(&mut remote, 20), render(&mut local, 20), "the playing IR keeps sounding meanwhile");
    }
}
