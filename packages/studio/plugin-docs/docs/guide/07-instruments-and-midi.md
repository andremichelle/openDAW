---
title: Instruments and MIDI Effects
group: Guide
order: 7
---

# Instruments and MIDI Effects

An instrument turns notes into audio. A MIDI effect turns notes into other notes: it transposes, filters, repeats or
generates them, and produces no audio. Both work with the same note event and the same time helpers. Read
[The DSP](./06-dsp.md) first: the exports, the state and the parameters work the same way here.

## Notes

A note arrives as an [`EventRecord`](/rust/abi/struct.EventRecord.html):

| Field | Type | Meaning |
|---|---|---|
| `kind` | `u32` | what the event is, see below |
| `position` | `f64` | where it happens, in pulses (960 per quarter note) |
| `offset` | `u32` | the sample offset in the quantum, filled for the instrument. A MIDI effect leaves it |
| `id` | `u32` | the note's id. A note-off carries the id of its note-on |
| `pitch` | `u32` | the key, 0 to 127. Key 60 is C3 in openDAW |
| `velocity` | `f32` | 0 to 1 on a note-on |
| `cent` | `f32` | fine tuning in cents on top of the key |
| `duration` | `f64` | the length in pulses on a note-on, 0 on other events |

| Kind | Meaning |
|---|---|
| [`EVENT_NOTE_ON`](/rust/abi/constant.EVENT_NOTE_ON.html) | a note starts |
| [`EVENT_NOTE_OFF`](/rust/abi/constant.EVENT_NOTE_OFF.html) | the note with this `id` ends |
| [`EVENT_CHOKE`](/rust/abi/constant.EVENT_CHOKE.html) | release every voice fast and without a click (a choke group of the Playfield) |
| [`EVENT_PARAM`](/rust/abi/constant.EVENT_PARAM.html) | a parameter update position. The templates consume it, device code does not see it |

An instrument does not need `duration`, a matching note-off always follows. A MIDI effect that moves a note keeps the
note-off with it through the `id`.

## Instruments

An instrument implements [`Instrument`](/rust/abi/trait.Instrument.html) and calls
[`render_instrument`](/rust/abi/fn.render_instrument.html) from its `process` export.

| Method | Default | Does |
|---|---|---|
| `type State` | | the state struct |
| `init(state, sample_rate)` | nothing | binds and observes, sets every field |
| `process_audio(state, output, block)` | required | adds the sounding voices into `output` for one chunk |
| `handle_event(state, event)` | required | starts or ends a voice |
| `parameter_changed(state, id, value)` | nothing | stores a parameter |
| `field_changed(state, id, value)` | nothing | stores a plain field |
| `sample_changed(state, id, sample)` | nothing | stores a sample handle, see [Host Services](./08-host-services.md) |
| `soundfont_changed(state, id, soundfont)` | nothing | stores a soundfont handle |
| `table_changed(state, id, table)` | nothing | stores a table |
| `generate_events(state, from, to, flags, out)` | writes nothing | the instrument's own notes, see below |
| `const GENERATES` | `false` | `true` when `generate_events` writes notes |
| `reset(state)` | nothing | drops every voice on a transport stop |
| `finish(state, output)` | nothing | once per quantum after all blocks, over the whole output |

`render_instrument` does this per quantum:

1. It clears the output.
2. For each block it pulls the note events for `[p0, p1)`, adds the instrument's generated notes and the parameter
   update positions, converts every position to a sample offset and sorts them. At an equal offset a note-off comes
   first, then a parameter update, then a note-on, so a note that starts on an update position sees the new value.
3. It renders in chunks between events: `process_audio` up to the next event, then `handle_event` at its offset (or the
   parameter changes at an update position), then the next chunk. Every note is sample accurate.
4. It calls `finish` once.

`process_audio` receives slices of exactly one chunk. Write from index 0 to `output[0].len()`. The `block` passed is
the chunk's: `s0` is 0, `s1` the length, `p0..p1` the chunk's pulses, `bpm` and `flags` carried over (the one-shot
flags only on the first chunk). This differs from an audio effect, which gets the whole quantum and absolute indices.

