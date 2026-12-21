//! Random values from seed, position and key. Changing the hash changes every project's sound (pinned in tests).

use alloc::rc::Rc;
use core::cell::Cell;

#[derive(Clone)]
pub struct HostRandom {
    seed: Rc<Cell<u32>>,
    cycle: u32
}

impl Default for HostRandom {
    fn default() -> Self {
        Self::new()
    }
}

impl HostRandom {
    pub fn new() -> Self {
        Self {seed: Rc::new(Cell::new(0)), cycle: 0}
    }

    pub fn bind_seed(&mut self, cell: Rc<Cell<u32>>) {
        self.seed = cell;
    }

    pub fn seed(&self) -> u32 {
        self.seed.get()
    }

    // the transport pass since playback started, 0 keeps the values of an unlooped playback
    pub fn set_cycle(&mut self, cycle: u32) {
        self.cycle = cycle;
    }

    // [0, 1) for `key` at the floored pulse `position`, `salt` separates decisions of one key and position
    pub fn value(&self, position: f64, key: u64, salt: u32) -> f64 {
        hash_cycle_unit(self.seed.get(), position, key, salt, self.cycle)
    }
}

pub fn hash_unit(seed: u32, position: f64, key: u64, salt: u32) -> f64 {
    hash_cycle_unit(seed, position, key, salt, 0)
}

// cycle 0 gives `hash_unit`, every other cycle a new value for the same seed, position, key and salt
pub fn hash_cycle_unit(seed: u32, position: f64, key: u64, salt: u32, cycle: u32) -> f64 {
    let mut hash = mix(seed as u64 ^ 0x9E37_79B9_7F4A_7C15);
    hash = mix(hash ^ key);
    hash = mix(hash ^ (math::floor(position) as i64 as u64));
    hash = mix(hash ^ salt as u64);
    if cycle != 0 {
        hash = mix(hash ^ cycle as u64);
    }
    (hash >> 11) as f64 / (1u64 << 53) as f64
}

// splitmix64 finalizer
fn mix(value: u64) -> u64 {
    let mut z = value;
    z = (z ^ (z >> 30)).wrapping_mul(0xBF58_476D_1CE4_E5B9);
    z = (z ^ (z >> 27)).wrapping_mul(0x94D0_49BB_1331_11EB);
    z ^ (z >> 31)
}
