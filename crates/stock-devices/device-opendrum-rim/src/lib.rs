//! openDrum Rim as a device: the Rim engine of `crates/stock-devices/opendrum/opendrum` behind the shared openDrum device glue.

#![cfg_attr(target_family = "wasm", no_std)]

opendrum_device::export_device!(opendrum::rim::Rim);