Add into the output (`+=`), because every voice adds its share. The output starts at zero.

### A polyphonic sine

A complete instrument with one parameter, the release time. Schema field 10:
`{"type": "float32", "name": "release", "value": 0.1, "constraints": {"min": 0.001, "max": 4, "scaling": "exponential"}, "unit": "s", "pointerRules": {...}}`.

```rust
#![cfg_attr(target_family = "wasm", no_std)]

use abi::{float_value, Block, EventRecord, Instrument, ParamValue, EVENT_CHOKE, EVENT_NOTE_OFF, EVENT_NOTE_ON};
use dsp::midi_to_hz_base;
use math::value_mapping::Exponential;
use math::TAU;

const RELEASE_FIELD: [u16; 1] = [10];
const RELEASE_MAPPING: Exponential = Exponential {min: 0.001, max: 4.0};
const VOICES: usize = 16;

#[derive(Clone, Copy)]
pub struct Voice {
    active: bool,
    releasing: bool,
    id: u32,
    phase: f32,
    increment: f32,
    gain: f32,
    level: f32,
    age: u32
}

const IDLE: Voice = Voice {active: false, releasing: false, id: 0, phase: 0.0, increment: 0.0, gain: 0.0, level: 0.0, age: 0};

pub struct State {
    voices: [Voice; VOICES],
    sample_rate: f32,
    release_step: f32,
    release_id: u32,
    counter: u32
}

fn oldest(voices: &[Voice; VOICES]) -> usize {
    let mut oldest = 0;
    for (index, voice) in voices.iter().enumerate() {
        if voice.age < voices[oldest].age {oldest = index}
    }
    oldest
}

pub struct Sine;

impl Instrument for Sine {
    type State = State;

    fn init(state: &mut State, sample_rate: f32) {
        state.voices = [IDLE; VOICES];
        state.sample_rate = sample_rate;
        state.release_step = 1.0 / (0.1 * sample_rate);
        state.counter = 0;
        state.release_id = abi::bind_parameter(&RELEASE_FIELD);
    }

    fn parameter_changed(state: &mut State, id: u32, value: ParamValue) {
        if id == state.release_id {
            state.release_step = 1.0 / (float_value(value, &RELEASE_MAPPING) * state.sample_rate);
        }
    }

    fn handle_event(state: &mut State, event: &EventRecord) {
        match event.kind {
            EVENT_NOTE_ON => {
                let index = state.voices.iter().position(|voice| !voice.active).unwrap_or_else(|| oldest(&state.voices));
                let frequency = midi_to_hz_base(event.pitch as f32 + event.cent / 100.0, abi::base_frequency());
                state.counter = state.counter.wrapping_add(1);
                state.voices[index] = Voice {active: true, releasing: false, id: event.id, phase: 0.0,
                    increment: frequency / state.sample_rate, gain: event.velocity * 0.2, level: 1.0, age: state.counter};
            }
            EVENT_NOTE_OFF => {
                for voice in state.voices.iter_mut().filter(|voice| voice.active && voice.id == event.id) {
                    voice.releasing = true;
                }
            }
            EVENT_CHOKE => {
                for voice in state.voices.iter_mut() {voice.releasing = true}
            }
            _ => {}
        }
    }

    fn process_audio(state: &mut State, output: [&mut [f32]; 2], _block: &Block) {
        let [left, right] = output;
        let release_step = state.release_step;
        for voice in state.voices.iter_mut().filter(|voice| voice.active) {
            for index in 0..left.len() {
                let value = math::sin(voice.phase * TAU) * voice.gain * voice.level;
                left[index] += value;
                right[index] += value;
                voice.phase += voice.increment;
                if voice.phase >= 1.0 {voice.phase -= 1.0}
                if voice.releasing {
                    voice.level -= release_step;
                    if voice.level <= 0.0 {
                        voice.active = false;
                        break;
                    }
                }
            }
        }
    }

    fn reset(state: &mut State) {
        state.voices = [IDLE; VOICES];
    }
}

abi::export_instrument!(Sine);
```

