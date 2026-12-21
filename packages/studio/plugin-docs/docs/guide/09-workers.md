---
title: Workers
group: Guide
order: 9
---

# Workers

Some work is too heavy for the audio thread or for the page: transforming an impulse response, analysing a sample,
building a wavetable. A worker does it elsewhere. A worker is a small WebAssembly module of the plugin that runs in a
Web Worker of its own. It gets bytes, computes and returns bytes.

There are two kinds, and a plugin can have both:

| Kind | plugin.json | Called by | Called with |
|---|---|---|---|
| DSP worker | `"workers"` | the DSP module | `abi::submit_job` and `abi::poll_job` |
| Editor worker | `"editorWorkers"` | the editor | `context.wasmWorker(file).call(...)` |

## The worker module

A worker is a Rust crate of its own in the plugin's folder. The file name in plugin.json names the crate:
`"gain_worker.wasm"` is built from `workers/gain-worker/` (underscores become hyphens).

```
my-plugin/
  plugin.json
  Cargo.toml
  src/lib.rs
  workers/
    gain-worker/
      Cargo.toml
      src/lib.rs
```

`workers/gain-worker/Cargo.toml`:

```toml
[package]
name = "gain-worker"
version = "1.0.0"
edition = "2021"
publish = false

[lib]
crate-type = ["cdylib"]

[workspace]

[profile.release]
opt-level = 3
lto = true
panic = "abort"
strip = true
```

The empty `[workspace]` keeps the crate apart from the plugin's own crate. To share code with the DSP, depend on the
kit's crates with paths relative to the worker, for example
`dsp = {path = "../../node_modules/@opendaw/plugin-kit/crates/dsp"}`.

A worker is a normal WebAssembly module, not linked into the engine. It has the standard library, a heap and as much
memory as it grows. It exports:

| Export | Signature | Does |
|---|---|---|
| `memory` | the module's memory | Rust exports it by itself |
| `alloc` | `(length: usize) -> *mut u8` | returns an area of at least `length` bytes, 8 byte aligned and not 0 |
| a method | `(input: *const u8, length: usize, output: *mut u8, capacity: usize) -> i32` | reads `length` bytes at `input`, writes at most `capacity` bytes at `output`, returns how many it wrote, a negative number on an error |

`src/lib.rs` of a worker that halves a float:

```rust
#[no_mangle]
pub extern "C" fn alloc(length: usize) -> *mut u8 {
    let mut buffer = Vec::<u64>::with_capacity(length.div_ceil(8).max(1));
    let pointer = buffer.as_mut_ptr().cast::<u8>();
    core::mem::forget(buffer);
    pointer
}

#[no_mangle]
pub extern "C" fn gain(input: *const u8, length: usize, output: *mut u8, capacity: usize) -> i32 {
    if length != 4 || capacity < 4 {return -1;}
    let input = unsafe { core::slice::from_raw_parts(input, 4) };
    let output = unsafe { core::slice::from_raw_parts_mut(output, 4) };
    let value = f32::from_le_bytes([input[0], input[1], input[2], input[3]]) * 0.5;
    output.copy_from_slice(&value.to_le_bytes());
    4
}
```

The rules of a worker:

1. **No imports.** The module is instantiated with nothing to import. It cannot print, read the clock, fetch or
   call JavaScript. Leave out `wasm-bindgen` and everything that needs the host.
2. **`alloc` is called by the host** to place the input and the output. The host reuses the two areas and asks for
   a larger one only when a call needs more room. `alloc` itself cannot be called as a method.
3. **A method validates its input.** Check `length`, check the format, return a negative number for anything it
   cannot use. Never trust the bytes.
