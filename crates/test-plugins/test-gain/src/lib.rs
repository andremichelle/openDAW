//! A gain plugin for tests only (plans/opendaw-plugins.md, step 3): its box type exists only as a schema registered at
//! runtime, never as a generated class, and it never ships or shows in the device list.

#![cfg_attr(target_family = "wasm", no_std)]

use abi::{float_value, AudioEffect, Block, ParamValue};
use dsp::db_to_gain;
use math::value_mapping::Linear;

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

abi::export_audio_effect!(TestGain);