Points to copy from it:

1. Voices are a fixed pool in the state. When all are busy the oldest one is taken.
2. A note-off finds its voice by `id`, never by pitch: two notes of one key can overlap.
3. `EVENT_CHOKE` releases everything quickly.
4. `abi::base_frequency()` is the project's tuning reference. Read it per note-on, see
   [Host Services](./08-host-services.md).
5. `reset` drops every voice, so the next playback starts silent.
6. Nothing ends a voice but a note-off, a choke and `reset`. Neither `DISCONTINUOUS` nor a change of `TRANSPORTING`
   or `PLAYING` touches the voices.

### Jumps, loops and the start of playback

When playback starts, the transport loops back or the user moves the playhead, the host sends a note-off for every
note that sounds, then the notes at the new position. An instrument only follows these events, so its release tails
ring out across a loop wrap and the first note after the jump plays.

Never end, clear or reset the voices on `DISCONTINUOUS`, in `process_audio` or anywhere else. A note that starts on
the first sample of a block reaches `handle_event` before the first `process_audio` of that block, and that call
carries the block's `DISCONTINUOUS`. A synth that ends its voices there drops the note on bar 1 beat 1 when playback
starts and the first note after every loop wrap, and cuts the tails of the notes before the wrap.

`DISCONTINUOUS` is for state that follows the position: a pattern, an LFO synced to the bar, a groove (see Grooves
below). An instrument that sequences its own notes in `generate_events` ends those notes there, as the generator
rules below describe.

`export_instrument!(Sine)` exports every method of the trait, so `field_changed`, `sample_changed`,
`soundfont_changed`, `table_changed` and `terminate` only need an implementation in the trait.

### Audio inputs of an instrument

An instrument has no main input, but it can declare sidechains with `bind_sidechain`, as an effect does. Its input
buffers cover the whole quantum while `process_audio` gets one chunk.
[`chunk_start`](/rust/abi/fn.chunk_start.html) is the quantum frame where the current chunk starts:

```rust
fn process_audio(state: &mut State, output: [&mut [f32]; 2], _block: &Block) {
    let [left, right] = output;
    let Some(input) = abi::resolve_input(state.input_id) else {return};
    let start = abi::chunk_start();
    let [in_left, in_right] = input.channels();
    for index in 0..left.len() {
        left[index] += in_left[start + index] * state.level;
        right[index] += in_right[start + index] * state.level;
    }
}
```

### Notes from the instrument itself

An instrument with its own sequencer (a step pattern, a drum machine) writes its notes in `generate_events` and sets
`const GENERATES: bool = true`. The notes join the pulled notes and reach `handle_event` the same way, sample accurate.

1. Write note events with positions in `[from, to)` into `out`, at most `out.len()`, and return the count.
2. Give every note-on a unique `id` and a matching note-off later, with the same `id` and `pitch`.
3. With `GENERATES` set, the template splits each block at the parameter update positions and calls
   `generate_events` for each part with the parameters of that moment.

A generator whose steps lie on a grid can ask for a parameter's automated value at a step position the update clock
has not reached yet: [`parameter_at`](/rust/abi/fn.parameter_at.html)`(id, position)` returns
`Some(ParamValue)`, or `None` when only the clock knows it (keep the value `parameter_changed` gave).

## MIDI effects

A MIDI effect is pulled. When something downstream needs the notes of `[from, to)`, the engine calls the effect's
`process_events`. The effect pulls its own input for a range it chooses, transforms it and writes the result.

The simple case implements [`MidiEffect`](/rust/abi/trait.MidiEffect.html) and calls
[`render_midi_effect`](/rust/abi/fn.render_midi_effect.html):

| Method | Default | Does |
|---|---|---|
| `type State` | | the state struct |
| `init(state, sample_rate)` | nothing | binds and observes |
| `parameter_changed(state, id, value)` | nothing | stores a parameter |
| `transform(state, input, output)` | required | writes the output events, returns their count |

