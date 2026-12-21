---
title: The DSP
group: Guide
order: 6
---

# The DSP

The DSP of a plugin is a Rust crate compiled to WebAssembly. openDAW links the module into its audio engine, in the
engine's memory, next to the stock devices. The module renders audio (an instrument, an audio effect) or note events
(a MIDI effect). It talks to the engine only through the `abi` crate, the host API. The Rust reference of `abi`,
`dsp` and `math` is at [/docs/plugins/rust/abi/](/rust/abi/index.html).

This page covers what every DSP module has: the exports, the state, the audio effect, the block, inputs, parameters,
plain fields, latency and the rules of the audio thread. Instruments and MIDI effects follow in
[Instruments and MIDI Effects](./07-instruments-and-midi.md), samples, soundfonts, tables and values for the editor in
[Host Services in the DSP](./08-host-services.md).

## The crate

The kit's template is a complete crate. `Cargo.toml`:

```toml
[package]
name = "my-gain"
version = "1.0.0"
edition = "2021"
publish = false

[lib]
crate-type = ["cdylib"]

[dependencies]
abi = {path = "node_modules/@opendaw/plugin-kit/crates/abi"}
math = {path = "node_modules/@opendaw/plugin-kit/crates/math"}
dsp = {path = "node_modules/@opendaw/plugin-kit/crates/dsp"}

[workspace]

[profile.release]
opt-level = 3
lto = true
panic = "abort"
strip = true
```

1. `abi` is the host API: the traits, the render templates and every function that asks the engine for something.
2. `math` holds the value mappings (`math::value_mapping`), the harmony helpers (`math::harmony`) and small float
   functions that work without `std`, at the crate root: `floor`, `round`, `sqrt`, `pow`, `exp`, `tan` and
   `mod_euclid` take `f64`, `sin`, `cos`, `fabs`, `lerp`, `db_to_gain` and `gain_to_db` take `f32`, and `PI` and
   `TAU` are `f32`.
3. `dsp` holds tested building blocks: filters (`dsp::svf`, `dsp::biquad`), envelopes (`dsp::adsr`), oscillators,
   ramps (`dsp::ramp`), reverbs, the pulse conversions (`dsp::ppqn`), `dsp::midi_to_hz_base` and more.

The kit builds the crate with Rust nightly for `wasm32-unknown-unknown` as a position independent side module with
SIMD128. `npm run build` does it, see [Getting Started](./03-getting-started.md).

`src/lib.rs` starts with one line and ends with one line in every plugin:

```rust
#![cfg_attr(target_family = "wasm", no_std)]

// the device: a type implementing AudioEffect, Instrument or MidiEffect

abi::export_audio_effect!(Effect);
```

The last line registers the device, like the factory entry of a VST3 or CLAP plugin. It writes the panic handler and
every export the engine reads. `abi::export_instrument!` and `abi::export_midi_effect!` do the same for the other
kinds.

The module is `no_std` in WebAssembly. There is no heap and no allocator. Native builds (`cargo test`) keep `std`, so
tests can use `Vec` and `println!`.

## The module contract

The `export_*` macros write these exports for you. This table is what they generate, for reading and for a plugin
that writes its exports by hand.

The engine reads the module's exports by name and checks the number of arguments of each. A wrong count refuses the
plugin with a message naming the export.

