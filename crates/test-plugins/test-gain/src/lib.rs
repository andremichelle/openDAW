//! A gain plugin for tests only (plans/opendaw-plugins.md, step 3): its box type exists only as a schema registered at
//! runtime, never as a generated class, and it never ships or shows in the device list.

#![cfg_attr(target_family = "wasm", no_std)]

#[cfg(target_family = "wasm")]
use core::panic::PanicInfo;
use abi::{float_value, AudioEffect, Block, ParamValue, Ports};
use dsp::db_to_gain;
use math::value_mapping::Linear;

#[cfg(target_family = "wasm")]
#[panic_handler]
fn panic(info: &PanicInfo) -> ! {
    abi::panic_to_host(info)
}

const GAIN_FIELD: [u16; 1] = [10];
const GAIN_MAPPING: Linear = Linear {min: -24.0, max: 24.0};

pub struct TestGainState {
    gain: f32,
    gain_id: u32
}

pub struct TestGain;

impl AudioEffect for TestGain {
    type State = TestGainState;

    fn init(state: &mut TestGainState, _sample_rate: f32) {
        state.gain = 1.0;
        state.gain_id = abi::bind_parameter(&GAIN_FIELD);
    }

    fn parameter_changed(state: &mut TestGainState, id: u32, value: ParamValue) {
        if id == state.gain_id {state.gain = db_to_gain(float_value(value, &GAIN_MAPPING))}
    }

    fn process_audio(state: &mut TestGainState, output: [&mut [f32]; 2], block: &Block) {
        let Some(input) = abi::resolve_input(abi::MAIN_INPUT) else {return};
        let [in_left, in_right] = input.channels();
        let [out_left, out_right] = output;
        for index in block.s0 as usize..block.s1 as usize {
            out_left[index] = in_left[index] * state.gain;
            out_right[index] = in_right[index] * state.gain;
        }
    }
}

#[no_mangle]
pub extern "C" fn kind() -> u32 {
    abi::DEVICE_KIND_AUDIO_EFFECT
}

#[no_mangle]
pub extern "C" fn state_size(_sample_rate: f32) -> u32 {
    core::mem::size_of::<TestGainState>() as u32
}

#[no_mangle]
pub extern "C" fn process(desc_ptr: u32) {
    let ports = unsafe { Ports::<TestGainState>::from_descriptor(desc_ptr) };
    abi::render_effect::<TestGain>(ports);
}

#[no_mangle]
pub extern "C" fn init(state_ptr: u32, sample_rate: f32) {
    unsafe { abi::with_state(state_ptr, |state| <TestGain as AudioEffect>::init(state, sample_rate)) }
}

#[no_mangle]
pub extern "C" fn parameter_changed(state_ptr: u32, id: u32, kind: u32, value: f32, modulation: f32) {
    unsafe { abi::with_state(state_ptr, |state| <TestGain as AudioEffect>::parameter_changed(state, id, ParamValue::from_wire(kind, value, modulation))) }
}
