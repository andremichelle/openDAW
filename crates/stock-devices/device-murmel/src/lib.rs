//! Murmel, a toy to find tunes with: six small sound machines, a wobble, an effect and games that play the held notes.

#![cfg_attr(target_family = "wasm", no_std)]

pub mod defaults;
pub mod device;
pub mod drum;
pub mod effect;
pub mod engine;
pub mod game;
pub mod voice;

use abi::Instrument;
use device::{Device, State};

#[cfg(target_family = "wasm")]
#[panic_handler]
fn panic(info: &core::panic::PanicInfo) -> ! {
    abi::panic_to_host(info)
}

#[no_mangle]
pub extern "C" fn kind() -> u32 {
    abi::DEVICE_KIND_INSTRUMENT
}

#[no_mangle]
pub extern "C" fn state_size(_sample_rate: f32) -> u32 {
    core::mem::size_of::<State>() as u32
}

#[no_mangle]
pub extern "C" fn process(desc_ptr: u32) {
    let ports = unsafe {abi::Ports::<State>::from_descriptor(desc_ptr)};
    abi::render_instrument::<Device>(ports);
}

#[no_mangle]
pub extern "C" fn init(state_ptr: u32, sample_rate: f32) {
    unsafe {abi::with_state(state_ptr, |state| Device::init(state, sample_rate))}
}

#[no_mangle]
pub extern "C" fn field_changed(state_ptr: u32, id: u32, kind: u32, bits: u32, len: u32) {
    unsafe {abi::with_state(state_ptr, |state| Device::field_changed(state, id, abi::FieldValue::from_wire(kind, bits, len)))}
}

#[no_mangle]
pub extern "C" fn parameter_changed(state_ptr: u32, id: u32, kind: u32, value: f32, modulation: f32) {
    unsafe {abi::with_state(state_ptr, |state| Device::parameter_changed(state, id, abi::ParamValue::from_wire(kind, value, modulation)))}
}

#[no_mangle]
pub extern "C" fn reset(state_ptr: u32) {
    unsafe {abi::with_state(state_ptr, |state| Device::reset(state))}
}