4. **Never write more than `capacity` bytes.** A result larger than `capacity` is an error.
5. **The instance lives on between calls**, statics included, so a worker can keep a large structure built once (the
   Convolver's worker keeps its convolver). A panic or a trap fails the call, and the next call gets a fresh instance.
6. **One call at a time.** Calls to one worker run in order.

Little endian byte order is the WebAssembly order, so `to_le_bytes` and `from_le_bytes` match on both ends. A device
can also send `f32` or `u32` slices as bytes and read them back with `core::slice::from_raw_parts` after checking the
alignment.

## How the kit builds workers

`npm run build` builds every file of `"workers"` and `"editorWorkers"` with
`cargo build --release --target wasm32-unknown-unknown` in the worker's folder, with SIMD128 enabled and the
plugin's target folder. It packs the module into the `.odplug` under its file name. Unlike the DSP module, a worker
builds with your default Rust toolchain, so that toolchain needs the target too:
`rustup target add wasm32-unknown-unknown`.

File names are lower case letters, digits and underscores, starting with a letter, ending in `.wasm`.

## DSP workers

```json
"workers": ["gain_worker.wasm"]
```

The DSP reaches a worker by its index in this list.

[`submit_job`](/rust/abi/fn.submit_job.html)`(worker, method, input, output)` hands a job over:

1. `worker` is the index in `"workers"`, `method` the name of the export.
2. `input` is a list of byte slices, at most [`JOB_INPUT_PARTS`](/rust/abi/constant.JOB_INPUT_PARTS.html)
   (8). The host joins and copies them at once, so they may change right after the call. A header and two channels
   go as three slices, nothing needs to be copied together first.
3. `output` is where the result lands, and its length is the method's `capacity`. The host writes into it only when
   a poll reports the job done, never earlier. Keep `output` in the state and leave it alone until then.
4. It returns `Some(Job)`, or `None` when the job could not be handed over.

[`poll_job`](/rust/abi/fn.poll_job.html)`(job)` returns the job's
[`JobStatus`](/rust/abi/enum.JobStatus.html). Poll once per block:

| Status | Meaning |
|---|---|
| `Pending` | still running, poll again in the next block |
| `Done(bytes)` | the result is in `output`, this many bytes |
| `Failed` | the method returned an error, trapped, or the worker is not available |

`Done` and `Failed` are reported once, after that the job is gone and a poll answers `Failed`.
[`Job`](/rust/abi/struct.Job.html) wraps a `u32`, so a state can keep `job.0` and poll `Job(id)`.

```rust
use abi::{AudioEffect, Block, Job, JobStatus, ParamValue};

pub struct State {
    gain: f32,
    asked: bool,
    job: u32,
    answer: [u8; 4]
}

pub struct Effect;

impl AudioEffect for Effect {
    type State = State;

    fn init(state: &mut State, _sample_rate: f32) {
        state.gain = 0.0;
        state.asked = false;
        state.job = 0;
    }

    fn parameter_changed(_state: &mut State, _id: u32, _value: ParamValue) {}

    fn process_audio(state: &mut State, output: [&mut [f32]; 2], block: &Block) {
        if !state.asked {
            state.asked = true;
            let input = 0.5f32.to_le_bytes();
            state.job = abi::submit_job(0, "gain", &[&input[..]], &mut state.answer).map_or(0, |job| job.0);
        }
        if state.job != 0 {
            match abi::poll_job(Job(state.job)) {
                JobStatus::Pending => {}
                JobStatus::Done(written) => {
                    state.job = 0;
                    if written == 4 {state.gain = f32::from_le_bytes(state.answer)}
                }
                JobStatus::Failed => state.job = 0
            }
        }
        let Some(input) = abi::resolve_input(abi::MAIN_INPUT) else {return};
        let [in_left, in_right] = input.channels();
        let [out_left, out_right] = output;
        for index in block.s0 as usize..block.s1 as usize {
            out_left[index] = in_left[index] * state.gain;
            out_right[index] = in_right[index] * state.gain;
        }
    }
}
```

What to plan for:

1. **A worker may be missing.** A host without plugin workers refuses every job (`submit_job` returns `None`), and a
   worker that failed to start or broke reports `Failed`. The device keeps working: it does the work itself in small
   steps per block (the Convolver loads its impulse response this way), or it plays without the result.
2. **Keep the old result until the new one is complete.** The Convolver plays the previous impulse response until
   the worker's result arrives, then takes it over whole.
3. **Drop results that are no longer wanted.** When the input changed while a job ran (another sample, another
   setting), poll the old job to its end, ignore its result and submit a new one.
4. **Every instance of the device shares the worker.** Jobs of all instances queue at the same worker and run one
   after another.
5. **An export waits for the workers.** When the project is rendered to a file, openDAW waits for running jobs before
   it goes on, so the file sounds like playback. A job that runs longer than 60 seconds in that wait fails, and its
   worker is not used again.
6. **A removed device gets no result.** Its jobs are dropped, nothing is written into the memory of an instance that
   is gone.

In native tests [`set_native_job_runner`](/rust/abi/fn.set_native_job_runner.html) installs a function
that stands in for the workers. It runs at submit with the same arguments (`worker`, `method`, the input slices, the
output) and returns the bytes written, -1 to keep the job pending, another negative number to fail it. The worker
crate itself can be the runner: add `"lib"` to its `crate-type` and call its functions.

## Editor workers

```json
"editorWorkers": ["shout_worker.wasm"]
```

The editor runs one with `context.wasmWorker(file)`. It returns a `PluginEditorContext.WasmWorker`: a module in a
worker of its own, ended with the editor or by `terminate()`.

`call(method, input, {maxResultBytes, signal})` copies `input` (an `ArrayBuffer`) into the module, calls the method with
`maxResultBytes` as `capacity` and resolves with an `ArrayBuffer` of the bytes it wrote. It rejects when the method
does not exist, returns a negative number, returns more than `maxResultBytes`, or traps. `signal` is an optional
`AbortSignal`.

The worker, from a test plugin that writes its text in capitals:

```rust
#[no_mangle]
pub extern "C" fn alloc(length: usize) -> *mut u8 {
    let mut buffer = Vec::<u64>::with_capacity(length.div_ceil(8).max(1));
    let pointer = buffer.as_mut_ptr().cast::<u8>();
    core::mem::forget(buffer);
    pointer
}

#[no_mangle]
pub extern "C" fn shout(input: *const u8, length: usize, output: *mut u8, capacity: usize) -> i32 {
    if length > capacity {return -1;}
    let input = unsafe { core::slice::from_raw_parts(input, length) };
    let output = unsafe { core::slice::from_raw_parts_mut(output, capacity) };
    for (index, byte) in input.iter().enumerate() {output[index] = byte.to_ascii_uppercase();}
    length as i32
}
```

The editor:

```ts
import {createElement} from "@opendaw/lib-jsx"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, fields} = context
    const worker = context.wasmWorker("shout_worker.wasm")
    const name = fields.string("soundfont")
    const label: HTMLElement = <div/>
    const show = (): void => {
        const bytes = new TextEncoder().encode(name.getValue())
        worker.call("shout", bytes.buffer, {maxResultBytes: bytes.length})
            .then(result => {label.textContent = new TextDecoder().decode(result)},
                reason => {label.textContent = String(reason)})
    }
    lifecycle.own(name.subscribe(show))
    show()
    return label
}
```

Rules for the editor side:

1. Create the worker once and reuse it. Every `wasmWorker` call starts a new Web Worker. An editor runs at most 4
   workers, a fifth answers every call with a rejection.
2. Only files listed in `"editorWorkers"` can be started.
3. Size `maxResultBytes` to the largest answer you accept. It is also the room the module gets to write. The host
   caps it at 64 MiB. At most 64 calls of one editor wait for their answer at a time.
4. Handle the rejection. After a trap the next call gets a fresh instance. A module that cannot be instantiated
   rejects every call.
5. A result that changes the project is written with `context.edit(...)` as one undo step, see
   [The Editor](./10-editor.md).
