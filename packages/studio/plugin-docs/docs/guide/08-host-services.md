---
title: Host Services in the DSP
group: Guide
order: 8
---

# Host Services in the DSP

The engine serves a DSP module more than notes and parameters: the frames of a sample, a soundfont, the plugin's own
child boxes as a table, a string of a referenced box, the tuning reference and a channel to the editor. This page
covers them. The exports and the state are explained in [The DSP](./06-dsp.md).

All observations follow one pattern:

1. In `init`, observe a field by its path and keep the returned id in the state.
2. The engine delivers the current value at once, and every change later, through a trait method
   (`sample_changed`, `soundfont_changed`, `table_changed`, `field_changed`). It does so inside the transaction that
   changed the project, never during the render.
3. The method stores what it got in the state. `process` reads it from there.

## Samples

A sample is a `pointer` field with `"pointerType": "AudioFile"` in schema.json. The editor lets the user drop or pick
a sample, see [Samples and Soundfonts in the Editor](./12-samples-soundfonts-in-the-editor.md).

1. [`observe_sample`](/rust/abi/fn.observe_sample.html)`(path)` in `init` returns an id.
2. The `sample_changed(state_ptr, id, handle, present)` export receives `Some(handle)` when the pointer refers to a
   sample, `None` when it is empty. Keep the handle as `Option<u32>`.
3. In `process`, [`resolve_sample`](/rust/abi/fn.resolve_sample.html)`(handle)` returns a
   [`SampleRef`](/rust/abi/struct.SampleRef.html) once the frames are loaded, `None` while they load.
   Resolve it every block, it is cheap. Never keep a `SampleRef` or a slice of it across blocks.

`SampleRef` describes the loaded frames:

| Field | Meaning |
|---|---|
| `frame_count` | frames per channel |
| `channel_count` | 1 or 2 |
| `sample_rate` | the sample's own rate in Hz. Play at `sample_rate / engine rate` to keep the pitch |
| `format` | [`SAMPLE_FORMAT_F32`](/rust/abi/constant.SAMPLE_FORMAT_F32.html) or [`SAMPLE_FORMAT_I16`](/rust/abi/constant.SAMPLE_FORMAT_I16.html), how the frames are stored |
| `frames_ptr` | where the frames start, used by `view()` |

The frames are stored as 32 bit floats or as 16 bit integers, whichever the file had. `view()` returns a
[`SampleView`](/rust/abi/enum.SampleView.html), `F32 {left, right}` or `I16 {left, right}`. A mono sample
answers `right` with `left`. The macro [`with_planes!`](/rust/abi/macro.with_planes.html) runs one body
for both formats: write the reader generic over `math::Pcm`, whose `to_f32()` turns an `i16` into the float a WAV
decoder gives (`value / 32768`).

### A one-shot sample player

Schema field 10: `{"type": "pointer", "name": "sample", "pointerType": "AudioFile", "mandatory": false}`.

```rust
#![cfg_attr(target_family = "wasm", no_std)]

use abi::{Block, EventRecord, Instrument, EVENT_CHOKE, EVENT_NOTE_ON};
use math::Pcm;

const SAMPLE_POINTER: [u16; 1] = [10];
const VOICES: usize = 8;

#[derive(Clone, Copy)]
pub struct Voice {
    active: bool,
    position: f64,
    ratio: f64,
    gain: f32
}

const IDLE: Voice = Voice {active: false, position: 0.0, ratio: 0.0, gain: 0.0};

pub struct State {
    voices: [Voice; VOICES],
    sample_rate: f32,
    sample: Option<u32>,
    sample_id: u32
}

// linear interpolation, silent past the end
fn read<T: Pcm>(plane: &[T], position: f64) -> f32 {
    let index = position as usize;
    if index + 1 >= plane.len() {return 0.0}
    let fraction = (position - index as f64) as f32;
    let current = plane[index].to_f32();
    current + (plane[index + 1].to_f32() - current) * fraction
}

pub struct Player;

impl Instrument for Player {
    type State = State;

    fn init(state: &mut State, sample_rate: f32) {
        state.voices = [IDLE; VOICES];
        state.sample_rate = sample_rate;
        state.sample = None;
        state.sample_id = abi::observe_sample(&SAMPLE_POINTER);
    }

    fn sample_changed(state: &mut State, id: u32, sample: Option<u32>) {
        if id == state.sample_id {state.sample = sample}
    }

    fn handle_event(state: &mut State, event: &EventRecord) {
        if event.kind == EVENT_NOTE_ON {
            let Some(voice) = state.voices.iter_mut().find(|voice| !voice.active) else {return};
            let semitones = event.pitch as f64 - 60.0 + event.cent as f64 / 100.0;
            *voice = Voice {active: true, position: 0.0, ratio: math::pow(2.0, semitones / 12.0), gain: event.velocity};
        } else if event.kind == EVENT_CHOKE {
            state.voices = [IDLE; VOICES];
        }
    }

    fn process_audio(state: &mut State, output: [&mut [f32]; 2], _block: &Block) {
        let Some(sample) = state.sample.and_then(abi::resolve_sample) else {
            state.voices = [IDLE; VOICES];
            return;
        };
        let step = sample.sample_rate as f64 / state.sample_rate as f64;
        let [out_left, out_right] = output;
        abi::with_planes!(sample, |left, right| for voice in state.voices.iter_mut().filter(|voice| voice.active) {
            for index in 0..out_left.len() {
                if voice.position + 1.0 >= left.len() as f64 {
                    voice.active = false;
                    break;
                }
                out_left[index] += read(left, voice.position) * voice.gain;
                out_right[index] += read(right, voice.position) * voice.gain;
                voice.position += voice.ratio * step;
            }
        });
    }

    fn reset(state: &mut State) {
        state.voices = [IDLE; VOICES];
    }
}

abi::export_instrument!(Player);
```

