//! openDrum Perc as a device: the Perc engine of `crates/stock-devices/opendrum/opendrum` behind the shared openDrum device glue.

#![cfg_attr(target_family = "wasm", no_std)]

opendrum_device::export_device!(opendrum::perc::Perc);