| Export | Signature | Required | Called |
|---|---|---|---|
| `kind` | `() -> u32` | yes | once at load: [`DEVICE_KIND_INSTRUMENT`](/rust/abi/constant.DEVICE_KIND_INSTRUMENT.html), [`DEVICE_KIND_AUDIO_EFFECT`](/rust/abi/constant.DEVICE_KIND_AUDIO_EFFECT.html) or [`DEVICE_KIND_MIDI_EFFECT`](/rust/abi/constant.DEVICE_KIND_MIDI_EFFECT.html), matching `kind` in plugin.json |
| `state_size` | `(sample_rate: f32) -> u32` | yes | once at load: the bytes of one instance's state |
| `process` | `(desc_ptr: u32)` | instrument, audio effect | every render quantum (128 frames) |
| `process_events` | `(from: f64, to: f64, flags: u32, state_ptr: u32, out_ptr: u32, max: u32) -> u32` | MIDI effect | when something downstream pulls notes |
| `init` | `(state_ptr: u32, sample_rate: f32)` | no | once per instance, before anything else |
| `parameter_changed` | `(state_ptr: u32, id: u32, kind: u32, value: f32, modulation: f32)` | no | the initial value, every edit, automation |
| `field_changed` | `(state_ptr: u32, id: u32, kind: u32, bits: u32, len: u32)` | no | an observed plain field changed |
| `sample_changed` | `(state_ptr: u32, id: u32, handle: u32, present: u32)` | no | an observed sample pointer changed |
| `soundfont_changed` | `(state_ptr: u32, id: u32, handle: u32, present: u32)` | no | an observed soundfont pointer changed |
| `table_changed` | `(state_ptr: u32, id: u32, ptr: u32, rows: u32, columns: u32)` | no | an observed table changed |
| `reset` | `(state_ptr: u32)` | no | the transport stopped |
| `release_all` | `(state_ptr: u32, position: f64, out_ptr: u32, max: u32) -> u32` | no | a MIDI effect is disabled or removed |
| `terminate` | `(state_ptr: u32)` | no | once, when the instance is removed for good |

A module exports `process` or `process_events`, one of the two. Every other hook is optional. A missing hook is
never called, so a device without parameters leaves out `parameter_changed`.

`init` and the `*_changed` hooks run outside the render, inside the transaction that changed the project. The one
exception is `parameter_changed` for automation and modulation, which the render templates call inside `process`. The wire arguments (`kind`, `bits`, `handle`, `present`) are decoded by the `abi` crate, so device code works
with typed values. Each section below shows the wrapper to copy.

Limits the engine enforces at load: a module's static data up to 16 MiB, a state up to 256 MiB per instance. Each
module runs on a stack of 256 KiB.

## The state

Every instance of the device has its own state, the trait's `type State`. The engine allocates `state_size` bytes,
`size_of::<State>()` by default, and fills them with zeros. Every trait method receives it as `&mut State`, like the
member variables of a VST3 processor.

```rust
pub struct State {
    gain: f32,
    gain_id: u32
}
```

Rules for the state:

1. No constructor runs and no `Drop` runs. `init` sets every field. A zeroed field is a valid value for numbers,
   booleans and arrays of them, not for every type, so set `Option`s and enums in `init` too.
2. Everything the DSP needs lives in the state: voices, delay lines, scratch buffers, results of workers. There is
   no heap, so no `Vec`, `Box` or `String`.
3. A state can grow with the sample rate, see below.
4. Statics of the module are shared by every instance of the device. Keep per-instance data in the state.

### A state that grows with the sample rate

Buffers whose length depends on the sample rate, like delay lines, follow the struct as a tail. Mark the struct
`#[repr(C)]` so the tail stays last, end it with `tail: [f32; 0]`, and override `state_size` to add the buffers. The
engine allocates the whole block zeroed and aligned to 8 bytes. `init` receives the same sample rate as
`state_size`.

```rust
const MAX_SECONDS: f32 = 2.0;

#[repr(C)]
pub struct State {
    sample_rate: f32,
    capacity: usize,
    write: usize,
    tail: [f32; 0]
}

fn capacity_of(sample_rate: f32) -> usize {
    (sample_rate * MAX_SECONDS) as usize + 1
}

impl State {
    // the two delay lines, left and right
    fn lines(&mut self) -> (&mut [f32], &mut [f32]) {
        let tail = unsafe { core::slice::from_raw_parts_mut(self.tail.as_mut_ptr(), 2 * self.capacity) };
        tail.split_at_mut(self.capacity)
    }
}

impl AudioEffect for Echo {
    type State = State;

    fn state_size(sample_rate: f32) -> u32 {
        (core::mem::size_of::<State>() + 2 * capacity_of(sample_rate) * core::mem::size_of::<f32>()) as u32
    }

    fn init(state: &mut State, sample_rate: f32) {
        state.sample_rate = sample_rate;
        state.capacity = capacity_of(sample_rate);
    }

    fn reset(state: &mut State) {
        let (left, right) = state.lines();
        left.fill(0.0);
        right.fill(0.0);
    }

    // process_audio calls state.lines() and works on the two slices
}
```