Points to copy from it:

1. No sample, or one still loading: stay silent and drop the voices. The handle can point to a sample that was just
   replaced.
2. The playback rate is `sample.sample_rate / engine rate` times the pitch ratio.
3. Bound every read by `plane.len()`.

An audio effect uses samples the same way (the Convolver reads its impulse response). It exports `sample_changed`
and handles it in its own function, `AudioEffect` has no such method.

## Soundfonts

A soundfont is a `pointer` field with `"pointerType": "SoundfontFile"`. The editor or the plugin's import module sets
it, see [Samples and Soundfonts in the Editor](./12-samples-soundfonts-in-the-editor.md) and [Import](./13-import.md).

1. [`observe_soundfont`](/rust/abi/fn.observe_soundfont.html)`(path)` in `init` returns an id.
2. The trait method `soundfont_changed(state, id, soundfont)` receives `Some(handle)` or `None`, like
   `sample_changed`.
3. [`resolve_soundfont`](/rust/abi/fn.resolve_soundfont.html)`(handle)` returns a
   [`SoundfontRef`](/rust/abi/struct.SoundfontRef.html) once it is loaded. `bytes()` is the soundfont as
   one block of bytes in engine memory, `ptr` its address.

openDAW reads the `.sf2` file on the main thread and hands the engine a simplified form: every preset as a list of
regions with all generators already resolved, every sample as normalized 32 bit float frames, mono. The device reads
it in place, by offset. All numbers are little endian.

| Part | Size | Layout |
|---|---|---|
| Header | 32 bytes | magic `u32` (`0x4F534632`), version `u32` (1), sample count `u32`, region count `u32`, preset count `u32`, samples offset `u32`, regions offset `u32`, presets offset `u32` |
| Sample | 24 bytes each | frames offset `u32` (from the start of the bytes), frame count `u32`, sample rate `f32`, loop start `u32`, loop end `u32`, root `u32` |
| Region | 40 bytes each | key low `u8`, key high `u8`, velocity low `u8`, velocity high `u8`, sample index `u32`, root key `u32`, loop mode `u32` (0 none, 1 loop), pan `f32`, attack `f32`, decay `f32`, sustain `f32`, release `f32`, tune `f32` |
| Preset | 8 bytes each | first region `u32`, region count `u32` |
| Frames | | the samples' frames as `f32`, one plane per sample |

Times are in seconds, sustain is a level from 0 to 1, pan from -0.5 to 0.5, tune in cents on top of the root key,
loop points relative to the sample's start. A note plays every region of the preset whose key and velocity range hold
it (velocity as `round(velocity * 127)`). Which preset plays is the plugin's choice, usually a plain `int32` field it
observes. Check the magic before reading, and fall back to preset 0 when the index is out of range.

```rust
fn read_u32(bytes: &[u8], offset: usize) -> u32 {
    u32::from_le_bytes([bytes[offset], bytes[offset + 1], bytes[offset + 2], bytes[offset + 3]])
}

fn preset_regions(bytes: &[u8], preset: u32) -> Option<(u32, u32)> {
    if bytes.len() < 32 || read_u32(bytes, 0) != 0x4F53_4632 {return None}
    let count = read_u32(bytes, 16);
    if count == 0 {return None}
    let index = if preset < count {preset} else {0};
    let base = read_u32(bytes, 28) as usize + index as usize * 8;
    Some((read_u32(bytes, base), read_u32(bytes, base + 4)))
}
```