`render_midi_effect` splits `[from, to)` at the parameter update positions, pulls the input for each part with
[`pull_events`](/rust/abi/fn.pull_events.html), applies the parameters there and calls `transform`.
Without automation that is one pull over the whole range.

Rules for `transform`:

1. Write at most `output.len()` events and return how many.
2. Input and output need not match one to one. Drop events (a note out of range is ignored, never clamped), or write
   more than came in.
3. Keep `position` unless the effect moves notes in time. Leave `offset` alone.
4. Pass events of kinds you do not handle through unchanged.
5. A note-off must match what its note-on became. An effect that changes the pitch remembers the new pitch per `id`
   and gives it to the note-off, even when the setting changed in between.
6. Keep the output sorted by position.

### A transpose

Schema field 10 is an `int32` parameter from -24 to 24.

```rust
#![cfg_attr(target_family = "wasm", no_std)]

use abi::{int_value, EventRecord, MidiEffect, ParamValue, EVENT_NOTE_OFF, EVENT_NOTE_ON};
use math::value_mapping::LinearInteger;

const SEMITONES_FIELD: [u16; 1] = [10];
const SEMITONES_MAPPING: LinearInteger = LinearInteger {min: -24, max: 24};
const MAX_HELD: usize = 64;

pub struct State {
    semitones: i32,
    semitones_id: u32,
    // the notes that passed: their id and the pitch they were given
    held: [(u32, u32); MAX_HELD],
    held_count: usize
}

impl State {
    fn remember(&mut self, id: u32, pitch: u32) -> bool {
        if self.held_count == MAX_HELD {return false}
        self.held[self.held_count] = (id, pitch);
        self.held_count += 1;
        true
    }

    fn recall(&mut self, id: u32) -> Option<u32> {
        let index = self.held[..self.held_count].iter().position(|(held, _)| *held == id)?;
        let (_, pitch) = self.held[index];
        self.held_count -= 1;
        self.held[index] = self.held[self.held_count];
        Some(pitch)
    }
}

pub struct Transpose;

impl MidiEffect for Transpose {
    type State = State;

    fn init(state: &mut State, _sample_rate: f32) {
        state.semitones = 0;
        state.held_count = 0;
        state.semitones_id = abi::bind_parameter(&SEMITONES_FIELD);
    }

    fn parameter_changed(state: &mut State, id: u32, value: ParamValue) {
        if id == state.semitones_id {state.semitones = int_value(value, &SEMITONES_MAPPING)}
    }

    fn transform(state: &mut State, input: &[EventRecord], output: &mut [EventRecord]) -> usize {
        let mut count = 0;
        for event in input {
            if count == output.len() {break}
            let mut result = *event;
            if event.kind == EVENT_NOTE_ON {
                let pitch = event.pitch as i32 + state.semitones;
                // out of range or no room to remember it: the note and its note-off are ignored
                if !(0..=127).contains(&pitch) || !state.remember(event.id, pitch as u32) {continue}
                result.pitch = pitch as u32;
            } else if event.kind == EVENT_NOTE_OFF {
                let Some(pitch) = state.recall(event.id) else {continue};
                result.pitch = pitch;
            }
            output[count] = result;
            count += 1;
        }
        count
    }

    fn reset(state: &mut State) {
        state.held_count = 0;
    }

    // the effect was disabled or removed: end every note that passed it
    fn release_all(state: &mut State, position: f64, output: &mut [EventRecord]) -> usize {
        let count = state.held_count.min(output.len());
        for (slot, (id, pitch)) in output.iter_mut().zip(state.held[..count].iter()) {
            *slot = EventRecord {position, offset: 0, kind: EVENT_NOTE_OFF, id: *id, pitch: *pitch, velocity: 0.0, cent: 0.0, duration: 0.0};
        }
        state.held_count = 0;
        count
    }
}

abi::export_midi_effect!(Transpose);
```

### release_all

When the user disables or removes a MIDI effect while notes sound, the notes that passed it would never end. The
trait method `release_all(state, position, output)` writes a note-off for every note the effect started (or changed),
at most `output.len()`, returns the count and forgets them. Every effect that holds notes implements it.

