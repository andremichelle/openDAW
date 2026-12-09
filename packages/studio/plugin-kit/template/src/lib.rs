#![cfg_attr(target_family = "wasm", no_std)]

use abi::{float_value, AudioEffect, Block, ParamValue};
use dsp::db_to_gain;
use math::value_mapping::Linear;

// the field key of `gain` in schema.json and its mapping from the knob's 0..1 to dB
const GAIN_FIELD: [u16; 1] = [10];
const GAIN_MAPPING: Linear = Linear {min: -24.0, max: 24.0};

pub struct State {
    gain: f32,
    gain_id: u32
}

pub struct Effect;

impl AudioEffect for Effect {
    type State = State;

    fn init(state: &mut State, _sample_rate: f32) {
        state.gain = 1.0;
        state.gain_id = abi::bind_parameter(&GAIN_FIELD);
    }

    fn parameter_changed(state: &mut State, id: u32, value: ParamValue) {
        if id == state.gain_id {state.gain = db_to_gain(float_value(value, &GAIN_MAPPING))}
    }

    fn process_audio(state: &mut State, output: [&mut [f32]; 2], block: &Block) {
        let Some(input) = abi::resolve_input(abi::MAIN_INPUT) else {return};
        let [in_left, in_right] = input.channels();
        let [out_left, out_right] = output;
        for index in block.s0 as usize..block.s1 as usize {
            out_left[index] = in_left[index] * state.gain;
            out_right[index] = in_right[index] * state.gain;
        }
    }
}

abi::export_audio_effect!(Effect);