A sample's frames are at `soundfont.ptr + frames offset`, as a slice:
`unsafe { core::slice::from_raw_parts((soundfont.ptr + offset) as *const f32, frame_count as usize) }`. The stock
Soundfont device (`crates/stock-devices/device-soundfont`) is a complete reader and player.

## Tables

A device with a variable number of parts keeps one box per part (see [schema.json](./05-schema-json.md)): the
Sampler's zones, the Euclid's lanes. [`observe_table`](/rust/abi/fn.observe_table.html)`(hub_path,
columns)` reads all of them as one table: one row per child box, one 32 bit word per column. `hub_path` is the
device's `field` the children point into.

A column is a [`TableColumn`](/rust/abi/struct.TableColumn.html):

| Constructor | The word holds |
|---|---|
| `TableColumn::value(key)` | the child's field `key`: an int, the bits of a float, a bool as 0 or 1 |
| `TableColumn::sample(key)` | the sample handle of the child's `AudioFile` pointer `key`, ready for `resolve_sample` |
| `TableColumn::target(key, target_key)` | the int field `target_key` of the box the child's pointer `key` refers to |

A pointer column holds [`TABLE_NONE`](/rust/abi/constant.TABLE_NONE.html) while the pointer is empty,
and so does a value column whose field does not exist.

The `table_changed(state_ptr, id, ptr, rows, columns)` export receives a new snapshot whenever a child is added or
removed or an observed field changes, once per transaction. `Table::from_wire(ptr, rows, columns)` makes a
[`Table`](/rust/abi/struct.Table.html) of it. Keep the `Table` in the state and read it in `process`:
its words stay valid and unchanged until the next delivery. `Table::empty()` is the value before the first one.

| Method | Returns |
|---|---|
| `rows()`, `columns()` | the size |
| `int(row, column)`, `float(row, column)`, `bool(row, column)` | a cell as the type its field has |
| `link(row, column)` | a pointer cell, `None` while the pointer is empty |
| `word(row, column)` | the raw word |

A cell outside the table panics, so loop over `rows()`. Rows are ordered by the child boxes' ids, an order without
meaning. A device that needs an order observes the child's `index` field and sorts by it. Rows can move between
deliveries: a sounding voice copies what it needs instead of keeping a row number.

```rust
use abi::{Table, TableColumn};

const LANES_HUB: [u16; 1] = [14];
// key 2 is the lane's index, 3 its note, 4 its level, 5 its sample
const LANE_COLUMNS: [TableColumn; 4] = [TableColumn::value(2), TableColumn::value(3), TableColumn::value(4), TableColumn::sample(5)];

// the two trait methods of the device
fn init(state: &mut State, _sample_rate: f32) {
    state.lanes = Table::empty();
    state.lanes_id = abi::observe_table(&LANES_HUB, &LANE_COLUMNS);
}

fn table_changed(state: &mut State, id: u32, table: Table) {
    if id == state.lanes_id {state.lanes = table}
}

fn level_of(state: &State, note: i32) -> f32 {
    let lanes = &state.lanes;
    for row in 0..lanes.rows() {
        if lanes.int(row, 1) == note {return lanes.float(row, 2)}
    }
    0.0
}
```

A table delivers field values, not parameters: a child's field is read as stored, without automation.

## Values for the editor

The DSP can publish live values that the editor draws: a meter, a playhead, the step that plays, a spectrum. The
values travel through a broadcast slot, a small piece of engine memory the device writes into and the studio sends
to the editor about every frame.

| Function | Slot | The editor reads it with |
|---|---|---|
| [`bind_broadcast`](/rust/abi/fn.bind_broadcast.html)`(path, len)` | `len` floats | `project.floats(key, ...)` |
| [`bind_broadcast_float`](/rust/abi/fn.bind_broadcast_float.html)`(path)` | one float | `project.float(key, ...)` |
| [`bind_broadcast_int_array`](/rust/abi/fn.bind_broadcast_int_array.html)`(path, len)` | `len` ints, overwritten in place | `project.integers(key, ...)` |
| [`bind_broadcast_ints`](/rust/abi/fn.bind_broadcast_ints.html)`(path, ring_len)` | a ring of `ring_len` ints, read once | `project.integers(key, ...)` |