A native test allocates the same number of bytes itself, see [Testing natively](#testing-natively).

## An audio effect

The template is a complete audio effect: a gain with one parameter.

```rust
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
```

The trait [`AudioEffect`](/rust/abi/trait.AudioEffect.html) holds the DSP:

| Method | Default | Does |
|---|---|---|
| `type State` | | the state struct |
| `init(state, sample_rate)` | nothing | binds parameters, sidechains, fields and broadcasts, sets every field of the state |
| `parameter_changed(state, id, value)` | nothing | stores a parameter's new value |
| `process_audio(state, output, block)` | required | writes the output for the samples `block.s0..block.s1` |
| `reset(state)` | nothing | clears delay lines, tails and envelopes on a transport stop, keeps the bindings |
| `field_changed(state, id, value)` | nothing | takes a plain field's new value, see [Plain fields](#plain-fields) |
| `sample_changed`, `soundfont_changed`, `table_changed` | nothing | see [Host Services in the DSP](./08-host-services.md) |
| `terminate(state)` | nothing | the device is removed for good |
| `state_size(sample_rate)` | `size_of::<State>()` | the bytes of the state |

`export_audio_effect!` writes a `process` export that hands the quantum to [`render_effect`](/rust/abi/fn.render_effect.html). It does
this per quantum:

1. It resolves the main input. Without one (nothing upstream) it writes silence and returns.
2. For each block it splits the block at the parameter update positions (every 10 pulses while a parameter is
   automated). It calls `process_audio` for the part before each position, then applies the parameter changes there
   through `parameter_changed`.
3. `process_audio` gets the whole quantum's output buffers and a `block` whose `s0..s1` is the part to write. The
   indices are absolute within the quantum, the same indices address the resolved inputs.

`process_audio` writes every sample of `s0..s1` in both channels. The output is not cleared before.

Every method is a trait method, `export_audio_effect!` exports each of them. A plugin implements only the ones it
needs.

## The block

A [`Block`](/rust/abi/struct.Block.html) is a stretch of the quantum with one tempo and one transport
state. A quantum is 128 frames (`dsp::RENDER_QUANTUM`) and holds one or more blocks: a loop wrap or a stop inside the
quantum starts a new one.

| Field | Type | Meaning |
|---|---|---|
| `index` | `u32` | the block's number within the quantum |
| `flags` | [`BlockFlags`](/rust/abi/struct.BlockFlags.html) | the transport state, see below |
| `p0`, `p1` | `f64` | the pulse range `[p0, p1)` the block covers |
| `s0`, `s1` | `u32` | the sample range `[s0, s1)` the block covers |
| `bpm` | `f32` | the tempo |
| `anchor`, `anchor_frame` | `f64`, `i64` | a pulse and the frame it falls on, for `dsp::ppqn::frame_at` |

Positions are in pulses, 960 per quarter note (`dsp::ppqn::QUARTER`, `dsp::ppqn::BAR` is 3840 for a 4/4 bar). The
pulses keep advancing while the transport is stopped, so a block always has a pulse range.

`dsp::ppqn` converts: `pulses_to_samples(pulses, bpm, sample_rate)`, `samples_to_pulses`, `pulses_to_seconds`,
`seconds_to_pulses`. `frame_at(pulse, block.anchor, block.anchor_frame, block.bpm, sample_rate)` gives the frame a
pulse falls on, exactly.

`BlockFlags` wraps a `u32`:

| Flag | Method | Set when |
|---|---|---|
| `TRANSPORTING` | `transporting()` | the transport plays |
| `PLAYING` | `playing()` | the transport plays (the engine sets both together) |
| `DISCONTINUOUS` | `discontinuous()` | the position jumped: a loop wrap or a seek. Only the first part of the block carries it |
| `BPM_CHANGED` | `bpm_changed()` | defined for the wire, the engine does not set it at present. Compare `bpm` instead |

`has(mask)` tests any combination, `BlockFlags(bits)` wraps raw bits (a MIDI effect receives them as `u32`).

`DISCONTINUOUS` concerns a device that follows the position: a sequencer, an LFO synced to the bar, an arpeggiator
releases its own notes or restarts there. A delay or a reverb keeps its buffers across a loop wrap, so the echoes ring
on, and clears them only in `reset`. An instrument never ends its voices there: the host already sends a note-off for
every note that sounds, and the voices release as usual, see
[Jumps, loops and the start of playback](./07-instruments-and-midi.md#jumps-loops-and-the-start-of-playback).

While the transport is stopped, openDAW keeps rendering: each quantum is one block without `PLAYING`, so tails ring
out and meters move.

### Tempo sync

Read the tempo from `block.bpm` in every `process_audio` call and convert note lengths with
`dsp::ppqn::pulses_to_samples(pulses: f64, bpm: f32, sample_rate: f32) -> f64`. A quarter note is
`dsp::ppqn::QUARTER` (960 pulses), an eighth 480, a sixteenth 240. The tempo can change from one block to the next
under tempo automation, so compute the length per call instead of once in `parameter_changed`:

```rust
const PULSES: [f64; 3] = [960.0, 480.0, 240.0]; // 1/4, 1/8, 1/16

fn process_audio(state: &mut State, output: [&mut [f32]; 2], block: &Block) {
    let delay = dsp::ppqn::pulses_to_samples(PULSES[state.time], block.bpm, state.sample_rate) as usize;
    // ...
}
```

## Inputs

An audio effect reads its input by port id. [`resolve_input`](/rust/abi/fn.resolve_input.html) takes
the id and returns an [`AudioInputRef`](/rust/abi/struct.AudioInputRef.html) for the whole quantum, or
`None` when the port is not connected. [`MAIN_INPUT`](/rust/abi/constant.MAIN_INPUT.html) is the
signal that runs through the effect. `channels()` returns `[left, right]`, `left()` and `right()` one each. A mono
source arrives on both channels.

`resolve_input` is cheap and safe in `process_audio`. Call it there, every time.

### Sidechain

A sidechain is a `pointer` field with `"pointerType": "SideChain"` in schema.json (the Gate's `side-chain` at key
30). The user picks the source in the device's sidechain button. [`bind_sidechain`](/rust/abi/fn.bind_sidechain.html)
declares it in `init` and returns its port id. The engine orders the source before the effect.

```rust
const SIDE_CHAIN_FIELD: [u16; 1] = [30];

fn init(state: &mut State, _sample_rate: f32) {
    state.sidechain_id = abi::bind_sidechain(&SIDE_CHAIN_FIELD);
}

fn process_audio(state: &mut State, output: [&mut [f32]; 2], block: &Block) {
    let Some(input) = abi::resolve_input(abi::MAIN_INPUT) else {return};
    let [in_left, in_right] = input.channels();
    let [out_left, out_right] = output;
    // the sidechain when connected, the effect's own input otherwise
    let detector = abi::resolve_input(state.sidechain_id).unwrap_or(input);
    let [key_left, key_right] = detector.channels();
    for index in block.s0 as usize..block.s1 as usize {
        let level = math::fabs(key_left[index]).max(math::fabs(key_right[index]));
        let gain = if level > state.threshold {1.0} else {0.0};
        out_left[index] = in_left[index] * gain;
        out_right[index] = in_right[index] * gain;
    }
}
```

An effect may declare any number of sidechains. An unconnected one resolves to `None`. Instruments can declare
sidechains too, see [Instruments and MIDI Effects](./07-instruments-and-midi.md).

## Parameters

A parameter is a field whose `pointerRules` accept `Automation` (see [schema.json](./05-schema-json.md)). The engine
resolves its value from the field, its automation and its modulation, and hands the result to the device.

### Binding

[`bind_parameter`](/rust/abi/fn.bind_parameter.html) takes the field's path and returns an id. Call it
in `init`, once per parameter, and keep the id in the state. Bindings and observations only work from `init`.

A path is the list of field keys from the device box down to the field, as `u16`:

| Field | Path |
|---|---|
| key 10 of the device box | `[10]` |
| key 1 inside the object at key 50 | `[50, 1]` |
| key 1 inside element 3 of the array at key 20 | `[20, 3, 1]` |

```rust
const VOLUME_FIELD: [u16; 1] = [10];
const ATTACK_FIELD: [u16; 2] = [50, 1];

fn init(state: &mut State, _sample_rate: f32) {
    state.volume_id = abi::bind_parameter(&VOLUME_FIELD);
    state.attack_id = abi::bind_parameter(&ATTACK_FIELD);
}
```

Keys are forever. A project stores the field under its key, the DSP binds the key. Renaming a field in schema.json
changes nothing here, changing a key breaks every saved project.

### Receiving values

`parameter_changed(state, id, value)` is called with the id `bind_parameter` returned:

1. right after `init`, once per parameter, with its current value,
2. on every edit,
3. while a parameter is automated or modulated, at the update positions inside `process` (every 10 pulses).

Compare the id with the stored ids and store the value. Keep the work small: it can run inside the render.

`value` is a [`ParamValue`](/rust/abi/enum.ParamValue.html):

| Variant | Carries |
|---|---|
| `Unit(f32)` | an automation value from 0 to 1, still to be mapped |
| `Float(f32)`, `Int(i32)`, `Bool(bool)` | the field's own value, already real |
| `Modulated {base, kind, sum}` | a base value and a modulation sum, both still to be combined |

Never match `ParamValue` yourself. Pass it to the resolver of the field's type, with the field's mapping:

| Field type | Resolver | Returns |
|---|---|---|
| `float32` | [`float_value`](/rust/abi/fn.float_value.html)`(value, &mapping)` | the real value |
| `int32` | [`int_value`](/rust/abi/fn.int_value.html)`(value, &mapping)` | the real value |
| `boolean` | [`bool_value`](/rust/abi/fn.bool_value.html)`(value)` | `true` at or above the middle |
| `float32` or `int32` | [`unit_value`](/rust/abi/fn.unit_value.html)`(value, &mapping)` | the position from 0 to 1, to map later |

A resolver handles every variant, modulation included: it adds the modulation sum in the 0 to 1 space of the mapping,
clamps and maps back. A resolver for the wrong type panics (`float_value` of an `int32` field), so match the field.

### Mappings

The mapping turns the 0 to 1 of an automation curve or a knob into the real value. It must be the mapping the field's
constraints describe in schema.json, so that the DSP and the editor agree. The mappings live in
`math::value_mapping`, each implements `ValueMapping<Y>` with `y(unit)` and `x(value)`:

| schema.json | Rust mapping |
|---|---|
| `{"min": a, "max": b, "scaling": "linear"}` | `Linear {min: a, max: b}` |
| `{"min": a, "max": b, "scaling": "exponential"}` | `Exponential {min: a, max: b}` |
| `{"min": a, "mid": m, "max": b, "scaling": "decibel"}` | `Decibel::new(a, m, b)` |
| `"decibel"` | `Decibel::default_volume()` (-72, -12, 0) |
| `"unipolar"` | `Linear::unipolar()` |
| `"bipolar"` | `Linear::bipolar()` |
| linear with `"curve": {"type": "power", "exponent": e}` | `Power {exp: e, min: a, max: b}` |
| linear with `"curve": {"type": "center", "center": c}` | `Power::by_center(c, a, b)` (not `const`, build it where you use it) |
| `float32` with `"labels"` | `Values::new(&[0.0, 1.0, 2.0])`, one value per label |
| `int32` `{"min": a, "max": b}` | `LinearInteger {min: a, max: b}` |
| `int32` `{"length": n}` | `LinearInteger {min: 0, max: n - 1}` |
| `int32` `{"values": [...]}` | `Values::new(&[...])` |
| `boolean` | none, use `bool_value` |

```rust
use abi::{bool_value, float_value, int_value, ParamValue};
use math::value_mapping::{Decibel, Exponential, LinearInteger};

const CUTOFF_MAPPING: Exponential = Exponential {min: 20.0, max: 20000.0};
const VOLUME_MAPPING: Decibel = Decibel::default_volume();
const WAVEFORM_MAPPING: LinearInteger = LinearInteger {min: 0, max: 2};

fn parameter_changed(state: &mut State, id: u32, value: ParamValue) {
    if id == state.cutoff_id {
        state.cutoff = float_value(value, &CUTOFF_MAPPING);
    } else if id == state.volume_id {
        state.gain = math::db_to_gain(float_value(value, &VOLUME_MAPPING));
    } else if id == state.waveform_id {
        state.waveform = int_value(value, &WAVEFORM_MAPPING);
    } else if id == state.sync_id {
        state.sync = bool_value(value);
    }
}
```

A decibel mapping returns minus infinity at 0. `db_to_gain` turns that into a gain of 0.

The `parameter_changed` export decodes the wire with `ParamValue::from_wire(kind, value, modulation)`, as in the
template. The `PARAM_KIND_*` constants name the wire kinds.

## Plain fields

A field without automation is a plain field: a setting, a seed, a list of steps, a name. The DSP reads it with
[`observe_field`](/rust/abi/fn.observe_field.html) from `init`. The engine delivers the current value at
once and every later edit, through the `field_changed` export. No mapping, no automation: the device gets the stored
value and keeps a copy in `field_changed`.

The value is a [`FieldValue`](/rust/abi/enum.FieldValue.html):

| Field type | Variant |
|---|---|
| `int32` | `Int(i32)` |
| `float32` | `Float(f32)` |
| `boolean` | `Bool(bool)` |
| `string` | `String(&str)` |
| `array` of `int32` | `Ints(&[i32])` |
| `bytes` | `Bytes(&[u8])` |

`String`, `Ints` and `Bytes` borrow memory that is valid only during the call. Copy what you keep into the state.

```rust
use abi::FieldValue;

const SEED_FIELD: [u16; 1] = [20];
const STEPS_FIELD: [u16; 1] = [30];
const STEPS: usize = 16;

impl AudioEffect for Effect {
    type State = State;

    fn init(state: &mut State, _sample_rate: f32) {
        state.seed_id = abi::observe_field(&SEED_FIELD);
        state.steps_id = abi::observe_field(&STEPS_FIELD);
    }

    fn field_changed(state: &mut State, id: u32, value: FieldValue) {
        if id == state.seed_id {
            if let FieldValue::Int(seed) = value {state.seed = seed as u32}
        } else if id == state.steps_id {
            if let FieldValue::Ints(steps) = value {
                for (target, step) in state.steps.iter_mut().zip(steps.iter()) {*target = *step}
            }
        }
    }

    // process_audio and the rest
}
```

Instruments and MIDI effects have the same method. Field changes arrive inside a transaction, never during the
render.

The ids of `observe_field` and those of `bind_parameter` are separate. Keep them in separate state fields.

## Transport stop

`reset(state)` is called when the transport stops, outside the render. Clear what sounds: voices, delay lines,
reverb tails, envelopes, held notes. Keep the bindings, the parameter values and the sample rate.

## Latency

A device that delays its output (a look-ahead limiter, a linear phase filter) reports the delay with
[`set_latency`](/rust/abi/fn.set_latency.html)`(frames)` from `init`, `parameter_changed` or `process`.
The engine delays the parallel paths by the same amount, so everything stays in time. Report again whenever the delay
changes (the Compressor reports its look-ahead only while it is on).

```rust
fn parameter_changed(state: &mut State, id: u32, value: ParamValue) {
    if id == state.lookahead_id {
        state.lookahead = bool_value(value);
        abi::set_latency(if state.lookahead {LOOKAHEAD_FRAMES} else {0});
    }
}
```

## Rules for the audio thread

1. **No allocation.** There is no heap. Every buffer is part of the state, sized in `state_size`.
2. **No unbounded work.** `process` runs 128 frames at a time on the audio thread. A loop over voices, events or
   samples has a fixed upper bound. Heavy work goes to a worker, see [Workers](./09-workers.md).
3. **Small stack.** The stack is 256 KiB. Large arrays belong in the state, not in local variables.
4. **No panics.** Index within bounds, check divisions, treat every value from a field as untrusted. A pattern match
   on `FieldValue` ignores the variants it does not expect.
5. **Write every output sample** of the range `process_audio` is given.
6. **No NaN or infinity in the output.** Guard filters and feedback paths.

## Panics

The panic handler that the `export_*` macros write calls `abi::panic_to_host`. The kit
builds with immediate abort, so a panic stops the module at once, usually without a message: the audio engine traps
with a `RuntimeError`, openDAW reports the error and restarts the engine. A panic is never a way to handle input.
Return early, clamp or ignore instead.

## Writing exports by hand

A plugin that needs an export the macros do not write leaves the macro out and writes every export itself, with the
signatures of [The module contract](#the-module-contract). [`with_state`](/rust/abi/fn.with_state.html) turns
`state_ptr` into `&mut State`, `ParamValue::from_wire`, `FieldValue::from_wire` and `Table::from_wire` decode the
arguments. The source of the macros in the `abi` crate shows every wrapper.

`render_effect`, `render_instrument` and `render_midi_effect` cover the common cases. A device can read the quantum
itself: [`Ports::from_descriptor`](/rust/abi/struct.Ports.html) gives `frames`, `output` (`[left, right]`),
`state`, `blocks`, `event_scratch` (a buffer to pull events into) and `sample_rate`. The template functions are short
and public, read them in the Rust reference before you replace one. A device that splits blocks itself applies
automation with [`apply_param_changes`](/rust/abi/fn.apply_param_changes.html)`(state, position, apply)`
at the positions [`first_update_position`](/rust/abi/fn.first_update_position.html) and
[`next_update_position`](/rust/abi/fn.next_update_position.html) return (`INFINITY` when no parameter is
automated). `apply_param_changes` reads the changes through [`update_parameters`](/rust/abi/fn.update_parameters.html),
which a device rarely calls itself.

## Testing natively

`cargo test` builds the crate for your machine, with the stable or the nightly toolchain. There every host function is
a stub: `resolve_input` returns `None` until a test sets an input,
`bind_parameter` returns [`native_parameter_id`](/rust/abi/fn.native_parameter_id.html) of the path,
time and harmony helpers assume 4/4 and C major. Test the DSP by calling the trait methods directly:

```rust
#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn plus_six_db_doubles_the_level() {
        let mut state: State = unsafe { core::mem::zeroed() };
        Effect::init(&mut state, 48_000.0);
        Effect::parameter_changed(&mut state, abi::native_parameter_id(&GAIN_FIELD), ParamValue::Float(6.0));
        assert!((state.gain - 1.995).abs() < 0.001);
    }
}
```

Test seams set what the stubs return: [`set_native_input`](/rust/abi/fn.set_native_input.html) and
[`clear_native_input`](/rust/abi/fn.clear_native_input.html) for an effect's input, [`set_native_sample`](/rust/abi/fn.set_native_sample.html),
[`set_native_sample_i16`](/rust/abi/fn.set_native_sample_i16.html) and
[`clear_native_sample`](/rust/abi/fn.clear_native_sample.html) for samples (handles 1 to
[`NATIVE_SAMPLE_SLOTS`](/rust/abi/constant.NATIVE_SAMPLE_SLOTS.html)),
[`set_native_base_frequency`](/rust/abi/fn.set_native_base_frequency.html),
[`set_native_harmony`](/rust/abi/fn.set_native_harmony.html),
[`set_native_job_runner`](/rust/abi/fn.set_native_job_runner.html) for workers, and
[`native_latency`](/rust/abi/fn.native_latency.html) reads what `set_latency` reported. An instrument is
tested through [`dispatch_range`](/rust/abi/fn.dispatch_range.html) with a list of events. Tests in a
`tests/` folder need `crate-type = ["cdylib", "lib"]`.

An audio effect renders its input through `process_audio`. `set_native_input(port, left, right)` copies two
channels that `resolve_input(port)` returns on the test's thread, so tests running in parallel keep their own
inputs. The channels reach at least to the `s1` of the block. A sidechain's port is 0 natively, because
`bind_sidechain` returns 0 there:

```rust
#[test]
fn zero_db_passes_the_input() {
    let mut state: State = unsafe { core::mem::zeroed() };
    Effect::init(&mut state, 48_000.0);
    let input: Vec<f32> = (0..128).map(|index| index as f32 / 128.0).collect();
    abi::set_native_input(abi::MAIN_INPUT, &input, &input);
    let (mut left, mut right) = (vec![0.0f32; 128], vec![0.0f32; 128]);
    let block = Block {index: 0, flags: abi::BlockFlags(abi::BlockFlags::PLAYING), p0: 0.0, p1: 240.0, anchor: 0.0,
        anchor_frame: 0, s0: 0, s1: 128, bpm: 120.0};
    Effect::process_audio(&mut state, [&mut left, &mut right], &block);
    assert_eq!(left, input);
}
```

A state with a tail is allocated with its full size, zeroed and aligned to 8 bytes like the engine does it:

```rust
let mut memory = vec![0u64; (Echo::state_size(48_000.0) as usize).div_ceil(8)];
let state = unsafe { &mut *(memory.as_mut_ptr() as *mut State) };
Echo::init(state, 48_000.0);
```