### Generating notes

An effect that makes its own notes (an arpeggiator, a step sequencer, a Euclidean generator) writes `process_events`
itself, so it leaves out `export_midi_effect!` and writes its exports by hand, see
[Writing exports by hand](./06-dsp.md#writing-exports-by-hand). [`render_sub_ranges`](/rust/abi/fn.render_sub_ranges.html) keeps the parameter handling of the
template: it splits the range at the update positions, pulls each part and hands it to a closure with the part's
range and flags.

The example plays key 60 (C3) every quarter, eighth or sixteenth note while the transport moves, passes its input
through and ends its own notes when they are due. Schema field 10 is an `int32` parameter from 0 to 2 with the labels
`["1/4", "1/8", "1/16"]`. It also needs the panic handler and the `kind` and `state_size` exports, which the macros write otherwise:

```rust
#[cfg(target_family = "wasm")]
#[panic_handler]
fn panic(info: &core::panic::PanicInfo) -> ! {
    abi::panic_to_host(info)
}

#[no_mangle]
pub extern "C" fn kind() -> u32 {
    abi::DEVICE_KIND_MIDI_EFFECT
}

#[no_mangle]
pub extern "C" fn state_size(_sample_rate: f32) -> u32 {
    core::mem::size_of::<State>() as u32
}
```

The generator itself:

```rust
use abi::{int_value, BlockFlags, EventRecord, ParamValue, EVENT_NOTE_OFF, EVENT_NOTE_ON};
use math::value_mapping::LinearInteger;

const RATE_FIELD: [u16; 1] = [10];
const RATE_MAPPING: LinearInteger = LinearInteger {min: 0, max: 2};
const RATES: [f64; 3] = [960.0, 480.0, 240.0];
const OWN_IDS: u32 = 0x8000_0000; // keeps the generated ids apart from the passed ones
const LENGTH: f64 = 120.0;
const MAX_HELD: usize = 32;

#[derive(Clone, Copy)]
pub struct Held {
    id: u32,
    end: f64
}

pub struct State {
    rate: f64,
    rate_id: u32,
    transporting: bool,
    next_id: u32,
    held: [Held; MAX_HELD],
    held_count: usize
}

fn apply_parameter(state: &mut State, id: u32, value: ParamValue) {
    if id == state.rate_id {state.rate = RATES[int_value(value, &RATE_MAPPING).clamp(0, 2) as usize]}
}

#[no_mangle]
pub extern "C" fn init(state_ptr: u32, _sample_rate: f32) {
    unsafe {
        abi::with_state(state_ptr, |state: &mut State| {
            state.rate = RATES[0];
            state.transporting = false;
            state.next_id = 0;
            state.held_count = 0;
            state.rate_id = abi::bind_parameter(&RATE_FIELD);
        })
    }
}

#[no_mangle]
pub extern "C" fn parameter_changed(state_ptr: u32, id: u32, kind: u32, value: f32, modulation: f32) {
    unsafe { abi::with_state(state_ptr, |state| apply_parameter(state, id, ParamValue::from_wire(kind, value, modulation))) }
}

#[no_mangle]
pub extern "C" fn process_events(from: f64, to: f64, flags: u32, state_ptr: u32, out_ptr: u32, max: u32) -> u32 {
    let state = unsafe { &mut *(state_ptr as *mut State) };
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr as *mut EventRecord, max as usize) };
    abi::render_sub_ranges(state, from, to, flags, out, abi::first_update_position(from),
        &mut |sub_from, sub_to, flags, scratch| abi::pull_events(sub_from, sub_to, flags, scratch),
        &mut |state, boundary| {
            abi::apply_param_changes::<State>(state, boundary, apply_parameter);
            abi::next_update_position(boundary)
        },
        &mut |state, sub_from, sub_to, flags, input, output| generate(state, sub_from, sub_to, flags, input, output)) as u32
}

fn note(kind: u32, id: u32, position: f64, duration: f64) -> EventRecord {
    let velocity = if kind == EVENT_NOTE_ON {0.8} else {0.0};
    EventRecord {position, offset: 0, kind, id, pitch: 60, velocity, cent: 0.0, duration}
}

// writes the note-offs due before `until`, a note without room stays held for the next call
fn release(state: &mut State, until: f64, out: &mut [EventRecord], count: &mut usize) {
    let mut index = 0;
    while index < state.held_count {
        let held = state.held[index];
        if held.end < until && *count < out.len() {
            out[*count] = note(EVENT_NOTE_OFF, held.id, held.end, 0.0);
            *count += 1;
            state.held_count -= 1;
            state.held[index] = state.held[state.held_count];
        } else {
            index += 1;
        }
    }
}

fn generate(state: &mut State, from: f64, to: f64, flags: u32, input: &[EventRecord], out: &mut [EventRecord]) -> usize {
    let flags = BlockFlags(flags);
    let mut count = 0;
    // a jump or a stop ends every generated note at the start of the range
    if flags.discontinuous() || (state.transporting && !flags.transporting()) {
        for held in state.held[..state.held_count].iter_mut() {held.end = from}
        release(state, f64::INFINITY, out, &mut count);
    }
    state.transporting = flags.transporting();
    for event in input {
        if count == out.len() {break}
        out[count] = *event;
        count += 1;
    }
    if flags.transporting() && state.rate > 0.0 {
        let mut position = math::floor(from / state.rate) * state.rate;
        if position < from {position += state.rate}
        while position < to && count < out.len() && state.held_count < MAX_HELD {
            let id = OWN_IDS | state.next_id;
            state.next_id = (state.next_id + 1) & !OWN_IDS;
            out[count] = note(EVENT_NOTE_ON, id, position, LENGTH);
            count += 1;
            state.held[state.held_count] = Held {id, end: position + LENGTH};
            state.held_count += 1;
            position += state.rate;
        }
    }
    release(state, to, out, &mut count);
    out[..count].sort_unstable_by(|first, second| first.position.partial_cmp(&second.position).unwrap_or(core::cmp::Ordering::Equal));
    count
}

#[no_mangle]
pub extern "C" fn reset(state_ptr: u32) {
    unsafe { abi::with_state(state_ptr, |state: &mut State| state.held_count = 0) }
}

#[no_mangle]
pub extern "C" fn release_all(state_ptr: u32, position: f64, out_ptr: u32, max: u32) -> u32 {
    let state = unsafe { &mut *(state_ptr as *mut State) };
    let out = unsafe { core::slice::from_raw_parts_mut(out_ptr as *mut EventRecord, max as usize) };
    for held in state.held[..state.held_count].iter_mut() {held.end = position}
    let mut count = 0;
    release(state, f64::INFINITY, out, &mut count);
    state.held_count = 0;
    count as u32
}
```

The rules of a generator:

1. Every position lies in `[from, to)`.
2. Every generated note-on gets a unique `id`, its `duration` and later a note-off with the same `id` and `pitch`. An
   effect that also passes its input on keeps its own ids apart, as the Euclid does with the top bit.
3. Note-offs that do not fit into `out` stay held and go out with a later call.
4. On `DISCONTINUOUS` (a loop wrap, a seek) and when `TRANSPORTING` ends, end the sounding notes at `from`.
5. `release_all` ends the held notes, `reset` forgets them.
6. Sort the output by position.

[`apply_param_changes`](/rust/abi/fn.apply_param_changes.html) takes a plain `fn(&mut State, u32,
ParamValue)`, so the parameter code lives in a function both the closure and the `parameter_changed` export call.

An effect may pull a different range than it was asked for. The Zeitgeist moves notes in time through a groove: it
pulls the range the groove maps onto `[from, to)` and moves each position, see Grooves below.

## Time

The time helpers ask the engine about the project. All positions are in pulses.

| Function | Returns |
|---|---|
| [`bar_at`](/rust/abi/fn.bar_at.html)`(pulse)` | the [`Bar`](/rust/abi/struct.Bar.html) holding `pulse` on the signature track: `start`, `length` and `beat` (the length of one beat), in pulses |
| [`loop_area`](/rust/abi/fn.loop_area.html)`()` | `Some((from, to))` of the loop the transport wraps at, `None` when it does not wrap |
| [`pulse_to_offset`](/rust/abi/fn.pulse_to_offset.html)`(pulse)` | the sample offset of `pulse` in the current quantum |
| [`block_at`](/rust/abi/fn.block_at.html)`(pulse)` | `Some((block, serial))`: the block of the current quantum holding `pulse` and the quantum's serial number (never 0), to tell a repeated pull from a new quantum |

A pattern that switches on the next bar line, as the Euclid does:

```rust
let bar = abi::bar_at(from);
let next_bar = if bar.start >= from {bar.start} else {bar.start + bar.length};
if next_bar < to {
    // switch at `next_bar`
}
```

## Harmony

[`harmony_at`](/rust/abi/fn.harmony_at.html)`(pulse)` returns the project's
[`Harmony`](/rust/abi/struct.Harmony.html) at a position, from the key and chord tracks:

| Field | Meaning |
|---|---|
| `root` | the key's root as a pitch class, 0 is C, 11 is B |
| `bits` | the key's scale as a 12 bit mask: bit `i` set means the note `i` semitones above the root is in the scale |
| `chord` | `Some((root, bits))` when the chord track has a chord there: its root pitch class and its notes as a mask of semitones 0 to 31 above that root, `None` otherwise |

`math::harmony` works with these values: `has(pitch, root, bits)` tells whether a key is in the scale,
`quantise(pitch, root, bits)` gives the nearest key of the scale (ties go down), `count_notes(bits)` the size of the
scale, `math::harmony::MAJOR_BITS` the major scale.

```rust
fn transform(state: &mut State, input: &[EventRecord], output: &mut [EventRecord]) -> usize {
    let mut count = 0;
    for event in input {
        if count == output.len() {break}
        let mut result = *event;
        if event.kind == EVENT_NOTE_ON {
            let harmony = abi::harmony_at(event.position);
            result.pitch = math::harmony::quantise(event.pitch as i32, harmony.root, harmony.bits) as u32;
            // remember result.pitch per id for the note-off, as the transpose does
        }
        output[count] = result;
        count += 1;
    }
    count
}
```

## Grooves

A groove moves positions in time (a swing, a shuffle). A device follows a groove of the project through a `pointer`
field with `"pointerType": "Groove"` in schema.json. The user picks the groove in the editor.

[`GrooveFollower`](/rust/abi/struct.GrooveFollower.html) does the work. Create it in `init` with the
pointer's path and keep it in the state:

```rust
const GROOVE_POINTER: [u16; 1] = [10];

fn init(state: &mut State, _sample_rate: f32) {
    state.groove = abi::GrooveFollower::observe(&GROOVE_POINTER);
}
```

| Method | Does |
|---|---|
| `observe(path)` | follows the groove the pointer refers to. Without one every position passes through unchanged |
| `straight(from, to, discontinuous)` | the straight range whose notes the groove moves into `[from, to)`. Call it once per range, in order, with the range's `DISCONTINUOUS` flag |
| `warp(pulse)` | where a straight position sounds |

A generator asks for the straight range, generates its steps there and moves each through the groove:

```rust
let (straight_from, straight_to) = state.groove.straight(from, to, flags.discontinuous());
// for every step at a straight position `step` in [straight_from, straight_to):
let position = state.groove.warp(step);
let duration = (state.groove.warp(step + length) - position).max(1.0);
```

The Zeitgeist moves incoming notes instead: it pulls `pull_events` over the straight range and gives each note
`warp(position)`, clamped into `[from, to]`.

`GrooveFollower` keeps the range inside the loop, so a groove that moves notes past the loop end does not repeat them.
The lower level functions are [`observe_groove`](/rust/abi/fn.observe_groove.html)`(path)` (a slot
number), [`groove_warp`](/rust/abi/fn.groove_warp.html)`(slot, pulse)` and
[`groove_unwarp`](/rust/abi/fn.groove_unwarp.html)`(slot, pulse)`, the inverse.