1. Bind in `init` and keep the id. The path is one key, `[0]` or `[1001]`, and the editor names the same key.
2. [`broadcast_ptr`](/rust/abi/fn.broadcast_ptr.html)`(id)` returns the slot's address, 0 until the
   engine has created it after `init`. Ask for it while rendering and skip writing while it is 0. Once it is not 0 it
   stays the same for the device's life, so a device may keep it in the state. Native builds always return 0.
3. Write the current values every block. Cheap values are simply written. `process_audio` can run several times per
   quantum (the template splits it at parameter changes), so a value measured over the quantum, like a peak, is
   accumulated across the calls and not overwritten by the last part.
4. [`broadcast_active`](/rust/abi/fn.broadcast_active.html)`(id)` tells whether the editor listens.
   Skip expensive work (a spectrum) while it does not.

The engine already publishes the output level of every instrument and audio effect at the device's own address, four
floats `[peakLeft, peakRight, rmsLeft, rmsRight]` with a 250 ms peak decay. The editor reads them with
`project.floats(undefined, ...)`, so a meter of the device's output needs no DSP code. Bind your own slots at keys for
everything else.

The DSP, from the Tuner:

```rust
fn init(state: &mut State, sample_rate: f32) {
    state.detector.prepare(sample_rate);
    state.broadcast_id = abi::bind_broadcast(&[0], 3);
}

fn process_audio(state: &mut State, output: [&mut [f32]; 2], block: &Block) {
    // ... the audio ...
    let ptr = abi::broadcast_ptr(state.broadcast_id);
    if ptr != 0 {
        let values = unsafe { core::slice::from_raw_parts_mut(ptr as *mut f32, 3) };
        values.copy_from_slice(&[state.detector.frequency, state.detector.confidence, state.detector.level]);
    }
}
```

The editor, through `PluginEditorContext.Project` (see [The Editor](./10-editor.md)):

```ts
import {createElement} from "@opendaw/lib-jsx"
import type {PluginEditorContext} from "@opendaw/studio-adapters"

export default (context: PluginEditorContext): HTMLElement => {
    const {lifecycle, project} = context
    const label: HTMLElement = <div/>
    lifecycle.own(project.floats(0, ([frequency, confidence]) => {
        label.textContent = confidence > 0.5 ? `${frequency.toFixed(1)} Hz` : "-"
    }))
    return label
}
```

### The ring

`bind_broadcast_ints` is for events the editor must not miss, a note that passed or a hit. The slot holds
`1 + ring_len` ints: index 0 is the write position, the ring follows. The device appends and advances the position.
The studio reads the entries once per frame, ends them with a 0 and resets the position. So every entry must be
non-zero, the editor stops at the first 0. The Velocity effect sets bit 16 in every entry for that reason:

```rust
const RING_LEN: u32 = 1024;

// in init
state.ring_id = abi::bind_broadcast_ints(&[0], RING_LEN);

// for every note-on
if state.ring_ptr == 0 {state.ring_ptr = abi::broadcast_ptr(state.ring_id)}
if state.ring_ptr != 0 {
    let ints = unsafe { core::slice::from_raw_parts_mut(state.ring_ptr as *mut i32, (RING_LEN + 1) as usize) };
    let index = (ints[0].max(0) as usize).min(RING_LEN as usize - 1);
    ints[1 + index] = (event.pitch as i32) | (1 << 16);
    ints[0] = index as i32 + 1;
}
```

```ts
lifecycle.own(project.integers(0, entries => {
    for (const entry of entries) {
        if (entry === 0) {break}
        const pitch = entry & 0xFF
        // ...
    }
}))
```

## A string of a referenced box

[`observe_target_string`](/rust/abi/fn.observe_target_string.html)`(path, field_key)` follows a
`pointer` field and delivers the `string` field `field_key` of the box it refers to, through `field_changed` as
`FieldValue::String`. An empty pointer, or a box without that field, delivers an empty string. Its ids share the id
space of `observe_field`. The Neural Amp uses it for the model JSON of the `NeuralAmpModel` box its `model` pointer
refers to. The string is valid only during the call, copy what you need into the state.

## The tuning reference

[`base_frequency`](/rust/abi/fn.base_frequency.html)`()` is the project's tuning reference in Hz, 440 by
default. Read it at each note-on and compute the voice's frequency with
`dsp::midi_to_hz_base(pitch + cent / 100.0, abi::base_frequency())`. Key 69 (A3 in openDAW) sounds at the reference.

## The device's own id

[`self_uuid`](/rust/abi/fn.self_uuid.html)`()` returns the 16 bytes of the device box's uuid. Call it in
`init` only, and keep what you need. The uuid is stored with the project, so it is a stable seed for anything random
that must sound the same each time.
