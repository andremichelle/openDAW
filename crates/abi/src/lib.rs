//! The host API of an openDAW plugin's DSP. A plugin module links against this crate to talk to the
//! audio engine: it binds parameters and fields, reads events, samples, soundfonts and tables, sends
//! values to its editor and submits jobs to workers. It holds the module's only `unsafe` code, so the
//! plugin's own DSP is written in safe Rust.
//!
//! Most plugins implement [`AudioEffect`], [`Instrument`] or [`MidiEffect`] and export them with
//! [`render_effect`], [`render_instrument`] or [`render_midi_effect`]. The guide at
//! <https://opendaw.community/manuals/create-a-plugin> explains every part with examples.
//!
//! A plugin that writes its own `process` export reads the descriptor the engine passes. It is a list of
//! `u32` words, every pointer a byte address in the module's memory:
//!
//! ```text
//! [0]  frames
//! [1]  in_count       [2]  in_offsets_ptr   u32[in_count], each pointing to f32[frames]
//! [3]  out_count      [4]  out_offsets_ptr  u32[out_count], each pointing to f32[frames]
//! [5]  param_count    [6]  params_ptr       f32[param_count]
//! [7]  state_ptr                            the device's state
//! [8]  in_event_cap   [9]  in_events_ptr    EventRecord[in_event_cap], filled by pull_events
//! [10] out_event_cap  [11] out_events_ptr   EventRecord[out_event_cap], MIDI effects only, else 0
//! [12] block_count    [13] blocks_ptr       Block[block_count]
//! [14] sample_rate                          f32 bits
//! ```
//!
//! An effect's audio inputs are not in the descriptor. It resolves them by port with [`resolve_input`],
//! the main signal at [`MAIN_INPUT`] and each [`bind_sidechain`] port after it. Note events are not
//! pushed either: a device pulls its input events for a pulse range into the `[8]`/`[9]` buffer and
//! splits its work over the `[12]`/`[13]` blocks.

#![cfg_attr(not(test), no_std)]

use core::ptr::NonNull;
use core::slice;

/// One note event. `kind` is one of the `EVENT_*` constants. `position` is the event's time in pulses, the
/// time MIDI effects read and write. `offset` is its sample offset in the current block, filled in before an
/// instrument's `handle_event` sees it. MIDI effects leave `offset` alone.
#[repr(C)]
#[derive(Clone, Copy)]
pub struct EventRecord {
    pub position: f64,
    pub offset: u32,
    pub kind: u32,
    pub id: u32,
    pub pitch: u32,
    pub velocity: f32,
    pub cent: f32,
    // The note's length in pulses, on a NOTE_ON only (0 otherwise). An instrument does not need it (it gets a
    // matching NOTE_OFF), but a MIDI fx exposes it to its user script as the note's `duration` — the script
    // schedules the transformed note's own note-off from it, so it must travel WITH the note-on (the matching
    // note-off can be in a later block). `f64` last so it stays 8-aligned with no padding (size 40).
    pub duration: f64
}

pub const EVENT_NOTE_ON: u32 = 0;
pub const EVENT_NOTE_OFF: u32 = 1;
/// A parameter change inside the event stream: `pitch` holds the parameter index, `velocity` the new value. At
/// an equal position it comes after note offs and before note ons, so a note starting there hears the new value.
pub const EVENT_PARAM: u32 = 2;
/// A choke: the instrument releases all of its voices fast (a 5 ms fade, no click). Sent to the other
/// instruments of a choke group when one of them starts a note.
pub const EVENT_CHOKE: u32 = 3;

/// What a device is, answered by its `kind` export. An instrument turns notes into audio, an audio effect
/// transforms audio, a MIDI effect transforms note events and has no audio.
pub const DEVICE_KIND_INSTRUMENT: u32 = 0;
pub const DEVICE_KIND_AUDIO_EFFECT: u32 = 1;
pub const DEVICE_KIND_MIDI_EFFECT: u32 = 2;

/// The transport flags of a block. `TRANSPORTING` and `PLAYING` hold for the whole block. `DISCONTINUOUS`
/// (the playhead jumped, a loop wrap or a seek), `LOOP_WRAP` (the jump was a loop wrap) and `BPM_CHANGED` are only
/// set on the first chunk of a block. A device that generates its own notes or follows time releases or restarts on
/// `DISCONTINUOUS`. An instrument never ends its voices on it: the host sends the note-offs, and a note-on on the
/// block's first sample comes before the first chunk.
#[repr(transparent)]
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub struct BlockFlags(pub u32);

impl BlockFlags {
    pub const TRANSPORTING: u32 = 1 << 0;
    pub const DISCONTINUOUS: u32 = 1 << 1;
    pub const PLAYING: u32 = 1 << 2;
    pub const BPM_CHANGED: u32 = 1 << 3;
    pub const LOOP_WRAP: u32 = 1 << 4;
    pub const EVENT_MASK: u32 = Self::DISCONTINUOUS | Self::BPM_CHANGED | Self::LOOP_WRAP;

    /// Flags from their four states.
    pub fn create(transporting: bool, discontinuous: bool, playing: bool, bpm_changed: bool) -> Self {
        let mut bits = 0;
        if transporting { bits |= Self::TRANSPORTING; }
        if discontinuous { bits |= Self::DISCONTINUOUS; }
        if playing { bits |= Self::PLAYING; }
        if bpm_changed { bits |= Self::BPM_CHANGED; }
        Self(bits)
    }

    /// True when every bit of `mask` is set.
    pub fn has(self, mask: u32) -> bool {
        self.0 & mask == mask
    }

    pub fn transporting(self) -> bool {
        self.has(Self::TRANSPORTING)
    }

    pub fn playing(self) -> bool {
        self.has(Self::PLAYING)
    }

    pub fn discontinuous(self) -> bool {
        self.has(Self::DISCONTINUOUS)
    }

    pub fn bpm_changed(self) -> bool {
        self.has(Self::BPM_CHANGED)
    }

    /// Clears the one-time flags, done after the first chunk of a block.
    pub fn clear_event_flags(&mut self) {
        self.0 &= !Self::EVENT_MASK;
    }
}

/// One block of audio to render: the pulse range `[p0, p1)` at `bpm`, played over the samples `[s0, s1)`, with
/// the transport `flags`. `anchor` is the pulse the transport counts this block's samples from and
/// `anchor_frame` the sample it starts at, so `dsp::ppqn::frame_at` places any pulse exactly.
#[repr(C)]
#[derive(Clone, Copy, Debug)]
pub struct Block {
    pub index: u32,
    pub flags: BlockFlags,
    pub p0: f64,
    pub p1: f64,
    pub anchor: f64,
    pub anchor_frame: i64,
    pub s0: u32,
    pub s1: u32,
    pub bpm: f32
}

// The host resolves this device's input note/param events for a pulse range on demand (Route A pull).
// The device imports it from `env`; the worklet loader binds it to the engine's `host_pull_events`
// export, so the call is wasm-to-wasm. It writes resolved `EventRecord`s into the device's scratch and
// returns the count written (capped at `max`).
#[cfg(target_family = "wasm")]
#[link(wasm_import_module = "env")]
extern "C" {
    fn host_pull_events(from: f64, to: f64, flags: u32, out_ptr: u32, max: u32) -> u32;
    fn host_pulse_to_offset(pulse: f64) -> u32;
    fn host_block_at(pulse: f64, out_ptr: u32) -> u32;
    fn host_bind_parameter(path_ptr: u32, path_len: u32) -> u32;
    fn host_bind_broadcast(path_ptr: u32, path_len: u32, len: u32, package_type: u32) -> u32;
    fn host_broadcast_ptr(id: u32) -> u32;
    fn host_broadcast_active(id: u32) -> u32;
    fn host_update_parameters(position: f64, out_ptr: u32, max: u32) -> u32;
    fn host_parameter_at(id: u32, position: f64, out_ptr: u32) -> u32;
    fn host_first_update_position(at: f64) -> f64;
    fn host_next_update_position(after: f64) -> f64;
    fn host_resolve_sample(handle: u32, out_ptr: u32) -> u32;
    fn host_observe_sample(path_ptr: u32, path_len: u32) -> u32;
    fn host_resolve_soundfont(handle: u32, out_ptr: u32) -> u32;
    fn host_observe_soundfont(path_ptr: u32, path_len: u32) -> u32;
    fn host_observe_field(path_ptr: u32, path_len: u32) -> u32;
    fn host_observe_target_string(path_ptr: u32, path_len: u32, field_key: u32) -> u32;
    fn host_observe_table(path_ptr: u32, path_len: u32, columns_ptr: u32, columns_len: u32) -> u32;
    fn host_bind_sidechain(path_ptr: u32, path_len: u32) -> u32;
    fn host_resolve_input(id: u32, out_ptr: u32) -> u32;
    fn host_base_frequency() -> f32;
    fn host_bar_at(pulse: f64, out_ptr: u32);
    fn host_harmony_at(pulse: f64, out_ptr: u32);
    fn host_observe_groove(path_ptr: u32, path_len: u32) -> u32;
    fn host_groove_warp(slot: u32, pulse: f64) -> f64;
    fn host_groove_unwarp(slot: u32, pulse: f64) -> f64;
    fn host_loop_area(out_ptr: u32) -> u32;
    fn host_set_latency(frames: u32);
    // WORKER JOBS: the input slices (ptr, len pairs) are joined and copied at once, the result lands in `output`
    // when a poll reports it done
    fn host_job_submit(worker: u32, method_ptr: u32, method_len: u32, parts_ptr: u32, parts_count: u32,
                       output_ptr: u32, output_capacity: u32) -> i32;
    fn host_job_poll(job: u32) -> i32;
    // NAM BRIDGE (NeuralAmp only). JS closures the loader binds into `env` (script-bridge style): the DSP is
    // the `@opendaw/nam-wasm` Emscripten module (NeuralAmpModelerCore) instantiated NEXT TO the engine in the
    // worklet; the bridge copies each chunk between the two memories. See the `nam_*` wrappers below.
    fn host_nam_create(uuid_ptr: u32) -> u32;
    fn host_nam_load(handle: u32, json_ptr: u32, json_len: u32);
    fn host_nam_set_mono(handle: u32, mono: u32);
    fn host_nam_process(handle: u32, in0_ptr: u32, in1_ptr: u32, out0_ptr: u32, out1_ptr: u32, frames: u32, channels: u32) -> u32;
    fn host_nam_reset(handle: u32);
    // Release the bridge's JS-side nam instance(s) when THIS device's instance dies (a genuine removal, never
    // a chain-edit survivor). Without this the bridge kept the instance(s) alive forever (freed only by the
    // mono/stereo toggle's own instance drop).
    fn host_nam_release(handle: u32);
    // WCLAP BRIDGE (Wclap only): a CLAP plugin instance hosted in JS next to the engine, see `wclap_*` below.
    fn host_wclap_create(uuid_ptr: u32) -> u32;
    fn host_wclap_load(handle: u32, url_ptr: u32, url_len: u32, id_ptr: u32, id_len: u32);
    fn host_wclap_process(handle: u32, in0_ptr: u32, in1_ptr: u32, out0_ptr: u32, out1_ptr: u32, frames: u32,
                          bpm: f32, position: f64, flags: u32) -> u32;
    fn host_wclap_input(handle: u32, index: u32, left_ptr: u32, right_ptr: u32, frames: u32);
    fn host_wclap_note(handle: u32, on: u32, key: u32, velocity: f32);
    fn host_wclap_process_notes(handle: u32, serial: u32, in_ptr: u32, in_count: u32, out_ptr: u32, out_max: u32,
                                frames: u32, bpm: f32, position: f64, flags: u32) -> i32;
    fn host_wclap_param(handle: u32, clap_param_id: u32, kind: u32, value: f32, modulation: f32);
    fn host_wclap_state(handle: u32, base64_ptr: u32, base64_len: u32);
    fn host_wclap_state_bytes(handle: u32, ptr: u32, len: u32);
    fn host_wclap_reset(handle: u32);
    fn host_wclap_latency(handle: u32) -> u32;
    fn host_wclap_release(handle: u32);
    fn host_wclap_sample(handle: u32, key: u32, sample_handle: u32, present: u32);
    // SCRIPT BRIDGE (Werkstatt / Apparat / Spielwerk only). `host_self_uuid` is an engine export like the rest;
    // the `host_script_*` family are JS closures the loader binds into `env` (see the `script_*` wrappers below).
    fn host_self_uuid(out16_ptr: u32);
    fn host_script_create(uuid_ptr: u32, kind: u32, state_ptr: u32) -> u32;
    fn host_script_audio(handle: u32, src_l: u32, src_r: u32, out_l: u32, out_r: u32,
                         s0: u32, s1: u32, index: u32, p0: f64, p1: f64, bpm: f32, flags: u32) -> u32;
    fn host_script_note_on(handle: u32, pitch: u32, velocity: f32, cent: f32, id: u32);
    fn host_script_note_off(handle: u32, id: u32);
    fn host_script_reset(handle: u32);
    fn host_script_param(handle: u32, index: u32, kind: u32, value: f32, modulation: f32);
    fn host_script_sample(handle: u32, index: u32, sample_handle: u32, present: u32);
    fn host_script_notes(handle: u32, in_ptr: u32, in_count: u32, out_ptr: u32, out_max: u32,
                         from: f64, to: f64, bpm: f32, flags: u32, s0: u32, s1: u32) -> u32;
    fn host_script_release_notes(handle: u32, out_ptr: u32, out_max: u32, position: f64) -> u32;
    // Release the bridge (its Processor instance + limiter + runtime) when THIS device's instance dies (a
    // genuine removal, never a chain-edit survivor). Without this every rebind orphaned a bridge (no uuid
    // dedup on create either — see the JS side).
    fn host_script_release(handle: u32);
    fn host_script_latency(handle: u32) -> u32;
    // WASM CONTRACT: one `@collection` snapshot (f32 record-major, NaN = no value box); collection u32::MAX resets all
    fn host_script_data(handle: u32, collection: u32, ptr: u32, records: u32, fields: u32);
    // PANIC deposit: copies a device panic's message into the ENGINE's readable panic buffer (the engine
    // export `host_panic`), so the worklet can name the trap after catching the RuntimeError.
    fn host_panic(msg_ptr: u32, msg_len: u32);
}

/// The body of a plugin's panic handler. It reports the panic message and location to openDAW, which
/// shows the error, then stops the module. The kit's template wires it up.
#[cfg(target_family = "wasm")]
pub fn panic_to_host(info: &core::panic::PanicInfo) -> ! {
    struct StackWriter {
        buffer: [u8; 256],
        written: usize
    }
    impl core::fmt::Write for StackWriter {
        fn write_str(&mut self, text: &str) -> core::fmt::Result {
            let bytes = text.as_bytes();
            let count = bytes.len().min(self.buffer.len() - self.written);
            self.buffer[self.written..self.written + count].copy_from_slice(&bytes[..count]);
            self.written += count;
            Ok(()) // truncate silently; a clipped message still names the panic
        }
    }
    use core::fmt::Write;
    let mut writer = StackWriter {buffer: [0; 256], written: 0};
    let _ = write!(writer, "{}", info); // Display = "panicked at <file>:<line>: <message>"
    unsafe { host_panic(writer.buffer.as_ptr() as u32, writer.written as u32); }
    core::arch::wasm32::unreachable()
}

/// Pulls this device's input events for the pulse range `[from, to)` into `out` and returns how many it
/// wrote. The `render_*` templates call it, a plugin that writes its own `process` calls it per block. Native
/// builds return 0.
#[inline]
pub fn pull_events(from: f64, to: f64, flags: u32, out: &mut [EventRecord]) -> usize {
    #[cfg(target_family = "wasm")]
    { unsafe { host_pull_events(from, to, flags, out.as_mut_ptr() as u32, out.len() as u32) as usize } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (from, to, flags, out.len()); 0 }
}

/// The block of the current render call that holds `pulse`, with a serial number of that call (never 0). A
/// MIDI effect pulled twice for the same range tells a repeat from new work by the serial. Native builds return
/// `None`.
#[inline]
pub fn block_at(pulse: f64) -> Option<(Block, u32)> {
    #[cfg(target_family = "wasm")]
    {
        let mut block = Block {index: 0, flags: BlockFlags(0), p0: 0.0, p1: 0.0, anchor: 0.0, anchor_frame: 0, s0: 0, s1: 0, bpm: 0.0};
        let serial = unsafe { host_block_at(pulse, &mut block as *mut Block as u32) };
        if serial == 0 { None } else { Some((block, serial)) }
    }
    #[cfg(not(target_family = "wasm"))]
    { let _ = pulse; None }
}

/// The sample offset of `pulse` in the current render call. A device that creates its own notes uses it to
/// place them. Native builds return 0.
#[inline]
pub fn pulse_to_offset(pulse: f64) -> u32 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_pulse_to_offset(pulse) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = pulse; 0 }
}

// The native tuning reference behind `base_frequency` (f32 bits), settable so a device test can assert
// that a changed base shifts the voice pitch; wasm builds ask the engine instead.
#[cfg(not(target_family = "wasm"))]
static NATIVE_BASE_FREQUENCY: core::sync::atomic::AtomicU32 =
    core::sync::atomic::AtomicU32::new(0x43DC_0000); // 440.0f32

/// The project's tuning reference in Hz (440 by default). Read it when a note starts, not inside a sounding
/// voice. Native builds return the value of [`set_native_base_frequency`].
#[inline]
pub fn base_frequency() -> f32 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_base_frequency() } }
    #[cfg(not(target_family = "wasm"))]
    { f32::from_bits(NATIVE_BASE_FREQUENCY.load(core::sync::atomic::Ordering::Relaxed)) }
}

/// A bar of the project's signature track: its start, length and beat length in pulses.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Bar {
    pub start: f64,
    pub length: f64,
    pub beat: f64
}

/// The bar holding `pulse` on the project's signature track. Native builds assume 4/4.
#[inline]
pub fn bar_at(pulse: f64) -> Bar {
    #[cfg(target_family = "wasm")]
    {
        let mut out = [0.0f64; 3];
        unsafe { host_bar_at(pulse, out.as_mut_ptr() as u32) };
        Bar {start: out[0], length: out[1], beat: out[2]}
    }
    #[cfg(not(target_family = "wasm"))]
    {
        Bar {start: math::floor(pulse / 3840.0) * 3840.0, length: 3840.0, beat: 960.0}
    }
}

/// The project's harmony at a pulse: the key (a root pitch class and a 12 bit scale mask) and, when the chord
/// track has a chord there, its root pitch class and voicing (a mask of semitones 0 to 31 above the root).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Harmony {
    pub root: i32,
    pub bits: i32,
    pub chord: Option<(i32, i32)>
}

// The native harmony behind `harmony_at` (root, bits, chord root or -1, chord bits); wasm builds ask the engine.
#[cfg(not(target_family = "wasm"))]
static NATIVE_HARMONY: [core::sync::atomic::AtomicI32; 4] = [
    core::sync::atomic::AtomicI32::new(0), core::sync::atomic::AtomicI32::new(math::harmony::MAJOR_BITS),
    core::sync::atomic::AtomicI32::new(-1), core::sync::atomic::AtomicI32::new(0)];

/// Native tests: sets what [`harmony_at`] returns (C major without a chord by default).
#[cfg(not(target_family = "wasm"))]
pub fn set_native_harmony(harmony: Harmony) {
    let (chord_root, chord_bits) = harmony.chord.unwrap_or((-1, 0));
    for (cell, value) in NATIVE_HARMONY.iter().zip([harmony.root, harmony.bits, chord_root, chord_bits]) {
        cell.store(value, core::sync::atomic::Ordering::Relaxed);
    }
}

/// The harmony at `pulse` from the project's key and chord tracks. Native builds return what
/// [`set_native_harmony`] set.
#[inline]
pub fn harmony_at(pulse: f64) -> Harmony {
    #[cfg(target_family = "wasm")]
    {
        let mut out = [0i32; 4];
        unsafe { host_harmony_at(pulse, out.as_mut_ptr() as u32) };
        Harmony {root: out[0], bits: out[1], chord: if out[2] < 0 {None} else {Some((out[2], out[3]))}}
    }
    #[cfg(not(target_family = "wasm"))]
    {
        let _ = pulse;
        let [root, bits, chord_root, chord_bits] = NATIVE_HARMONY.each_ref().map(|cell| cell.load(core::sync::atomic::Ordering::Relaxed));
        Harmony {root, bits, chord: if chord_root < 0 {None} else {Some((chord_root, chord_bits))}}
    }
}

/// Follows the groove that this device's pointer field at `path` targets, for example `[10]`. Returns a slot
/// for [`groove_warp`] and [`groove_unwarp`]. While the pointer has no target, positions pass through unchanged.
/// Call it from `init`. Native builds return 0. [`GrooveFollower`] wraps this for most uses.
#[inline]
pub fn observe_groove(path: &[u16]) -> u32 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_observe_groove(path.as_ptr() as u32, path.len() as u32) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = path; 0 }
}

/// Where the straight `pulse` sounds with the slot's groove. Native builds return it unchanged.
#[inline]
pub fn groove_warp(slot: u32, pulse: f64) -> f64 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_groove_warp(slot, pulse) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = slot; pulse }
}

/// The straight position that the groove moves to `pulse`. Native builds return it unchanged.
#[inline]
pub fn groove_unwarp(slot: u32, pulse: f64) -> f64 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_groove_unwarp(slot, pulse) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = slot; pulse }
}

/// The loop area `(from, to)` the transport wraps at, or `None` when playback does not loop. Native builds
/// return `None`.
#[inline]
pub fn loop_area() -> Option<(f64, f64)> {
    #[cfg(target_family = "wasm")]
    {
        let mut out = [0.0f64; 2];
        if unsafe { host_loop_area(out.as_mut_ptr() as u32) } == 0 { None } else { Some((out[0], out[1])) }
    }
    #[cfg(not(target_family = "wasm"))]
    { None }
}

// block ends drift from the loop end by accumulated float error (1e-10 after a bar)
const GROOVE_WRAP_TOLERANCE: f64 = 1e-3;

/// A device's groove pointer, followed block by block: which straight range sounds in a block, kept inside
/// the loop, and where a straight position sounds. While the pointer has no target, every position passes
/// through.
#[derive(Clone, Copy)]
pub struct GrooveFollower {
    slot: u32,
    last_to: f64,
    wrapped: bool
}

impl GrooveFollower {
    /// Starts following the groove pointer field at `path`. Call it from `init`.
    pub fn observe(path: &[u16]) -> Self {
        Self {slot: observe_groove(path), last_to: f64::NAN, wrapped: false}
    }

    /// The straight range whose positions the groove moves into `[from, to)`.
    pub fn straight(&mut self, from: f64, to: f64, discontinuous: bool) -> (f64, f64) {
        let area = loop_area();
        if discontinuous {
            self.wrapped = area.is_some_and(|(loop_from, loop_to)|
                from == loop_from && (self.last_to - loop_to).abs() < GROOVE_WRAP_TOLERANCE);
        }
        self.wrapped = groove_still_wrapped(self.wrapped, area, from);
        self.last_to = to;
        groove_clip(groove_unwarp(self.slot, from), groove_unwarp(self.slot, to), area, from, self.wrapped)
    }

    /// Where the straight `pulse` sounds.
    pub fn warp(&self, pulse: f64) -> f64 {groove_warp(self.slot, pulse)}
}

/// Used by [`GrooveFollower`]: whether a loop wrap still holds for a block starting at `from`.
pub fn groove_still_wrapped(wrapped: bool, area: Option<(f64, f64)>, from: f64) -> bool {
    wrapped && area.is_some_and(|(loop_from, loop_to)| from >= loop_from && from < loop_to)
}

/// Used by [`GrooveFollower`]: limits the straight range `[u0, u1]` to the loop `area`.
pub fn groove_clip(u0: f64, u1: f64, area: Option<(f64, f64)>, from: f64, wrapped: bool) -> (f64, f64) {
    let Some((loop_from, loop_to)) = area else {return (u0, u1)};
    let limit = |position: f64| {
        let position = if from < loop_to && position > loop_to {loop_to} else {position};
        if wrapped && position < loop_from {loop_from} else {position}
    };
    (limit(u0), limit(u1))
}

/// Reports how many samples this device delays its output by, so openDAW delays the other tracks to match.
/// Call it from `init`, `parameter_changed` or `process` whenever the delay changes.
#[inline]
pub fn set_latency(frames: u32) {
    #[cfg(target_family = "wasm")]
    unsafe { host_set_latency(frames) }
    #[cfg(not(target_family = "wasm"))]
    NATIVE_LATENCY.store(frames, core::sync::atomic::Ordering::Relaxed);
}

#[cfg(not(target_family = "wasm"))]
static NATIVE_LATENCY: core::sync::atomic::AtomicU32 = core::sync::atomic::AtomicU32::new(0);

/// A job handed to one of the plugin's workers by [`submit_job`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct Job(pub u32);

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum JobStatus {
    Pending,
    /// the result is in the output, this many bytes
    Done(u32),
    Failed
}

/// The most input slices one job takes.
pub const JOB_INPUT_PARTS: usize = 8;

/// Runs `method` of the plugin's worker number `worker` (its index in plugin.json) with the `input` slices
/// joined. The input is copied at once. The result is written into `output` when [`poll_job`] reports it done,
/// not earlier, so keep `output` reserved until then. `None` when the job could not be handed over.
pub fn submit_job(worker: u32, method: &str, input: &[&[u8]], output: &mut [u8]) -> Option<Job> {
    if input.len() > JOB_INPUT_PARTS {
        return None;
    }
    #[cfg(target_family = "wasm")]
    {
        let mut parts = [0u32; 2 * JOB_INPUT_PARTS];
        input.iter().enumerate().for_each(|(index, part)| {
            parts[2 * index] = part.as_ptr() as u32;
            parts[2 * index + 1] = part.len() as u32;
        });
        let job = unsafe {
            host_job_submit(worker, method.as_ptr() as u32, method.len() as u32, parts.as_ptr() as u32,
                input.len() as u32, output.as_mut_ptr() as u32, output.len() as u32)
        };
        if job > 0 { Some(Job(job as u32)) } else { None }
    }
    #[cfg(not(target_family = "wasm"))]
    { native_jobs::submit(worker, method, input, output) }
}

/// The state of `job`. Poll it once per block. Done and failed are reported once, the job is gone after.
pub fn poll_job(job: Job) -> JobStatus {
    #[cfg(target_family = "wasm")]
    let status = unsafe { host_job_poll(job.0) };
    #[cfg(not(target_family = "wasm"))]
    let status = native_jobs::poll(job);
    match status {
        -1 => JobStatus::Pending,
        status if status >= 0 => JobStatus::Done(status as u32),
        _ => JobStatus::Failed
    }
}

/// Native tests: a function that stands in for the plugin's workers. It gets the input slices, writes into the
/// output and returns the bytes written, reported by the next poll. -1 keeps the job pending, any other
/// negative value fails it.
#[cfg(not(target_family = "wasm"))]
pub type NativeJobRunner = fn(worker: u32, method: &str, input: &[&[u8]], output: &mut [u8]) -> i32;

#[cfg(not(target_family = "wasm"))]
pub fn set_native_job_runner(runner: NativeJobRunner) {
    native_jobs::set_runner(runner)
}

/// Jobs in flight on native builds: a ring of result slots, a finished job keeps its slot until polled.
#[cfg(not(target_family = "wasm"))]
mod native_jobs {
    use core::sync::atomic::{AtomicI32, AtomicU32, AtomicUsize, Ordering};
    use super::{Job, NativeJobRunner};

    const SLOTS: usize = 256;
    const EMPTY: i32 = i32::MIN;
    const STATUS: AtomicI32 = AtomicI32::new(EMPTY);
    static RESULTS: [AtomicI32; SLOTS] = [STATUS; SLOTS];
    static NEXT: AtomicU32 = AtomicU32::new(1);
    static RUNNER: AtomicUsize = AtomicUsize::new(0);

    pub fn set_runner(runner: NativeJobRunner) {
        RUNNER.store(runner as usize, Ordering::SeqCst);
    }

    pub fn submit(worker: u32, method: &str, input: &[&[u8]], output: &mut [u8]) -> Option<Job> {
        let runner = RUNNER.load(Ordering::SeqCst);
        if runner == 0 {
            return None;
        }
        let runner: NativeJobRunner = unsafe { core::mem::transmute(runner) };
        let job = NEXT.fetch_add(1, Ordering::SeqCst);
        let written = runner(worker, method, input, output);
        let status = if written == -1 || (written >= 0 && written as usize <= output.len()) { written } else { -2 };
        RESULTS[job as usize % SLOTS].store(status, Ordering::SeqCst);
        Some(Job(job))
    }

    pub fn poll(job: Job) -> i32 {
        let slot = &RESULTS[job.0 as usize % SLOTS];
        if slot.load(Ordering::SeqCst) == -1 {
            return -1;
        }
        let status = slot.swap(EMPTY, Ordering::SeqCst);
        if status == EMPTY { -2 } else { status }
    }
}

/// Native tests: the latency the last [`set_latency`] call reported.
#[cfg(not(target_family = "wasm"))]
pub fn native_latency() -> u32 {
    NATIVE_LATENCY.load(core::sync::atomic::Ordering::Relaxed)
}

/// Native tests: sets what [`base_frequency`] returns.
#[cfg(not(target_family = "wasm"))]
pub fn set_native_base_frequency(hz: f32) {
    NATIVE_BASE_FREQUENCY.store(hz.to_bits(), core::sync::atomic::Ordering::Relaxed);
}

/// How the value of a [`ParamChange`] is read. [`ParamValue::from_wire`] decodes it, a device never reads
/// these.
pub const PARAM_KIND_UNIT: u32 = 0;
pub const PARAM_KIND_INT: u32 = 1;
pub const PARAM_KIND_FLOAT: u32 = 2;
pub const PARAM_KIND_BOOL: u32 = 3;

/// One parameter change as openDAW hands it over: the parameter's `id`, how to read `value`, and the
/// modulation sum (NaN for none). The templates turn it into a [`ParamValue`].
#[repr(C)]
#[derive(Clone, Copy)]
pub struct ParamChange {
    pub id: u32,
    pub kind: u32,
    pub value: f32,
    pub modulation: f32
}

/// A parameter value handed to `parameter_changed`. `Unit` is a 0 to 1 automation value that the device maps
/// to the parameter's range. `Int`, `Float` and `Bool` are the field's value to use as it is. `Modulated` adds
/// modulation. Read every variant with [`float_value`], [`int_value`], [`bool_value`] or [`unit_value`].
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum ParamValue {
    Unit(f32),
    Int(i32),
    Float(f32),
    Bool(bool),
    /// A base value with a modulation sum, both in the 0 to 1 range of the parameter. Only the device knows the
    /// mapping, so read it with the resolver functions, never directly.
    Modulated {base: f32, kind: u32, sum: f32}
}

impl ParamValue {
    /// Builds a value from the wire format. Panics on an unknown kind.
    #[inline]
    pub fn from_wire(kind: u32, value: f32, modulation: f32) -> Self {
        if !modulation.is_nan() {
            return ParamValue::Modulated {base: value, kind, sum: modulation};
        }
        match kind {
            PARAM_KIND_UNIT => ParamValue::Unit(value),
            PARAM_KIND_INT => ParamValue::Int(value as i32),
            PARAM_KIND_FLOAT => ParamValue::Float(value),
            PARAM_KIND_BOOL => ParamValue::Bool(value != 0.0),
            _ => panic!("unknown parameter kind")
        }
    }
}


/// The value of a float parameter, mapped with `mapping`: automation and modulation are mapped from 0 to 1,
/// a plain value is used as it is. Panics on an int or bool value.
#[inline]
pub fn float_value<M: math::value_mapping::ValueMapping<f32>>(value: ParamValue, mapping: &M) -> f32 {
    match value {
        ParamValue::Unit(unit) => mapping.y(unit),
        ParamValue::Float(real) => real,
        ParamValue::Modulated {base, kind, sum} => {
            let unit = if kind == PARAM_KIND_UNIT { base } else { mapping.x(base) };
            mapping.y(math::clamp_unit(unit + sum))
        }
        ParamValue::Int(_) | ParamValue::Bool(_) => panic!("expected a float parameter")
    }
}

/// The value of an int parameter, mapped with `mapping` the same way as [`float_value`]. Panics on a float or
/// bool value.
#[inline]
pub fn int_value<M: math::value_mapping::ValueMapping<i32>>(value: ParamValue, mapping: &M) -> i32 {
    match value {
        ParamValue::Unit(unit) => mapping.y(unit),
        ParamValue::Int(real) => real,
        ParamValue::Modulated {base, kind, sum} => {
            let unit = if kind == PARAM_KIND_UNIT { base } else { mapping.x(base as i32) };
            mapping.y(math::clamp_unit(unit + sum))
        }
        ParamValue::Float(_) | ParamValue::Bool(_) => panic!("expected an int parameter")
    }
}

/// The value of a parameter in the 0 to 1 range, for a device that maps it later itself.
#[inline]
pub fn unit_value<M: math::value_mapping::ValueMapping<f32>>(value: ParamValue, mapping: &M) -> f32 {
    match value {
        ParamValue::Unit(unit) => unit,
        ParamValue::Float(real) => mapping.x(real),
        ParamValue::Int(real) => mapping.x(real as f32),
        ParamValue::Bool(flag) => if flag {1.0} else {0.0},
        ParamValue::Modulated {base, kind, sum} => {
            let unit = if kind == PARAM_KIND_UNIT { base } else { mapping.x(base) };
            math::clamp_unit(unit + sum)
        }
    }
}

/// The value of a bool parameter: automation and modulation are true from 0.5 up. Panics on an int or float
/// value.
#[inline]
pub fn bool_value(value: ParamValue) -> bool {
    match value {
        ParamValue::Unit(unit) => unit >= 0.5,
        ParamValue::Bool(flag) => flag,
        ParamValue::Modulated {base, kind, sum} => {
            let unit = if kind == PARAM_KIND_UNIT { base } else if base != 0.0 { 1.0 } else { 0.0 };
            math::clamp_unit(unit + sum) >= 0.5
        }
        ParamValue::Int(_) | ParamValue::Float(_) => panic!("expected a bool parameter")
    }
}

pub const FIELD_KIND_INT: u32 = 0;
pub const FIELD_KIND_FLOAT: u32 = 1;
pub const FIELD_KIND_BOOL: u32 = 2;
pub const FIELD_KIND_STRING: u32 = 3;
pub const FIELD_KIND_INT_ARRAY: u32 = 4;
pub const FIELD_KIND_BYTES: u32 = 5;

/// The new value of a plain field, handed to `field_changed`. `String`, `Ints` and `Bytes` borrow openDAW's
/// memory for the call only, copy what you keep. Match the variant the field has, the value is never converted.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum FieldValue<'a> {
    Int(i32),
    Float(f32),
    Bool(bool),
    String(&'a str),
    Ints(&'a [i32]),
    Bytes(&'a [u8])
}

impl<'a> FieldValue<'a> {
    /// Builds a value from the wire format. Panics on an unknown kind or invalid UTF-8.
    ///
    /// # Safety
    /// For a string, `bits` and `len` must point at `len` valid UTF-8 bytes that stay alive for the call. openDAW
    /// guarantees this.
    #[inline]
    pub unsafe fn from_wire(kind: u32, bits: u32, len: u32) -> Self {
        match kind {
            FIELD_KIND_INT => FieldValue::Int(bits as i32),
            FIELD_KIND_FLOAT => FieldValue::Float(f32::from_bits(bits)),
            FIELD_KIND_BOOL => FieldValue::Bool(bits != 0),
            FIELD_KIND_STRING => {
                let bytes = slice::from_raw_parts(bits as *const u8, len as usize);
                FieldValue::String(core::str::from_utf8(bytes).expect("field string is not valid UTF-8"))
            }
            FIELD_KIND_INT_ARRAY => FieldValue::Ints(slice::from_raw_parts(bits as *const i32, len as usize)),
            FIELD_KIND_BYTES => FieldValue::Bytes(slice::from_raw_parts(bits as *const u8, len as usize)),
            _ => panic!("unknown field kind")
        }
    }
}

/// A sample loaded in openDAW's memory, from [`resolve_sample`]. Read its frames with [`with_planes!`] or
/// [`SampleRef::view`].
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SampleRef {
    pub frames_ptr: u32,
    pub frame_count: u32,
    pub channel_count: u32,
    pub sample_rate: f32,
    pub format: u32
}

pub const SAMPLE_FORMAT_F32: u32 = 0;
pub const SAMPLE_FORMAT_I16: u32 = 1;

/// Runs `$body` with the sample's two planes bound as slices, once per format the sample can be stored in.
#[macro_export]
macro_rules! with_planes {
    ($sample:expr, |$left:ident, $right:ident| $body:expr) => {
        match $sample.view() {
            $crate::SampleView::F32 {left: $left, right: $right} => $body,
            $crate::SampleView::I16 {left: $left, right: $right} => $body
        }
    };
}

/// The two planes of a sample, in the format it is stored in. A mono sample gives its left plane as right too.
#[derive(Clone, Copy)]
pub enum SampleView<'a> {
    F32 {left: &'a [f32], right: &'a [f32]},
    I16 {left: &'a [i16], right: &'a [i16]}
}

impl SampleRef {
    #[inline]
    pub fn view(&self) -> SampleView<'_> {
        let other = if self.channel_count > 1 {1} else {0};
        if self.format == SAMPLE_FORMAT_I16 {
            SampleView::I16 {left: self.plane_i16(0), right: self.plane_i16(other)}
        } else {
            SampleView::F32 {left: self.plane(0), right: self.plane(other)}
        }
    }

    #[inline]
    fn plane_i16(&self, channel: u32) -> &[i16] {
        #[cfg(target_family = "wasm")]
        {
            let offset = self.frames_ptr as usize + channel as usize * self.frame_count as usize * 2;
            unsafe { slice::from_raw_parts(offset as *const i16, self.frame_count as usize) }
        }
        #[cfg(not(target_family = "wasm"))]
        { native_samples::plane_i16(self.frames_ptr, channel, self.frame_count) }
    }

    /// The frames of `channel` as a slice, valid while the sample stays loaded.
    #[inline]
    fn plane(&self, channel: u32) -> &[f32] {
        #[cfg(target_family = "wasm")]
        {
            let offset = self.frames_ptr as usize + channel as usize * self.frame_count as usize * 4;
            unsafe { slice::from_raw_parts(offset as *const f32, self.frame_count as usize) }
        }
        #[cfg(not(target_family = "wasm"))]
        { native_samples::plane(self.frames_ptr, channel, self.frame_count) }
    }
}

/// The sample behind `handle`, or `None` while it is not loaded yet. Skip the sample for this block then.
/// Native builds serve what [`set_native_sample`] registered.
#[inline]
pub fn resolve_sample(handle: u32) -> Option<SampleRef> {
    #[cfg(target_family = "wasm")]
    {
        let mut out = SampleRef {frames_ptr: 0, frame_count: 0, channel_count: 0, sample_rate: 0.0, format: SAMPLE_FORMAT_F32};
        if unsafe { host_resolve_sample(handle, &mut out as *mut SampleRef as u32) } != 0 {
            Some(out)
        } else {
            None
        }
    }
    #[cfg(not(target_family = "wasm"))]
    { native_samples::resolve(handle) }
}

/// Native tests: makes `handle` (1 to [`NATIVE_SAMPLE_SLOTS`]) resolve to `planar`, which holds
/// `channel_count` planes one after the other, at `sample_rate`. The registry is shared by all tests, so tests
/// running in parallel use different handles.
#[cfg(not(target_family = "wasm"))]
pub fn set_native_sample(handle: u32, planar: &'static [f32], channel_count: u32, sample_rate: f32) {
    native_samples::set(handle, planar, channel_count, sample_rate)
}

/// Native tests: as [`set_native_sample`], the planes stored as 16 bit integers.
#[cfg(not(target_family = "wasm"))]
pub fn set_native_sample_i16(handle: u32, planar: &'static [i16], channel_count: u32, sample_rate: f32) {
    native_samples::set_i16(handle, planar, channel_count, sample_rate)
}

/// Native tests: makes `handle` resolve to `None` again, like a sample removed while notes still play.
#[cfg(not(target_family = "wasm"))]
pub fn clear_native_sample(handle: u32) {
    native_samples::clear(handle)
}

/// How many handles the native sample registry holds.
#[cfg(not(target_family = "wasm"))]
pub const NATIVE_SAMPLE_SLOTS: u32 = native_samples::SLOTS as u32;

/// The registry behind [`resolve_sample`] on native builds.
#[cfg(not(target_family = "wasm"))]
mod native_samples {
    use core::sync::atomic::{AtomicU32, AtomicUsize, Ordering};
    use super::SampleRef;

    pub const SLOTS: usize = 32;
    const PTR: AtomicUsize = AtomicUsize::new(0);
    const ZERO: AtomicU32 = AtomicU32::new(0);
    static PTRS: [AtomicUsize; SLOTS] = [PTR; SLOTS];
    static FRAMES: [AtomicU32; SLOTS] = [ZERO; SLOTS];
    static CHANNELS: [AtomicU32; SLOTS] = [ZERO; SLOTS];
    static RATES: [AtomicU32; SLOTS] = [ZERO; SLOTS];
    static FORMATS: [AtomicU32; SLOTS] = [ZERO; SLOTS];

    fn slot(handle: u32) -> usize {
        assert!(handle >= 1 && handle as usize <= SLOTS, "native sample handle out of range: {handle}");
        handle as usize - 1
    }

    pub fn set(handle: u32, planar: &'static [f32], channel_count: u32, sample_rate: f32) {
        assert!(channel_count >= 1, "a sample needs at least one channel");
        assert_eq!(planar.len() % channel_count as usize, 0, "planar length must be a multiple of the channel count");
        let index = slot(handle);
        FRAMES[index].store((planar.len() / channel_count as usize) as u32, Ordering::SeqCst);
        CHANNELS[index].store(channel_count, Ordering::SeqCst);
        RATES[index].store(sample_rate.to_bits(), Ordering::SeqCst);
        FORMATS[index].store(super::SAMPLE_FORMAT_F32, Ordering::SeqCst);
        PTRS[index].store(planar.as_ptr() as usize, Ordering::SeqCst);
    }

    pub fn set_i16(handle: u32, planar: &'static [i16], channel_count: u32, sample_rate: f32) {
        assert!(channel_count >= 1, "a sample needs at least one channel");
        assert_eq!(planar.len() % channel_count as usize, 0, "planar length must be a multiple of the channel count");
        let index = slot(handle);
        FRAMES[index].store((planar.len() / channel_count as usize) as u32, Ordering::SeqCst);
        CHANNELS[index].store(channel_count, Ordering::SeqCst);
        RATES[index].store(sample_rate.to_bits(), Ordering::SeqCst);
        FORMATS[index].store(super::SAMPLE_FORMAT_I16, Ordering::SeqCst);
        PTRS[index].store(planar.as_ptr() as usize, Ordering::SeqCst);
    }

    pub fn clear(handle: u32) {
        PTRS[slot(handle)].store(0, Ordering::SeqCst);
    }

    pub fn resolve(handle: u32) -> Option<SampleRef> {
        if handle < 1 || handle as usize > SLOTS {
            return None;
        }
        let index = slot(handle);
        if PTRS[index].load(Ordering::SeqCst) == 0 {
            return None;
        }
        Some(SampleRef {
            frames_ptr: handle,
            frame_count: FRAMES[index].load(Ordering::SeqCst),
            channel_count: CHANNELS[index].load(Ordering::SeqCst),
            sample_rate: f32::from_bits(RATES[index].load(Ordering::SeqCst)),
            format: FORMATS[index].load(Ordering::SeqCst)
        })
    }

    pub fn plane(handle: u32, channel: u32, frame_count: u32) -> &'static [f32] {
        let index = slot(handle);
        let base = PTRS[index].load(Ordering::SeqCst);
        assert!(base != 0, "native sample {handle} is not registered");
        assert!(channel < CHANNELS[index].load(Ordering::SeqCst), "channel {channel} out of range");
        let offset = base + channel as usize * frame_count as usize * core::mem::size_of::<f32>();
        unsafe { core::slice::from_raw_parts(offset as *const f32, frame_count as usize) }
    }

    pub fn plane_i16(handle: u32, channel: u32, frame_count: u32) -> &'static [i16] {
        let index = slot(handle);
        let base = PTRS[index].load(Ordering::SeqCst);
        assert!(base != 0, "native sample {handle} is not registered");
        assert!(channel < CHANNELS[index].load(Ordering::SeqCst), "channel {channel} out of range");
        let offset = base + channel as usize * frame_count as usize * core::mem::size_of::<i16>();
        unsafe { core::slice::from_raw_parts(offset as *const i16, frame_count as usize) }
    }
}

/// A soundfont loaded in openDAW's memory, from [`resolve_soundfont`]. The device reads the soundfont blob
/// in place. The guide page Host Services in the DSP describes its layout.
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SoundfontRef {
    pub ptr: u32,
    pub len: u32
}

impl SoundfontRef {
    /// The blob as bytes, valid while the soundfont stays loaded.
    #[inline]
    pub fn bytes(&self) -> &[u8] {
        unsafe { slice::from_raw_parts(self.ptr as *const u8, self.len as usize) }
    }
}

/// The soundfont behind `handle`, or `None` while it is not loaded yet. Native builds return `None`.
#[inline]
pub fn resolve_soundfont(handle: u32) -> Option<SoundfontRef> {
    #[cfg(target_family = "wasm")]
    {
        let mut out = SoundfontRef {ptr: 0, len: 0};
        if unsafe { host_resolve_soundfont(handle, &mut out as *mut SoundfontRef as u32) } != 0 {
            Some(out)
        } else {
            None
        }
    }
    #[cfg(not(target_family = "wasm"))]
    {
        let _ = handle;
        None
    }
}

/// Follows the soundfont that this device's pointer field at `path` targets, for example `[10]`. Returns an id
/// that `soundfont_changed` gets with the soundfont's handle whenever the pointer changes. Call it from `init`.
/// Native builds return 0.
#[inline]
pub fn observe_soundfont(path: &[u16]) -> u32 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_observe_soundfont(path.as_ptr() as u32, path.len() as u32) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = path; 0 }
}

/// Follows the audio file that this device's pointer field at `path` targets, for example `[11]`. Returns an id
/// that `sample_changed` gets with the sample's handle, at the start and whenever the pointer changes. Call it
/// from `init`. Native builds return 0.
#[inline]
pub fn observe_sample(path: &[u16]) -> u32 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_observe_sample(path.as_ptr() as u32, path.len() as u32) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = path; 0 }
}

/// Follows one of this device's plain fields (no parameter) at `path`, for example `[15]`. Returns an id that
/// `field_changed` gets with the current value at the start and with every edit, never during rendering. Call
/// it from `init`. Native builds return 0.
#[inline]
pub fn observe_field(path: &[u16]) -> u32 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_observe_field(path.as_ptr() as u32, path.len() as u32) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = path; 0 }
}

/// Follows a pointer field of this device at `path` and delivers the string field `field_key` of the box it
/// targets through `field_changed`, an empty string while the pointer has no target. Returns an id like
/// [`observe_field`]. Call it from `init`. Native builds return 0.
#[inline]
pub fn observe_target_string(path: &[u16], field_key: u16) -> u32 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_observe_target_string(path.as_ptr() as u32, path.len() as u32, field_key as u32) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (path, field_key); 0 }
}

/// A column with the child's own field as one 32 bit word: an int, the bits of a float, or a bool as 0 or 1.
pub const TABLE_VALUE: u16 = 0;
/// A column with a pointer to an audio file: the sample handle for [`resolve_sample`], [`TABLE_NONE`] while it has no target.
pub const TABLE_SAMPLE: u16 = 1;
/// A column with a pointer to another box: that box's int field `target_key`, [`TABLE_NONE`] while it has no target.
pub const TABLE_TARGET: u16 = 2;
/// A column with a pointer to a field of another box: the key of that field (of the outermost one when it is nested), 0 for the box itself, [`TABLE_NONE`] while it has no target.
pub const TABLE_TARGET_KEY: u16 = 3;
/// A column with a number for a box, the same in all tables of the device: the child itself with key 0, else the box a pointer refers to.
pub const TABLE_BOX: u16 = 4;
/// The word of a pointer column with no target, and of a value column whose field does not exist.
pub const TABLE_NONE: u32 = u32::MAX;

/// One column of an observed table: the child's field key, its kind (`TABLE_*`) and, for `TABLE_TARGET`, the key of the target's field.
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct TableColumn {
    pub key: u16,
    pub kind: u16,
    pub target_key: u16
}

impl TableColumn {
    pub const fn value(key: u16) -> Self {Self {key, kind: TABLE_VALUE, target_key: 0}}
    pub const fn sample(key: u16) -> Self {Self {key, kind: TABLE_SAMPLE, target_key: 0}}
    pub const fn target(key: u16, target_key: u16) -> Self {Self {key, kind: TABLE_TARGET, target_key}}
    pub const fn target_field(key: u16) -> Self {Self {key, kind: TABLE_TARGET_KEY, target_key: 0}}
    pub const fn id() -> Self {Self {key: 0, kind: TABLE_BOX, target_key: 0}}
    pub const fn target_id(key: u16) -> Self {Self {key, kind: TABLE_BOX, target_key: 0}}
}

/// Follows the child boxes under one of this device's hub fields at `hub_path`, for example `[10]`, as a table:
/// one row per child, one 32 bit word per column. Returns an id that `table_changed` gets with a new table at
/// the start and whenever a child joins, leaves or changes, once per edit and never during rendering. Rows are
/// sorted by the children's uuid, so a device that needs an order reads it from a column, and one that has to know
/// a child again asks for its [`TableColumn::id`]. Call it from `init`.
/// Native builds return 0.
#[inline]
pub fn observe_table(hub_path: &[u16], columns: &[TableColumn]) -> u32 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_observe_table(hub_path.as_ptr() as u32, hub_path.len() as u32, columns.as_ptr() as u32, columns.len() as u32) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (hub_path, columns); 0 }
}

/// A table from `table_changed`. Its words stay valid until the next table for the same id, so keep it in the
/// state and read it while rendering. Rows can move between tables, so a sounding voice copies what it needs
/// instead of keeping a row number.
#[derive(Clone, Copy)]
pub struct Table {
    words: *const u32,
    rows: u32,
    columns: u32
}

impl Table {
    pub const fn empty() -> Self {Self {words: core::ptr::null(), rows: 0, columns: 0}}

    /// # Safety
    /// `ptr` must point at `rows * columns` words that stay alive and unchanged until the next delivery.
    #[inline]
    pub unsafe fn from_wire(ptr: u32, rows: u32, columns: u32) -> Self {
        Self {words: ptr as usize as *const u32, rows, columns}
    }

    /// A table over words the caller keeps alive, for native tests.
    pub fn from_words(words: &'static [u32], columns: u32) -> Self {
        assert!(columns > 0 && words.len() % columns as usize == 0, "words do not fill whole rows");
        Self {words: words.as_ptr(), rows: words.len() as u32 / columns, columns}
    }

    #[inline]
    pub fn rows(&self) -> usize {self.rows as usize}
    #[inline]
    pub fn columns(&self) -> usize {self.columns as usize}

    #[inline]
    pub fn word(&self, row: usize, column: usize) -> u32 {
        assert!(row < self.rows as usize && column < self.columns as usize, "table cell out of range");
        unsafe { *self.words.add(row * self.columns as usize + column) }
    }

    #[inline]
    pub fn int(&self, row: usize, column: usize) -> i32 {self.word(row, column) as i32}
    #[inline]
    pub fn float(&self, row: usize, column: usize) -> f32 {f32::from_bits(self.word(row, column))}
    #[inline]
    pub fn bool(&self, row: usize, column: usize) -> bool {self.word(row, column) != 0}

    /// A [`TABLE_SAMPLE`] or [`TABLE_TARGET`] cell, `None` while its pointer has no target.
    #[inline]
    pub fn link(&self, row: usize, column: usize) -> Option<u32> {
        let word = self.word(row, column);
        if word == TABLE_NONE {None} else {Some(word)}
    }
}

/// Binds one of this device's parameters by its field key path, for example `[10]`, or `[16, 10]` for a field
/// inside an object. Returns an id that `parameter_changed` gets with every new value, from the field, from
/// automation or from modulation. Call it from `init`, once per parameter. Native builds return
/// [`native_parameter_id`] of the path.
#[inline]
pub fn bind_parameter(path: &[u16]) -> u32 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_bind_parameter(path.as_ptr() as u32, path.len() as u32) } }
    #[cfg(not(target_family = "wasm"))]
    { native_parameter_id(path) }
}

/// Native tests: the id [`bind_parameter`] returns for `path`, so a test addresses a parameter by its field keys.
#[cfg(not(target_family = "wasm"))]
pub fn native_parameter_id(path: &[u16]) -> u32 {
    path.iter().fold(1u32, |id, key| id.wrapping_mul(0x1_0001).wrapping_add(*key as u32))
}

/// Creates a slot of `len` floats that the editor reads at the device's address plus `path` with
/// `context.project.floats`. Returns the slot's id. Call it from `init`, then write the values in every
/// `process` through [`broadcast_ptr`].
pub fn bind_broadcast(path: &[u16], len: u32) -> u32 {
    // Package type 1 = FLOAT_ARRAY (the `broadcastFloats` mirror): the UI reads it with `subscribeFloats`,
    // so even a `len` of 1 stays a one-element ARRAY (the Maximizer's reduction). A SCALAR broadcast the UI
    // reads with `subscribeFloat` uses `bind_broadcast_float` instead.
    #[cfg(target_family = "wasm")]
    { unsafe { host_bind_broadcast(path.as_ptr() as u32, path.len() as u32, len, 1) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (path, len); 0 }
}

/// Creates a slot of one float that the editor reads with `context.project.float`. Use [`bind_broadcast`] for
/// anything the editor reads as an array, even of one value.
pub fn bind_broadcast_float(path: &[u16]) -> u32 {
    // Package type 0 = FLOAT (scalar).
    #[cfg(target_family = "wasm")]
    { unsafe { host_bind_broadcast(path.as_ptr() as u32, path.len() as u32, 1, 0) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = path; 0 }
}

/// Creates a slot of `len` integers that the editor reads with `context.project.integers`, overwritten in
/// every block. Use [`bind_broadcast_ints`] for a ring of values the editor consumes.
pub fn bind_broadcast_int_array(path: &[u16], len: u32) -> u32 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_bind_broadcast(path.as_ptr() as u32, path.len() as u32, len, 3) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (path, len); 0 }
}

/// Creates a ring of integers the editor consumes. The slot holds `1 + ring_len` integers: `[0]` is the write
/// index, the ring follows. The device writes at `ring[index]` and increases `[0]`, the editor reads up to the
/// index and resets it.
pub fn bind_broadcast_ints(path: &[u16], ring_len: u32) -> u32 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_bind_broadcast(path.as_ptr() as u32, path.len() as u32, ring_len + 1, 2) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (path, ring_len); 0 }
}

/// The address of a broadcast slot's values, 0 until openDAW has created it after `init`. It does not change
/// after, keep it in the state.
pub fn broadcast_ptr(id: u32) -> u32 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_broadcast_ptr(id) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = id; 0 }
}

/// Whether the editor currently reads a broadcast slot. Skip costly work like an FFT while it does not,
/// cheap values can be written every block.
pub fn broadcast_active(id: u32) -> bool {
    #[cfg(target_family = "wasm")]
    { unsafe { host_broadcast_active(id) != 0 } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = id; false }
}

/// Declares a sidechain input of this effect by its pointer field at `path`, for example `[30]`. Returns the
/// input's port id (2, 3 and so on) for [`resolve_input`]. openDAW renders the source first. An effect can have
/// any number of sidechains, one without a source resolves to `None`. Call it from `init`. Native builds
/// return 0.
#[inline]
pub fn bind_sidechain(path: &[u16]) -> u32 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_bind_sidechain(path.as_ptr() as u32, path.len() as u32) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = path; 0 }
}

/// The audio of an input port in the current render call: [`MAIN_INPUT`] for the effect's input or a port
/// from [`bind_sidechain`]. `None` when nothing is connected. Its channels are indexed like the output, from
/// `block.s0` to `block.s1`. Safe to call while rendering. Native builds serve what [`set_native_input`] set.
#[inline]
pub fn resolve_input(id: u32) -> Option<AudioInputRef> {
    #[cfg(target_family = "wasm")]
    {
        let mut out = AudioInputRef {left: 0, right: 0, frames: 0};
        if unsafe { host_resolve_input(id, &mut out as *mut AudioInputRef as u32) } != 0 {
            Some(out)
        } else {
            None
        }
    }
    #[cfg(not(target_family = "wasm"))]
    { native_inputs::resolve(id) }
}

/// Native tests: makes [`resolve_input`]`(port)` return `left` and `right`, copied, on the calling thread. Every
/// test runs on its own thread, so tests running in parallel do not share inputs. Both channels have the same
/// length, at least the `s1` of the blocks the test renders.
#[cfg(not(target_family = "wasm"))]
pub fn set_native_input(port: u32, left: &[f32], right: &[f32]) {
    native_inputs::set(port, left, right)
}

/// Native tests: makes [`resolve_input`]`(port)` return `None` again, like a disconnected input.
#[cfg(not(target_family = "wasm"))]
pub fn clear_native_input(port: u32) {
    native_inputs::clear(port)
}

/// The inputs behind [`resolve_input`] on native builds, one list per thread.
#[cfg(not(target_family = "wasm"))]
mod native_inputs {
    extern crate std;
    use core::cell::RefCell;
    use std::vec::Vec;
    use super::AudioInputRef;

    std::thread_local! {
        static INPUTS: RefCell<Vec<(u32, Vec<f32>, Vec<f32>)>> = const {RefCell::new(Vec::new())};
    }

    pub fn set(port: u32, left: &[f32], right: &[f32]) {
        assert_eq!(left.len(), right.len(), "both channels of an input have the same length");
        clear(port);
        INPUTS.with(|inputs| inputs.borrow_mut().push((port, left.to_vec(), right.to_vec())));
    }

    pub fn clear(port: u32) {
        INPUTS.with(|inputs| inputs.borrow_mut().retain(|(entry, _, _)| *entry != port));
    }

    // the port goes into `left` and `right`, the channels resolve it again
    pub fn resolve(port: u32) -> Option<AudioInputRef> {
        INPUTS.with(|inputs| inputs.borrow().iter().find(|(entry, _, _)| *entry == port)
            .map(|(_, left, _)| AudioInputRef {left: port, right: port, frames: left.len() as u32}))
    }

    pub fn channel(port: u32, channel: usize) -> &'static [f32] {
        INPUTS.with(|inputs| {
            let inputs = inputs.borrow();
            let (_, left, right) = inputs.iter().find(|(entry, _, _)| *entry == port)
                .unwrap_or_else(|| panic!("native input {port} is not set"));
            let plane = if channel == 0 {left} else {right};
            // valid until the test sets or clears this port again
            unsafe { core::slice::from_raw_parts(plane.as_ptr(), plane.len()) }
        })
    }
}

// ---- SCRIPT BRIDGE wrappers -------------------------------------------------------------------------------
// The Werkstatt / Apparat / Spielwerk devices run user JavaScript in the host's AudioWorklet. Their Rust
// side-module is a thin BRIDGE: per block it hands the engine's audio / notes / params / samples to a host JS
// callback that runs the user `Processor` over the shared linear memory. These wrappers are the ONLY device
// surface that crosses back into JS during render (every other `host_*` is a wasm-to-wasm engine export); the
// relaxation of the zero-JS-in-render guarantee is contained to these three devices. Native stubs are no-ops so
// the crates still build + unit-test off-target.

/// The 16 byte uuid of this device's box. Native builds return zeroes.
#[inline]
pub fn self_uuid() -> [u8; 16] {
    #[cfg(target_family = "wasm")]
    {
        let mut out = [0u8; 16];
        unsafe { host_self_uuid(out.as_mut_ptr() as u32) };
        out
    }
    #[cfg(not(target_family = "wasm"))]
    { [0u8; 16] }
}

/// Used by openDAW's scriptable devices, not by plugins: creates the bridge to the user's script.
#[inline]
pub fn script_create(uuid: &[u8; 16], kind: u32, state_ptr: u32) -> u32 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_script_create(uuid.as_ptr() as u32, kind, state_ptr) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (uuid, kind, state_ptr); 0 }
}

/// Used by openDAW's scriptable devices: runs the user script's `process` for one block.
#[inline]
pub fn script_audio(handle: u32, src_l: u32, src_r: u32, out_l: u32, out_r: u32, block: &Block) -> u32 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_script_audio(handle, src_l, src_r, out_l, out_r, block.s0, block.s1, block.index, block.p0, block.p1, block.bpm, block.flags.0) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, src_l, src_r, out_l, out_r, block); 0 }
}

/// Used by openDAW's scriptable devices: sends a note on to the user script.
#[inline]
pub fn script_note_on(handle: u32, pitch: u32, velocity: f32, cent: f32, id: u32) {
    #[cfg(target_family = "wasm")]
    { unsafe { host_script_note_on(handle, pitch, velocity, cent, id) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, pitch, velocity, cent, id); }
}

/// Used by openDAW's scriptable devices: sends a note off to the user script.
#[inline]
pub fn script_note_off(handle: u32, id: u32) {
    #[cfg(target_family = "wasm")]
    { unsafe { host_script_note_off(handle, id) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, id); }
}

/// Used by openDAW's scriptable devices: the latency the user script declares.
#[inline]
pub fn script_latency(handle: u32) -> u32 {
    #[cfg(target_family = "wasm")]
    unsafe { host_script_latency(handle) }
    #[cfg(not(target_family = "wasm"))]
    { let _ = handle; 0 }
}

/// Used by openDAW's scriptable devices: resets the user script on transport stop.
#[inline]
pub fn script_reset(handle: u32) {
    #[cfg(target_family = "wasm")]
    { unsafe { host_script_reset(handle) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = handle; }
}

/// Used by openDAW's scriptable devices: releases the bridge when the device is removed.
#[inline]
pub fn script_release(handle: u32) {
    #[cfg(target_family = "wasm")]
    { unsafe { host_script_release(handle) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = handle; }
}

/// Used by openDAW's scriptable devices: sends a parameter change to the user script.
#[inline]
pub fn script_param(handle: u32, index: u32, value: ParamValue) {
    let (kind, bits, modulation) = match value {
        ParamValue::Unit(unit) => (PARAM_KIND_UNIT, unit, f32::NAN),
        ParamValue::Int(int) => (PARAM_KIND_INT, int as f32, f32::NAN),
        ParamValue::Float(float) => (PARAM_KIND_FLOAT, float, f32::NAN),
        ParamValue::Bool(flag) => (PARAM_KIND_BOOL, if flag { 1.0 } else { 0.0 }, f32::NAN),
        ParamValue::Modulated {base, kind, sum} => (kind, base, sum)
    };
    #[cfg(target_family = "wasm")]
    { unsafe { host_script_param(handle, index, kind, bits, modulation) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, index, kind, bits, modulation); }
}

/// Used by openDAW's scriptable devices: sends a sample to the user script.
#[inline]
pub fn script_sample(handle: u32, index: u32, sample_handle: u32, present: bool) {
    #[cfg(target_family = "wasm")]
    { unsafe { host_script_sample(handle, index, sample_handle, present as u32) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, index, sample_handle, present); }
}

/// Used by openDAW's scriptable devices: sends a collection to the user script.
#[inline]
pub fn script_data(handle: u32, collection: u32, ptr: u32, records: u32, fields: u32) {
    #[cfg(target_family = "wasm")]
    { unsafe { host_script_data(handle, collection, ptr, records, fields) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, collection, ptr, records, fields); }
}

/// Used by openDAW's scriptable devices: runs the user script's note transform.
#[inline]
#[allow(clippy::too_many_arguments)]
pub fn script_notes(handle: u32, input: &[EventRecord], out: &mut [EventRecord], from: f64, to: f64, bpm: f32, flags: u32, s0: u32, s1: u32) -> usize {
    #[cfg(target_family = "wasm")]
    { unsafe { host_script_notes(handle, input.as_ptr() as u32, input.len() as u32, out.as_mut_ptr() as u32, out.len() as u32, from, to, bpm, flags, s0, s1) as usize } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, input, out.len(), from, to, bpm, flags, s0, s1); 0 }
}

/// Used by openDAW's scriptable devices: ends every note the user script started.
#[inline]
pub fn script_release_notes(handle: u32, out: &mut [EventRecord], position: f64) -> usize {
    #[cfg(target_family = "wasm")]
    { unsafe { host_script_release_notes(handle, out.as_mut_ptr() as u32, out.len() as u32, position) as usize } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, out.len(), position); 0 }
}

// ---- NAM BRIDGE wrappers ----------------------------------------------------------------------------------
// The NeuralAmp device's DSP is the `@opendaw/nam-wasm` module (NeuralAmpModelerCore, the exact module the TS
// engine runs), instantiated as its OWN wasm instance in the worklet — an Emscripten build cannot join the
// engine's shared memory. These wrappers cross into JS closures the loader binds (like `host_script_*`); the
// zero-JS-in-render relaxation stays contained to the scriptable devices plus this one. Native stubs are
// no-ops / "not loaded" so the crate builds + unit-tests off-target (the device then passes through).

/// Used by openDAW's Neural Amp device, not by plugins: creates the bridge to the model player.
#[inline]
pub fn nam_create(uuid: &[u8; 16]) -> u32 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_nam_create(uuid.as_ptr() as u32) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = uuid; 0 }
}

/// Used by openDAW's Neural Amp device: loads a model, an empty string unloads.
#[inline]
pub fn nam_load(handle: u32, json: &str) {
    #[cfg(target_family = "wasm")]
    { unsafe { host_nam_load(handle, json.as_ptr() as u32, json.len() as u32) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, json); }
}

/// Used by openDAW's Neural Amp device: switches between mono and stereo.
#[inline]
pub fn nam_set_mono(handle: u32, mono: bool) {
    #[cfg(target_family = "wasm")]
    { unsafe { host_nam_set_mono(handle, mono as u32) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, mono); }
}

/// Used by openDAW's Neural Amp device: runs audio through the model, false while no model is ready.
#[inline]
pub fn nam_process(handle: u32, inputs: [&[f32]; 2], outputs: [&mut [f32]; 2], frames: usize, channels: u32) -> bool {
    #[cfg(target_family = "wasm")]
    {
        let [in0, in1] = inputs;
        let [out0, out1] = outputs;
        unsafe {
            host_nam_process(handle, in0.as_ptr() as u32, in1.as_ptr() as u32,
                             out0.as_mut_ptr() as u32, out1.as_mut_ptr() as u32, frames as u32, channels) != 0
        }
    }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, inputs, outputs, frames, channels); false }
}

/// Used by openDAW's Neural Amp device: resets the model's state on transport stop.
#[inline]
pub fn nam_reset(handle: u32) {
    #[cfg(target_family = "wasm")]
    { unsafe { host_nam_reset(handle) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = handle; }
}

/// Used by openDAW's Neural Amp device: releases the bridge when the device is removed.
#[inline]
pub fn nam_release(handle: u32) {
    #[cfg(target_family = "wasm")]
    { unsafe { host_nam_release(handle) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = handle; }
}

// ---- WCLAP BRIDGE wrappers --------------------------------------------------------------------------------
// The Wclap device hosts a CLAP plugin (wasm32, own memory) in a JS bridge next to the engine, the NAM pattern.
// Native stubs are no-ops / "not loaded" so the crate builds + unit-tests off-target (the device passes through).

/// Used by openDAW's WebCLAP host device, not by plugins: creates the bridge to the hosted plugin.
#[inline]
pub fn wclap_create(uuid: &[u8; 16]) -> u32 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_wclap_create(uuid.as_ptr() as u32) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = uuid; 0 }
}

/// Used by openDAW's WebCLAP host device: loads a bundle and plugin id, empty strings unload.
#[inline]
pub fn wclap_load(handle: u32, url: &str, clap_id: &str) {
    #[cfg(target_family = "wasm")]
    { unsafe { host_wclap_load(handle, url.as_ptr() as u32, url.len() as u32, clap_id.as_ptr() as u32, clap_id.len() as u32) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, url, clap_id); }
}

/// Used by openDAW's WebCLAP host device: feeds an extra audio input port.
#[inline]
pub fn wclap_input(handle: u32, index: u32, input: [&[f32]; 2]) {
    #[cfg(target_family = "wasm")]
    {
        let [left, right] = input;
        unsafe { host_wclap_input(handle, index, left.as_ptr() as u32, right.as_ptr() as u32, left.len().min(right.len()) as u32) }
    }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, index, input); }
}

/// Used by openDAW's WebCLAP host device: runs audio through the plugin, false while none is ready.
#[inline]
pub fn wclap_process(handle: u32, inputs: [&[f32]; 2], outputs: [&mut [f32]; 2], frames: usize, block: &Block) -> bool {
    #[cfg(target_family = "wasm")]
    {
        let [in0, in1] = inputs;
        let [out0, out1] = outputs;
        unsafe {
            host_wclap_process(handle, in0.as_ptr() as u32, in1.as_ptr() as u32,
                               out0.as_mut_ptr() as u32, out1.as_mut_ptr() as u32, frames as u32,
                               block.bpm, block.p0, block.flags.0) != 0
        }
    }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, inputs, outputs, frames, block); false }
}

/// Used by openDAW's WebCLAP host device: queues a note for the next process call.
#[inline]
pub fn wclap_note(handle: u32, on: bool, key: u32, velocity: f32) {
    #[cfg(target_family = "wasm")]
    { unsafe { host_wclap_note(handle, on as u32, key, velocity) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, on, key, velocity); }
}

/// Used by openDAW's WebCLAP host device: runs a note effect plugin.
#[inline]
pub fn wclap_process_notes(handle: u32, serial: u32, input: &[EventRecord], output: &mut [EventRecord], frames: usize,
                           bpm: f32, position: f64, flags: BlockFlags) -> Option<usize> {
    #[cfg(target_family = "wasm")]
    {
        let count = unsafe {
            host_wclap_process_notes(handle, serial, input.as_ptr() as u32, input.len() as u32, output.as_mut_ptr() as u32,
                                     output.len() as u32, frames as u32, bpm, position, flags.0)
        };
        if count < 0 { None } else { Some((count as usize).min(output.len())) }
    }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, serial, input, output, frames, bpm, position, flags); None }
}

/// Used by openDAW's WebCLAP host device: queues a parameter change.
#[inline]
pub fn wclap_param(handle: u32, clap_param_id: u32, value: ParamValue) {
    let (kind, bits, modulation) = match value {
        ParamValue::Unit(unit) => (PARAM_KIND_UNIT, unit, f32::NAN),
        ParamValue::Int(int) => (PARAM_KIND_INT, int as f32, f32::NAN),
        ParamValue::Float(float) => (PARAM_KIND_FLOAT, float, f32::NAN),
        ParamValue::Bool(flag) => (PARAM_KIND_BOOL, if flag { 1.0 } else { 0.0 }, f32::NAN),
        ParamValue::Modulated {base, kind, sum} => (kind, base, sum)
    };
    #[cfg(target_family = "wasm")]
    { unsafe { host_wclap_param(handle, clap_param_id, kind, bits, modulation) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, clap_param_id, kind, bits, modulation); }
}

/// Used by openDAW's WebCLAP host device: hands over the saved plugin state as base64.
#[inline]
pub fn wclap_state(handle: u32, base64: &str) {
    #[cfg(target_family = "wasm")]
    { unsafe { host_wclap_state(handle, base64.as_ptr() as u32, base64.len() as u32) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, base64); }
}

/// Used by openDAW's WebCLAP host device: hands over the saved plugin state as bytes.
#[inline]
pub fn wclap_state_bytes(handle: u32, bytes: &[u8]) {
    #[cfg(target_family = "wasm")]
    { unsafe { host_wclap_state_bytes(handle, bytes.as_ptr() as u32, bytes.len() as u32) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, bytes); }
}

/// Used by openDAW's WebCLAP host device: the latency the plugin reports.
#[inline]
pub fn wclap_latency(handle: u32) -> u32 {
    #[cfg(target_family = "wasm")]
    unsafe { host_wclap_latency(handle) }
    #[cfg(not(target_family = "wasm"))]
    { let _ = handle; 0 }
}

/// Used by openDAW's WebCLAP host device: hands a sample to the plugin.
#[inline]
pub fn wclap_sample(handle: u32, key: u32, sample_handle: u32, present: bool) {
    #[cfg(target_family = "wasm")]
    { unsafe { host_wclap_sample(handle, key, sample_handle, present as u32) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (handle, key, sample_handle, present); }
}

/// Used by openDAW's WebCLAP host device: resets the plugin on transport stop.
#[inline]
pub fn wclap_reset(handle: u32) {
    #[cfg(target_family = "wasm")]
    { unsafe { host_wclap_reset(handle) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = handle; }
}

/// Used by openDAW's WebCLAP host device: releases the plugin when the device is removed.
#[inline]
pub fn wclap_release(handle: u32) {
    #[cfg(target_family = "wasm")]
    { unsafe { host_wclap_release(handle) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = handle; }
}

/// Pulls the parameters of this device that changed at `position` into `out` and returns how many it wrote.
/// [`apply_param_changes`] calls it. Native builds return 0.
#[inline]
pub fn update_parameters(position: f64, out: &mut [ParamChange]) -> usize {
    #[cfg(target_family = "wasm")]
    { unsafe { host_update_parameters(position, out.as_mut_ptr() as u32, out.len() as u32) as usize } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (position, out.len()); 0 }
}

/// The automated value of parameter `id` at a `position` the templates have not reached yet, for a device
/// whose groove moves a step ahead of the grid. `None` when the value is only known when the position is
/// reached, keep the last value then. Native builds return `None`.
#[inline]
pub fn parameter_at(id: u32, position: f64) -> Option<ParamValue> {
    #[cfg(target_family = "wasm")]
    {
        let mut change = ParamChange {id: 0, kind: 0, value: 0.0, modulation: f32::NAN};
        let found = unsafe { host_parameter_at(id, position, &mut change as *mut ParamChange as u32) };
        if found == 0 {None} else {Some(ParamValue::from_wire(change.kind, change.value, change.modulation))}
    }
    #[cfg(not(target_family = "wasm"))]
    { let _ = (id, position); None }
}

/// The first parameter update position at or after `at`. A plugin that writes its own `process` splits its
/// work at these positions, continuing with [`next_update_position`]. `INFINITY` when no parameter of this
/// device is automated. Native builds return `INFINITY`.
#[inline]
pub fn first_update_position(at: f64) -> f64 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_first_update_position(at) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = at; f64::INFINITY }
}

/// The next parameter update position after `after`, `INFINITY` when no parameter of this device is
/// automated. See [`first_update_position`]. Native builds return `INFINITY`.
#[inline]
pub fn next_update_position(after: f64) -> f64 {
    #[cfg(target_family = "wasm")]
    { unsafe { host_next_update_position(after) } }
    #[cfg(not(target_family = "wasm"))]
    { let _ = after; f64::INFINITY }
}

/// The most parameter changes [`update_parameters`] returns per call.
const MAX_PARAM_CHANGES: usize = 32;

/// Pulls the parameters changed at `position` and passes each to `apply`, the device's `parameter_changed`.
/// The templates do this, a plugin that writes its own `process` calls it at every update position.
#[inline]
pub fn apply_param_changes<S>(state: &mut S, position: f64, apply: fn(&mut S, u32, ParamValue)) {
    let mut changes = [ParamChange {id: 0, kind: 0, value: 0.0, modulation: f32::NAN}; MAX_PARAM_CHANGES];
    let count = update_parameters(position, &mut changes);
    for change in &changes[..count] {
        apply(state, change.id, ParamValue::from_wire(change.kind, change.value, change.modulation));
    }
}

/// Runs `body` with the device's state behind `state_ptr`, for a plugin that writes its own exports.
///
/// # Safety
/// `state_ptr` must point at a live `S` that nothing else borrows during the call. openDAW guarantees this for
/// the `state_ptr` it passes to an export.
#[inline]
pub unsafe fn with_state<S>(state_ptr: u32, body: impl FnOnce(&mut S)) {
    body(&mut *(state_ptr as *mut S))
}

/// The input buffers of the descriptor.
#[derive(Clone, Copy)]
pub struct Inputs<'a> {
    offsets: &'a [u32],
    frames: usize,
}

impl<'a> Inputs<'a> {
    #[inline]
    pub fn len(&self) -> usize { self.offsets.len() }

    #[inline]
    pub fn is_empty(&self) -> bool { self.offsets.is_empty() }

    /// The input buffer `index`, `frames` samples.
    #[inline]
    pub fn get(&self, index: usize) -> &'a [f32] {
        let offset = self.offsets[index];
        unsafe { slice::from_raw_parts(offset as *const f32, self.frames) }
    }

    /// The two input channels `[left, right]`. Requires a stereo input.
    #[inline]
    pub fn channels(&self) -> [&'a [f32]; 2] {
        [self.get(0), self.get(1)]
    }
}

/// The port id of an effect's main input. Read it with [`resolve_input`], sidechain ports count from 2.
pub const MAIN_INPUT: u32 = 1;

/// The stereo audio of an input port for the whole render call, from [`resolve_input`]. Index it like the
/// output, from `block.s0` to `block.s1`.
#[derive(Clone, Copy)]
pub struct AudioInputRef {
    pub left: u32,
    pub right: u32,
    pub frames: u32,
}

impl AudioInputRef {
    #[inline]
    pub fn left(&self) -> &[f32] {
        #[cfg(target_family = "wasm")]
        { unsafe { slice::from_raw_parts(self.left as *const f32, self.frames as usize) } }
        #[cfg(not(target_family = "wasm"))]
        { native_inputs::channel(self.left, 0) }
    }

    #[inline]
    pub fn right(&self) -> &[f32] {
        #[cfg(target_family = "wasm")]
        { unsafe { slice::from_raw_parts(self.right as *const f32, self.frames as usize) } }
        #[cfg(not(target_family = "wasm"))]
        { native_inputs::channel(self.right, 1) }
    }

    /// Both channels `[left, right]`.
    #[inline]
    pub fn channels(&self) -> [&[f32]; 2] { [self.left(), self.right()] }
}

/// Everything a device gets for one `process` call, as safe references. The kit's template builds it with
/// [`Ports::from_descriptor`].
pub struct Ports<'a, S> {
    pub frames: usize,
    pub inputs: Inputs<'a>,
    /// The output channels, `[left, right]`. A mono device writes the same samples to both.
    pub output: [&'a mut [f32]; 2],
    pub params: &'a [f32],
    pub state: &'a mut S,
    /// The blocks of this render call.
    pub blocks: &'a [Block],
    /// A buffer the device pulls its input events into with [`pull_events`]. Its length is the capacity.
    pub event_scratch: &'a mut [EventRecord],
    /// The sample rate.
    pub sample_rate: f32,
}

impl<'a, S> Ports<'a, S> {
    /// Reads the descriptor that openDAW passes to `process`.
    ///
    /// # Safety
    /// `desc_ptr` must point at a descriptor openDAW passed to this call. Nothing else may call it.
    #[inline]
    pub unsafe fn from_descriptor(desc_ptr: u32) -> Self {
        let desc = desc_ptr as *const u32;
        let frames = *desc.add(0) as usize;
        let in_count = *desc.add(1) as usize;
        let in_offsets_ptr = *desc.add(2) as *const u32;
        let out_count = *desc.add(3) as usize;
        let out_offsets_ptr = *desc.add(4) as *const u32;
        let param_count = *desc.add(5) as usize;
        let params_ptr = *desc.add(6) as *const f32;
        let state_ptr = *desc.add(7) as *mut S;
        let in_event_cap = *desc.add(8) as usize;
        let in_events_ptr = *desc.add(9) as *mut EventRecord;
        // [10] out_event_cap / [11] out_events_ptr: event-output devices (MIDI fx, phase 4); unused here.
        let block_count = *desc.add(12) as usize;
        let blocks_ptr = *desc.add(13) as *const Block;
        let sample_rate = f32::from_bits(*desc.add(14));
        let in_offsets = if in_count == 0 {
            slice::from_raw_parts(NonNull::<u32>::dangling().as_ptr(), 0)
        } else {
            slice::from_raw_parts(in_offsets_ptr, in_count)
        };
        // The two output channels live at out_offsets[0] / [1] (distinct buffers, so the `&mut`s never alias).
        let out_offsets = if out_count == 0 {
            slice::from_raw_parts(NonNull::<u32>::dangling().as_ptr(), 0)
        } else {
            slice::from_raw_parts(out_offsets_ptr, out_count)
        };
        let output_left = if out_count >= 1 {
            slice::from_raw_parts_mut(out_offsets[0] as *mut f32, frames)
        } else {
            slice::from_raw_parts_mut(NonNull::<f32>::dangling().as_ptr(), 0)
        };
        let output_right = if out_count >= 2 {
            slice::from_raw_parts_mut(out_offsets[1] as *mut f32, frames)
        } else {
            slice::from_raw_parts_mut(NonNull::<f32>::dangling().as_ptr(), 0)
        };
        let params = if param_count == 0 {
            slice::from_raw_parts(NonNull::<f32>::dangling().as_ptr(), 0)
        } else {
            slice::from_raw_parts(params_ptr, param_count)
        };
        let event_scratch = if in_event_cap == 0 {
            slice::from_raw_parts_mut(NonNull::<EventRecord>::dangling().as_ptr(), 0)
        } else {
            slice::from_raw_parts_mut(in_events_ptr, in_event_cap)
        };
        let blocks = if block_count == 0 {
            slice::from_raw_parts(NonNull::<Block>::dangling().as_ptr(), 0)
        } else {
            slice::from_raw_parts(blocks_ptr, block_count)
        };
        Self {
            frames,
            inputs: Inputs {offsets: in_offsets, frames},
            output: [output_left, output_right],
            params,
            state: &mut *state_ptr,
            blocks,
            event_scratch,
            sample_rate,
        }
    }
}

/// An instrument. Implement it and call [`render_instrument`] from the `process` export. The template pulls
/// the note events, splits each block at them and at parameter updates, and calls `handle_event` at each event
/// and `process_audio` for the audio between. `State` is the device's state.
pub trait Instrument {
    type State;
    /// The bytes of one instance's state, `size_of::<State>()` by default. Override it for a state that ends
    /// with buffers sized by the sample rate.
    fn state_size(sample_rate: f32) -> u32 {
        let _ = sample_rate;
        core::mem::size_of::<Self::State>() as u32
    }
    /// Adds the sound of the active voices into `output`, `[left, right]`, for one part of a block. A mono
    /// instrument writes the same samples to both. `block` describes this part: `s0` and `s1` count from 0 to the
    /// part's length, `p0` and `p1` are its pulse range, `bpm` and `flags` those of the block. Never end voices
    /// on `DISCONTINUOUS` here, only a note-off, a choke or [`Instrument::reset`] ends them.
    fn process_audio(state: &mut Self::State, output: [&mut [f32]; 2], block: &Block);
    /// Applies one note event at its sample offset.
    fn handle_event(state: &mut Self::State, event: &EventRecord);
    /// Writes the device's own notes for the pulse range `[from, to)` into `out` and returns how many, for an
    /// instrument with a built in sequencer. They join the input events and reach `handle_event` the same way.
    /// Positions must lie in `[from, to)`. Set [`Instrument::GENERATES`] to true with it. By default writes nothing.
    fn generate_events(state: &mut Self::State, from: f64, to: f64, flags: BlockFlags,
                       out: &mut [EventRecord]) -> usize {
        let _ = (state, from, to, flags, out);
        0
    }
    /// True when the device writes notes in `generate_events`, so its blocks split at parameter updates.
    const GENERATES: bool = false;
    /// Stops all sound on transport stop: drops the voices and clears envelopes, read heads and filter history.
    /// Keeps the bound ids, parameter values and the sample rate. Never called while rendering. By default does
    /// nothing.
    fn reset(state: &mut Self::State) {
        let _ = state;
    }
    /// Binds the parameters with [`bind_parameter`] and everything else the device observes, keeping the ids in
    /// `state`. Called once, with the sample rate, which does not change. By default does nothing.
    fn init(state: &mut Self::State, sample_rate: f32) {
        let _ = (state, sample_rate);
    }
    /// Takes a parameter's new value. `id` is what [`bind_parameter`] returned. Read the value with
    /// [`float_value`], [`int_value`], [`bool_value`] or [`unit_value`]. Called with the first value, on edits and
    /// with automation. By default does nothing.
    fn parameter_changed(state: &mut Self::State, id: u32, value: ParamValue) {
        let _ = (state, id, value);
    }
    /// Takes a plain field's new value. `id` is what [`observe_field`] or [`observe_target_string`] returned.
    /// Called with the first value and on edits, never while rendering. By default does nothing.
    fn field_changed(state: &mut Self::State, id: u32, value: FieldValue) {
        let _ = (state, id, value);
    }
    /// Takes the sample a sample pointer now targets. `id` is what [`observe_sample`] returned, `sample` the
    /// handle for [`resolve_sample`] or `None` when the pointer has no target. Called at the start and on changes,
    /// never while rendering. By default does nothing.
    fn sample_changed(state: &mut Self::State, id: u32, sample: Option<u32>) {
        let _ = (state, id, sample);
    }
    /// Takes a new table. `id` is what [`observe_table`] returned. Called at the start and on changes, never while
    /// rendering. By default does nothing.
    fn table_changed(state: &mut Self::State, id: u32, table: Table) {
        let _ = (state, id, table);
    }
    /// Takes the soundfont a soundfont pointer now targets. `id` is what [`observe_soundfont`] returned,
    /// `soundfont` the handle for [`resolve_soundfont`] or `None`. Called at the start and on changes, never while
    /// rendering. By default does nothing.
    fn soundfont_changed(state: &mut Self::State, id: u32, soundfont: Option<u32>) {
        let _ = (state, id, soundfont);
    }
    /// Called once per render call after all blocks, with the whole `output`, for example for a delay over the
    /// mix. By default does nothing.
    fn finish(state: &mut Self::State, output: [&mut [f32]; 2]) {
        let _ = (state, output);
    }
    /// Called once when the device is removed for good, after its last render. By default does nothing.
    fn terminate(state: &mut Self::State) {
        let _ = state;
    }
}

static CHUNK_START: core::sync::atomic::AtomicU32 = core::sync::atomic::AtomicU32::new(0);

/// The sample where the current `process_audio` part starts in the render call, to read a
/// [`resolve_input`] buffer, which counts from the start of the call.
#[inline]
pub fn chunk_start() -> usize {
    CHUNK_START.load(core::sync::atomic::Ordering::Relaxed) as usize
}

/// Dispatches the `events` of one block over `output`: `process_audio` between events, `handle_event` at
/// each. Works without openDAW, so a test renders an instrument with it. It neither clears `output` nor calls
/// `finish`.
#[inline]
pub fn dispatch_range<I: Instrument>(state: &mut I::State, output: [&mut [f32]; 2], events: &[EventRecord], block: &Block) {
    let [out_left, out_right] = output;
    let frames = out_left.len();
    let s0 = (block.s0 as usize).min(frames);
    let s1 = (block.s1 as usize).min(frames);
    let mut cursor = s0;
    let mut chunk_p0 = block.p0; // the pulse position at `cursor`
    let mut flags = block.flags; // one-shot flags belong to the first chunk only
    for event in events {
        let offset = (event.offset as usize).clamp(s0, s1);
        if offset > cursor {
            let sub = Block {index: block.index, flags, p0: chunk_p0, p1: event.position, anchor: block.anchor,
                anchor_frame: block.anchor_frame - cursor as i64, s0: 0, s1: (offset - cursor) as u32, bpm: block.bpm};
            CHUNK_START.store(cursor as u32, core::sync::atomic::Ordering::Relaxed);
            I::process_audio(state, [&mut out_left[cursor..offset], &mut out_right[cursor..offset]], &sub);
            cursor = offset;
            chunk_p0 = event.position;
            flags.clear_event_flags();
        }
        // A clock event (Route D) pulls the parameters changed at this position; a note event voices.
        if event.kind == EVENT_PARAM {
            apply_param_changes::<I::State>(state, event.position, I::parameter_changed);
        } else {
            I::handle_event(state, event);
        }
    }
    if cursor < s1 {
        let sub = Block {index: block.index, flags, p0: chunk_p0, p1: block.p1, anchor: block.anchor,
            anchor_frame: block.anchor_frame - cursor as i64, s0: 0, s1: (s1 - cursor) as u32, bpm: block.bpm};
        CHUNK_START.store(cursor as u32, core::sync::atomic::Ordering::Relaxed);
        I::process_audio(state, [&mut out_left[cursor..s1], &mut out_right[cursor..s1]], &sub);
    }
}

/// Sorts events for `dispatch_range`: by sample offset, then by `record_rank`.
fn resolve_and_sort(records: &mut [EventRecord]) {
    for record in records.iter_mut() {
        record.offset = pulse_to_offset(record.position);
    }
    records.sort_unstable_by(|first, second| first.offset.cmp(&second.offset).then(record_rank(first.kind).cmp(&record_rank(second.kind))));
}

/// At an equal offset: note offs, then parameter changes, then note ons.
fn record_rank(kind: u32) -> u8 {
    match kind {
        EVENT_NOTE_OFF | EVENT_CHOKE => 0, // releases first, so a choke at a position precedes any note-on there
        EVENT_PARAM => 1,
        _ => 2 // EVENT_NOTE_ON
    }
}

/// Renders an [`Instrument`] for one `process` call.
pub fn render_instrument<I: Instrument>(ports: Ports<I::State>) {
    let Ports {output, state, blocks, event_scratch, ..} = ports;
    let [out_left, out_right] = output;
    for sample in out_left.iter_mut() {
        *sample = 0.0;
    }
    for sample in out_right.iter_mut() {
        *sample = 0.0;
    }
    for block in blocks {
        if I::GENERATES {
            render_generating::<I>(state, [&mut *out_left, &mut *out_right], block, event_scratch);
            continue;
        }
        let mut count = pull_events(block.p0, block.p1, block.flags.0, event_scratch);
        count += I::generate_events(state, block.p0, block.p1, block.flags, &mut event_scratch[count..]);
        let mut position = first_update_position(block.p0);
        while position < block.p1 && count < event_scratch.len() {
            event_scratch[count] = EventRecord {position, offset: 0, kind: EVENT_PARAM, id: 0, pitch: 0, velocity: 0.0, cent: 0.0, duration: 0.0};
            count += 1;
            position = next_update_position(position);
        }
        resolve_and_sort(&mut event_scratch[..count]);
        dispatch_range::<I>(state, [&mut *out_left, &mut *out_right], &event_scratch[..count], block);
    }
    I::finish(state, [out_left, out_right]);
}

// Splits the block at its update positions: the releases on a split, then its parameters, then the next part generates.
fn render_generating<I: Instrument>(state: &mut I::State, output: [&mut [f32]; 2], block: &Block, event_scratch: &mut [EventRecord]) {
    let [out_left, out_right] = output;
    let mut sub_p0 = block.p0;
    let mut sub_s0 = block.s0;
    let mut flags = block.flags;
    let mut audio_flags = block.flags;
    let mut split: Option<f64> = None;
    let mut boundary = first_update_position(block.p0);
    loop {
        let last = boundary >= block.p1;
        let sub_p1 = if last {block.p1} else {boundary};
        if last || sub_p1 > sub_p0 {
            let sub_s1 = if last {block.s1} else {pulse_to_offset(sub_p1).clamp(sub_s0, block.s1)};
            let mut count = pull_events(sub_p0, sub_p1, flags.0, event_scratch);
            if let Some(at) = split.take() {
                let mut kept = 0;
                for index in 0..count {
                    let event = event_scratch[index];
                    if event.position == at && matches!(event.kind, EVENT_NOTE_OFF | EVENT_CHOKE) {
                        I::handle_event(state, &event);
                    } else {
                        event_scratch[kept] = event;
                        kept += 1;
                    }
                }
                count = kept;
                apply_param_changes::<I::State>(state, at, I::parameter_changed);
            }
            count += I::generate_events(state, sub_p0, sub_p1, flags, &mut event_scratch[count..]);
            resolve_and_sort(&mut event_scratch[..count]);
            let sub = Block {index: block.index, flags: audio_flags, p0: sub_p0, p1: sub_p1, anchor: block.anchor,
                anchor_frame: block.anchor_frame, s0: sub_s0, s1: sub_s1, bpm: block.bpm};
            dispatch_range::<I>(state, [&mut *out_left, &mut *out_right], &event_scratch[..count], &sub);
            flags.clear_event_flags();
            if sub_s1 > sub_s0 {
                audio_flags.clear_event_flags();
            }
            sub_p0 = sub_p1;
            sub_s0 = sub_s1;
        }
        if last {
            break;
        }
        split = Some(boundary);
        boundary = next_update_position(boundary);
    }
}

/// An audio effect. Implement it and call [`render_effect`] from the `process` export. The template splits
/// each block at parameter updates and calls `process_audio` for the parts between. `State` is the device's
/// state.
pub trait AudioEffect {
    type State;
    /// The bytes of one instance's state, `size_of::<State>()` by default. Override it for a state that ends
    /// with buffers sized by the sample rate.
    fn state_size(sample_rate: f32) -> u32 {
        let _ = sample_rate;
        core::mem::size_of::<Self::State>() as u32
    }
    /// Writes this part of the block into `output`, `[left, right]`. Read the input with [`resolve_input`]:
    /// [`MAIN_INPUT`] for the effect's input, a [`bind_sidechain`] port for a sidechain. Input and output are
    /// indexed from `block.s0` to `block.s1`. `p0` and `p1` are the part's pulse range, `bpm` and `flags` those of
    /// the block.
    fn process_audio(state: &mut Self::State, output: [&mut [f32]; 2], block: &Block);
    /// Binds the parameters with [`bind_parameter`], the sidechains with [`bind_sidechain`] and everything else
    /// the device observes, keeping the ids in `state`. Called once, with the sample rate, which does not change.
    /// By default does nothing.
    fn init(state: &mut Self::State, sample_rate: f32) {
        let _ = (state, sample_rate);
    }
    /// Takes a parameter's new value. `id` is what [`bind_parameter`] returned. Read the value with
    /// [`float_value`], [`int_value`], [`bool_value`] or [`unit_value`]. Called with the first value, on edits and
    /// with automation. By default does nothing.
    fn parameter_changed(state: &mut Self::State, id: u32, value: ParamValue) {
        let _ = (state, id, value);
    }
    /// Stops all sound on transport stop: clears delay lines, reverb tails, filter history and envelopes. Keeps
    /// the bound ids, parameter values and the sample rate. Never called while rendering. By default does nothing.
    fn reset(state: &mut Self::State) {
        let _ = state;
    }
    /// Takes a plain field's new value, see [`Instrument::field_changed`]. By default does nothing.
    fn field_changed(state: &mut Self::State, id: u32, value: FieldValue) {
        let _ = (state, id, value);
    }
    /// Takes the sample a sample pointer now targets, see [`Instrument::sample_changed`]. By default does nothing.
    fn sample_changed(state: &mut Self::State, id: u32, sample: Option<u32>) {
        let _ = (state, id, sample);
    }
    /// Takes a new table, see [`Instrument::table_changed`]. By default does nothing.
    fn table_changed(state: &mut Self::State, id: u32, table: Table) {
        let _ = (state, id, table);
    }
    /// Takes the soundfont a soundfont pointer now targets, see [`Instrument::soundfont_changed`]. By default does
    /// nothing.
    fn soundfont_changed(state: &mut Self::State, id: u32, soundfont: Option<u32>) {
        let _ = (state, id, soundfont);
    }
    /// Called once when the device is removed for good, after its last render. By default does nothing.
    fn terminate(state: &mut Self::State) {
        let _ = state;
    }
}

/// Renders an [`AudioEffect`] for one `process` call. While nothing is connected to the input it writes
/// silence. While the transport is stopped openDAW still sends one block without `PLAYING`, so tails ring out.
pub fn render_effect<E: AudioEffect>(ports: Ports<E::State>) {
    let Ports {output, state, blocks, ..} = ports;
    let [out_left, out_right] = output;
    let frames = out_left.len();
    let Some(input) = resolve_input(MAIN_INPUT) else {
        out_left.fill(0.0);
        out_right.fill(0.0);
        return;
    };
    if blocks.is_empty() {
        out_left.copy_from_slice(&input.left()[..frames]);
        out_right.copy_from_slice(&input.right()[..frames]);
        return;
    }
    for block in blocks {
        let s0 = (block.s0 as usize).min(frames);
        let s1 = (block.s1 as usize).min(frames);
        if s1 <= s0 {
            continue;
        }
        let mut cursor = s0;
        let mut chunk_p0 = block.p0; // the pulse position at `cursor`
        let mut flags = block.flags; // one-shot flags belong to the first chunk only
        let mut position = first_update_position(block.p0);
        while position < block.p1 {
            let offset = (pulse_to_offset(position) as usize).clamp(s0, s1);
            if offset > cursor {
                let sub = Block {p0: chunk_p0, p1: position, s0: cursor as u32, s1: offset as u32, flags, ..*block};
                E::process_audio(state, [&mut *out_left, &mut *out_right], &sub);
                cursor = offset;
                chunk_p0 = position;
                flags.clear_event_flags();
            }
            apply_param_changes::<E::State>(state, position, E::parameter_changed);
            position = next_update_position(position);
        }
        if cursor < s1 {
            let sub = Block {p0: chunk_p0, s0: cursor as u32, s1: s1 as u32, flags, ..*block};
            E::process_audio(state, [&mut *out_left, &mut *out_right], &sub);
        }
    }
}

/// A MIDI effect. Implement it and call [`render_midi_effect`] from the `process_events` export. openDAW
/// asks it for the events of a pulse range when a device after it needs them. The template pulls the events
/// before it for that range and hands them to `transform`.
pub trait MidiEffect {
    /// The device's state, zeroed at the start, for example the notes an arpeggiator holds. `()` for none.
    type State;
    /// The bytes of one instance's state, `size_of::<State>()` by default. Override it for a state that ends
    /// with buffers sized by the sample rate.
    fn state_size(sample_rate: f32) -> u32 {
        let _ = sample_rate;
        core::mem::size_of::<Self::State>() as u32
    }
    /// Transforms the `input` events into `output` and returns how many it wrote, at most `output.len()`. It can
    /// drop events or write more than it got. Keep the positions unless the effect moves notes in time.
    fn transform(state: &mut Self::State, input: &[EventRecord], output: &mut [EventRecord]) -> usize;
    /// Binds the parameters with [`bind_parameter`] and everything else the device observes, keeping the ids in
    /// `state`. Called once, with the sample rate, which does not change. By default does nothing.
    fn init(state: &mut Self::State, sample_rate: f32) {
        let _ = (state, sample_rate);
    }
    /// Takes a parameter's new value, see [`Instrument::parameter_changed`]. With automation it is called between
    /// the parts of a range. By default does nothing.
    fn parameter_changed(state: &mut Self::State, id: u32, value: ParamValue) {
        let _ = (state, id, value);
    }
    /// Takes a plain field's new value, see [`Instrument::field_changed`]. By default does nothing.
    fn field_changed(state: &mut Self::State, id: u32, value: FieldValue) {
        let _ = (state, id, value);
    }
    /// Takes the sample a sample pointer now targets, see [`Instrument::sample_changed`]. By default does nothing.
    fn sample_changed(state: &mut Self::State, id: u32, sample: Option<u32>) {
        let _ = (state, id, sample);
    }
    /// Takes a new table, see [`Instrument::table_changed`]. By default does nothing.
    fn table_changed(state: &mut Self::State, id: u32, table: Table) {
        let _ = (state, id, table);
    }
    /// Takes the soundfont a soundfont pointer now targets, see [`Instrument::soundfont_changed`]. By default does
    /// nothing.
    fn soundfont_changed(state: &mut Self::State, id: u32, soundfont: Option<u32>) {
        let _ = (state, id, soundfont);
    }
    /// Forgets held notes on transport stop. Never called while rendering. By default does nothing.
    fn reset(state: &mut Self::State) {
        let _ = state;
    }
    /// Ends every note the effect started, at `position`, writing the note offs into `output` and returning how
    /// many. Called when the effect is bypassed or removed while notes sound. By default writes nothing.
    fn release_all(state: &mut Self::State, position: f64, output: &mut [EventRecord]) -> usize {
        let _ = (state, position, output);
        0
    }
    /// Called once when the device is removed for good, after its last render. By default does nothing.
    fn terminate(state: &mut Self::State) {
        let _ = state;
    }
}

// The on-stack scratch a MIDI fx pulls its upstream into before transforming. Stack-resident (the device
// gets a 256 KiB stack), so no device-global buffer; sized for a generous per-range event count.
const MIDI_PULL_SCRATCH: usize = 256;

/// Answers one `process_events` call for an [`MidiEffect`]: splits `[from, to)` at parameter updates, pulls
/// the events before the device for each part and transforms them into the output.
pub fn render_midi_effect<M: MidiEffect>(from: f64, to: f64, flags: u32, state_ptr: u32, out_ptr: u32, max: u32) -> u32 {
    let state = unsafe { &mut *(state_ptr as *mut M::State) };
    let out = unsafe { slice::from_raw_parts_mut(out_ptr as *mut EventRecord, max as usize) };
    render_sub_ranges(state, from, to, flags, out, first_update_position(from),
        &mut |sub_from, sub_to, flags, scratch| pull_events(sub_from, sub_to, flags, scratch),
        &mut |state, boundary| {
            apply_param_changes::<M::State>(state, boundary, M::parameter_changed);
            next_update_position(boundary)
        },
        &mut |state, _sub_from, _sub_to, _flags, input, output| M::transform(state, input, output)) as u32
}

/// Splits `[from, to)` at parameter updates, pulls each part and transforms it, for a MIDI effect that
/// generates notes. `advance` applies the parameter changes at a position and returns the next one. The
/// one-time flags reach only the first part.
pub fn render_sub_ranges<S>(state: &mut S, from: f64, to: f64, flags: u32, out: &mut [EventRecord], first_boundary: f64,
                            pull: &mut dyn FnMut(f64, f64, u32, &mut [EventRecord]) -> usize,
                            advance: &mut dyn FnMut(&mut S, f64) -> f64,
                            transform: &mut dyn FnMut(&mut S, f64, f64, u32, &[EventRecord], &mut [EventRecord]) -> usize) -> usize {
    let blank = EventRecord {position: 0.0, offset: 0, kind: 0, id: 0, pitch: 0, velocity: 0.0, cent: 0.0, duration: 0.0};
    let mut count = 0;
    let mut sub_from = from;
    let mut flags = BlockFlags(flags);
    let mut boundary = first_boundary;
    loop {
        let sub_to = if boundary < to {boundary} else {to};
        let mut scratch = [blank; MIDI_PULL_SCRATCH];
        let pulled = pull(sub_from, sub_to, flags.0, &mut scratch);
        count += transform(state, sub_from, sub_to, flags.0, &scratch[..pulled], &mut out[count..]);
        flags.clear_event_flags();
        if sub_to >= to {
            break;
        }
        boundary = advance(state, boundary);
        sub_from = sub_to;
    }
    count
}

/// Exports an [`AudioEffect`] as the plugin's DSP module: the panic handler and every export the engine reads.
/// One line registers the effect, like a factory entry of other plugin formats: `abi::export_audio_effect!(Gain);`
#[macro_export]
macro_rules! export_audio_effect {
    ($effect:ty) => {
        $crate::__export_common!($effect, AudioEffect, $crate::DEVICE_KIND_AUDIO_EFFECT);
        #[no_mangle]
        pub extern "C" fn process(desc_ptr: u32) {
            let ports = unsafe { $crate::Ports::<<$effect as $crate::AudioEffect>::State>::from_descriptor(desc_ptr) };
            $crate::render_effect::<$effect>(ports);
        }
    };
}

/// Exports an [`Instrument`] as the plugin's DSP module: the panic handler and every export the engine reads.
/// One line registers the instrument: `abi::export_instrument!(Synth);`
#[macro_export]
macro_rules! export_instrument {
    ($instrument:ty) => {
        $crate::__export_common!($instrument, Instrument, $crate::DEVICE_KIND_INSTRUMENT);
        #[no_mangle]
        pub extern "C" fn process(desc_ptr: u32) {
            let ports = unsafe { $crate::Ports::<<$instrument as $crate::Instrument>::State>::from_descriptor(desc_ptr) };
            $crate::render_instrument::<$instrument>(ports);
        }
    };
}

/// Exports a [`MidiEffect`] as the plugin's DSP module: the panic handler and every export the engine reads.
/// One line registers the effect: `abi::export_midi_effect!(Transpose);`
#[macro_export]
macro_rules! export_midi_effect {
    ($effect:ty) => {
        $crate::__export_common!($effect, MidiEffect, $crate::DEVICE_KIND_MIDI_EFFECT);
        #[no_mangle]
        pub extern "C" fn process_events(from: f64, to: f64, flags: u32, state_ptr: u32, out_ptr: u32, max: u32) -> u32 {
            $crate::render_midi_effect::<$effect>(from, to, flags, state_ptr, out_ptr, max)
        }
        #[no_mangle]
        pub extern "C" fn release_all(state_ptr: u32, position: f64, out_ptr: u32, max: u32) -> u32 {
            let output = unsafe { core::slice::from_raw_parts_mut(out_ptr as *mut $crate::EventRecord, max as usize) };
            let mut count = 0;
            unsafe { $crate::with_state(state_ptr, |state| count = <$effect as $crate::MidiEffect>::release_all(state, position, output)) }
            count as u32
        }
    };
}

/// The exports every kind shares, used by the `export_*` macros.
#[doc(hidden)]
#[macro_export]
macro_rules! __export_common {
    ($device:ty, $kind:ident, $code:expr) => {
        #[cfg(target_family = "wasm")]
        #[panic_handler]
        fn panic(info: &core::panic::PanicInfo) -> ! {
            $crate::panic_to_host(info)
        }
        #[no_mangle]
        pub extern "C" fn kind() -> u32 {
            $code
        }
        #[no_mangle]
        pub extern "C" fn state_size(sample_rate: f32) -> u32 {
            <$device as $crate::$kind>::state_size(sample_rate)
        }
        #[no_mangle]
        pub extern "C" fn init(state_ptr: u32, sample_rate: f32) {
            unsafe { $crate::with_state(state_ptr, |state| <$device as $crate::$kind>::init(state, sample_rate)) }
        }
        #[no_mangle]
        pub extern "C" fn parameter_changed(state_ptr: u32, id: u32, kind: u32, value: f32, modulation: f32) {
            let value = $crate::ParamValue::from_wire(kind, value, modulation);
            unsafe { $crate::with_state(state_ptr, |state| <$device as $crate::$kind>::parameter_changed(state, id, value)) }
        }
        #[no_mangle]
        pub extern "C" fn field_changed(state_ptr: u32, id: u32, kind: u32, bits: u32, len: u32) {
            let value = unsafe { $crate::FieldValue::from_wire(kind, bits, len) };
            unsafe { $crate::with_state(state_ptr, |state| <$device as $crate::$kind>::field_changed(state, id, value)) }
        }
        #[no_mangle]
        pub extern "C" fn sample_changed(state_ptr: u32, id: u32, handle: u32, present: u32) {
            let sample = if present != 0 {Some(handle)} else {None};
            unsafe { $crate::with_state(state_ptr, |state| <$device as $crate::$kind>::sample_changed(state, id, sample)) }
        }
        #[no_mangle]
        pub extern "C" fn soundfont_changed(state_ptr: u32, id: u32, handle: u32, present: u32) {
            let soundfont = if present != 0 {Some(handle)} else {None};
            unsafe { $crate::with_state(state_ptr, |state| <$device as $crate::$kind>::soundfont_changed(state, id, soundfont)) }
        }
        #[no_mangle]
        pub extern "C" fn table_changed(state_ptr: u32, id: u32, ptr: u32, rows: u32, columns: u32) {
            let table = unsafe { $crate::Table::from_wire(ptr, rows, columns) };
            unsafe { $crate::with_state(state_ptr, |state| <$device as $crate::$kind>::table_changed(state, id, table)) }
        }
        #[no_mangle]
        pub extern "C" fn reset(state_ptr: u32) {
            unsafe { $crate::with_state(state_ptr, <$device as $crate::$kind>::reset) }
        }
        #[no_mangle]
        pub extern "C" fn terminate(state_ptr: u32) {
            unsafe { $crate::with_state(state_ptr, <$device as $crate::$kind>::terminate) }
        }
    };
}

#[cfg(test)]
mod tests {
    //! The instrument dispatch (`dispatch_range`): each inter-event chunk gets its OWN cloned block, with
    //! `s0`/`s1` rebased to the slice, `p0`/`p1` the chunk's pulse range, `bpm` carried, and the one-shot
    //! flags cleared after the first chunk. A recording mock instrument captures what each chunk received.
    use super::{dispatch_range, Block, BlockFlags, EventRecord, Instrument, EVENT_NOTE_ON};

    struct Chunk {
        len: usize,
        p0: f64,
        p1: f64,
        bpm: f32,
        s0: u32,
        s1: u32,
        flags: u32
    }

    #[derive(Default)]
    struct Recorder {
        chunks: Vec<Chunk>,
        pitches: Vec<u32>
    }

    impl Instrument for Recorder {
        type State = Recorder;

        fn process_audio(state: &mut Recorder, output: [&mut [f32]; 2], block: &Block) {
            let [left, _right] = output;
            state.chunks.push(Chunk {
                len: left.len(), p0: block.p0, p1: block.p1, bpm: block.bpm,
                s0: block.s0, s1: block.s1, flags: block.flags.0
            });
        }

        fn handle_event(state: &mut Recorder, event: &EventRecord) {
            state.pitches.push(event.pitch);
        }
    }

    fn note_on(offset: u32, position: f64, pitch: u32) -> EventRecord {
        EventRecord {position, offset, kind: EVENT_NOTE_ON, id: 1, pitch, velocity: 1.0, cent: 0.0, duration: 0.0}
    }

    fn block(s0: u32, s1: u32, p0: f64, p1: f64, bpm: f32) -> Block {
        Block {index: 0, flags: BlockFlags(0), p0, p1, anchor: p0, anchor_frame: s0 as i64, s0, s1, bpm}
    }

    #[test]
    fn a_note_splits_the_block_into_two_rebased_chunks() {
        let mut state = Recorder::default();
        let (mut left, mut right) = ([0.0f32; 128], [0.0f32; 128]);
        // a 128-sample block at pulses [100, 228), 140 bpm; a note-on at sample 64 / pulse 164.
        let event = note_on(64, 164.0, 60);
        dispatch_range::<Recorder>(&mut state, [&mut left[..], &mut right[..]], &[event], &block(0, 128, 100.0, 228.0, 140.0));
        assert_eq!(state.chunks.len(), 2, "the note splits the block at its offset");
        let first = &state.chunks[0];
        assert_eq!(first.len, 64);
        assert_eq!((first.s0, first.s1), (0, 64), "rebased to the slice");
        assert_eq!(first.bpm, 140.0, "bpm carried");
        assert_eq!((first.p0, first.p1), (100.0, 164.0), "first chunk spans block start -> note");
        let second = &state.chunks[1];
        assert_eq!(second.len, 64);
        assert_eq!((second.p0, second.p1), (164.0, 228.0), "second chunk spans note -> block end");
        assert_eq!(state.pitches, vec![60], "the note is handled once, between the chunks");
    }

    #[test]
    fn no_events_is_one_full_chunk() {
        let mut state = Recorder::default();
        let (mut left, mut right) = ([0.0f32; 128], [0.0f32; 128]);
        dispatch_range::<Recorder>(&mut state, [&mut left[..], &mut right[..]], &[], &block(0, 128, 10.0, 138.0, 120.0));
        assert_eq!(state.chunks.len(), 1);
        assert_eq!(state.chunks[0].len, 128);
        assert_eq!((state.chunks[0].p0, state.chunks[0].p1), (10.0, 138.0));
    }

    #[test]
    fn the_block_sample_range_is_respected() {
        // a block covering only samples [32, 96): one chunk, 64 long, rebased to 0..64.
        let mut state = Recorder::default();
        let (mut left, mut right) = ([0.0f32; 128], [0.0f32; 128]);
        dispatch_range::<Recorder>(&mut state, [&mut left[..], &mut right[..]], &[], &block(32, 96, 0.0, 64.0, 120.0));
        assert_eq!(state.chunks.len(), 1);
        assert_eq!(state.chunks[0].len, 64);
        assert_eq!((state.chunks[0].s0, state.chunks[0].s1), (0, 64));
    }

    #[test]
    fn one_shot_flags_belong_to_the_first_chunk_only() {
        let mut state = Recorder::default();
        let (mut left, mut right) = ([0.0f32; 128], [0.0f32; 128]);
        let flags = BlockFlags(BlockFlags::TRANSPORTING | BlockFlags::DISCONTINUOUS);
        let block = Block {index: 0, flags, p0: 0.0, p1: 128.0, anchor: 0.0, anchor_frame: 0, s0: 0, s1: 128, bpm: 120.0};
        dispatch_range::<Recorder>(&mut state, [&mut left[..], &mut right[..]], &[note_on(64, 64.0, 60)], &block);
        assert_eq!(state.chunks.len(), 2);
        assert!(state.chunks[0].flags & BlockFlags::DISCONTINUOUS != 0, "the first chunk keeps the one-shot flag");
        assert!(state.chunks[1].flags & BlockFlags::DISCONTINUOUS == 0, "later chunks have it cleared");
        assert!(state.chunks[1].flags & BlockFlags::TRANSPORTING != 0, "state flags persist");
    }
}

#[cfg(test)]
mod modulation_tests {
    //! The `Modulated` arms of the typed resolvers: the base is normalized through the call site's OWN mapping,
    //! the sum is added in that space, the result is clamped and mapped back. A zero sum must reproduce the
    //! un-modulated value exactly, since that is what keeps an assigned-but-idle modulator inaudible.
    use super::{bool_value, float_value, int_value, unit_value, ParamValue, PARAM_KIND_FLOAT, PARAM_KIND_INT,
                PARAM_KIND_UNIT, PARAM_KIND_BOOL};
    use math::value_mapping::{Decibel, Exponential, Linear, LinearInteger, ValueMapping};

    const LINEAR: Linear = Linear {min: 20.0, max: 20000.0};
    const EXPONENTIAL: Exponential = Exponential {min: 20.0, max: 20000.0};
    const STEPS: LinearInteger = LinearInteger {min: 1, max: 16};

    fn round_trips<M: ValueMapping<f32>>(real: f32, mapping: &M) {
        let plain = float_value(ParamValue::Float(real), mapping);
        let modulated = float_value(ParamValue::Modulated {base: real, kind: PARAM_KIND_FLOAT, sum: 0.0}, mapping);
        assert!((plain - modulated).abs() <= plain.abs() * 1.0e-5, "a zero sum must round-trip: {plain} vs {modulated}");
    }

    #[test]
    fn a_zero_sum_reproduces_the_unmodulated_value() {
        round_trips(1000.0, &LINEAR);
        round_trips(1000.0, &EXPONENTIAL);
        round_trips(-6.0, &Decibel::default_volume());
        assert_eq!(int_value(ParamValue::Int(7), &STEPS),
                   int_value(ParamValue::Modulated {base: 7.0, kind: PARAM_KIND_INT, sum: 0.0}, &STEPS));
        assert_eq!(bool_value(ParamValue::Bool(true)),
                   bool_value(ParamValue::Modulated {base: 1.0, kind: PARAM_KIND_BOOL, sum: 0.0}));
    }

    #[test]
    fn the_sum_lands_where_the_mapping_says() {
        // A stored 20 Hz is unit 0 on both mappings, so +0.5 must land on each mapping's own midpoint.
        let linear = float_value(ParamValue::Modulated {base: 20.0, kind: PARAM_KIND_FLOAT, sum: 0.5}, &LINEAR);
        assert!((linear - LINEAR.y(0.5)).abs() < 1.0e-3, "linear midpoint, got {linear}");
        let exponential = float_value(ParamValue::Modulated {base: 20.0, kind: PARAM_KIND_FLOAT, sum: 0.5}, &EXPONENTIAL);
        assert!((exponential - EXPONENTIAL.y(0.5)).abs() < 1.0e-1, "exponential midpoint, got {exponential}");
        // An AUTOMATED base arrives already normalized, so no `x` is applied to it.
        let automated = float_value(ParamValue::Modulated {base: 0.25, kind: PARAM_KIND_UNIT, sum: 0.25}, &LINEAR);
        assert!((automated - LINEAR.y(0.5)).abs() < 1.0e-3, "unit base adds directly, got {automated}");
    }

    #[test]
    fn the_sum_clamps_to_the_unit_interval() {
        assert_eq!(float_value(ParamValue::Modulated {base: 0.9, kind: PARAM_KIND_UNIT, sum: 5.0}, &LINEAR), LINEAR.max);
        assert_eq!(float_value(ParamValue::Modulated {base: 0.1, kind: PARAM_KIND_UNIT, sum: -5.0}, &LINEAR), LINEAR.min);
        assert_eq!(int_value(ParamValue::Modulated {base: 0.0, kind: PARAM_KIND_UNIT, sum: 9.0}, &STEPS), STEPS.max);
    }

    #[test]
    fn a_stepped_parameter_steps_and_a_toggle_flips() {
        let up = int_value(ParamValue::Modulated {base: 1.0, kind: PARAM_KIND_INT, sum: 1.0 / 15.0}, &STEPS);
        assert_eq!(up, 2, "one step of a 1..16 range is 1/15 of the unit interval");
        assert!(bool_value(ParamValue::Modulated {base: 0.0, kind: PARAM_KIND_BOOL, sum: 0.6}), "a modulated toggle flips on");
        assert!(!bool_value(ParamValue::Modulated {base: 1.0, kind: PARAM_KIND_BOOL, sum: -0.6}), "and back off");
    }

    #[test]
    fn unit_value_resolves_every_kind_to_the_unit_interval() {
        assert_eq!(unit_value(ParamValue::Unit(0.25), &LINEAR), 0.25);
        assert_eq!(unit_value(ParamValue::Float(LINEAR.y(0.75)), &LINEAR), 0.75);
        let modulated = unit_value(ParamValue::Modulated {base: LINEAR.y(0.25), kind: PARAM_KIND_FLOAT, sum: 0.5}, &LINEAR);
        assert!((modulated - 0.75).abs() < 1.0e-5, "normalize, add, clamp; got {modulated}");
    }
}

#[cfg(test)]
mod groove_tests {
    use super::{groove_clip, groove_still_wrapped};

    #[test]
    fn without_a_loop_the_range_stays() {
        assert_eq!(groove_clip(-240.0, 4000.0, None, 0.0, true), (-240.0, 4000.0));
    }

    #[test]
    fn nothing_after_the_loop_end_is_read_while_the_block_lies_before_it() {
        let area = Some((0.0, 3840.0));
        assert_eq!(groove_clip(3800.0, 4100.0, area, 3500.0, false), (3800.0, 3840.0));
        assert_eq!(groove_clip(3900.0, 4100.0, area, 3600.0, false), (3840.0, 3840.0));
        assert_eq!(groove_clip(3900.0, 4100.0, area, 3840.0, false), (3900.0, 4100.0));
    }

    #[test]
    fn nothing_before_the_loop_start_is_read_after_a_wrap() {
        let area = Some((3840.0, 7680.0));
        assert_eq!(groove_clip(3600.0, 3900.0, area, 3840.0, true), (3840.0, 3900.0));
        assert_eq!(groove_clip(3600.0, 3700.0, area, 3840.0, true), (3840.0, 3840.0));
        assert_eq!(groove_clip(3600.0, 3900.0, area, 3840.0, false), (3600.0, 3900.0));
    }

    #[test]
    fn a_loop_moved_away_from_the_playhead_ends_the_wrap() {
        // wrapped in bars 1 to 4, then the loop moved to bars 9 to 12 while the playhead is in bar 3
        assert!(!groove_still_wrapped(true, Some((30720.0, 46080.0)), 8000.0));
        assert!(groove_still_wrapped(true, Some((0.0, 15360.0)), 8000.0));
        assert!(!groove_still_wrapped(true, None, 8000.0));
    }
}

#[cfg(test)]
mod table_tests {
    //! The device side of an observed table: cells are read back as the type the device knows the column has,
    //! pointer cells report unbound, and the column layout the host reads is three `u16` as written.
    use super::{Table, TableColumn, TABLE_BOX, TABLE_NONE, TABLE_SAMPLE, TABLE_TARGET, TABLE_TARGET_KEY, TABLE_VALUE};

    #[test]
    fn an_empty_table_has_no_rows() {
        let table = Table::empty();
        assert_eq!((table.rows(), table.columns()), (0, 0));
    }

    #[test]
    fn cells_read_as_int_float_and_bool() {
        static WORDS: [u32; 6] = [7, 0x3FC0_0000, 1, 0xFFFF_FFFB, 0xBF00_0000, 0];
        let table = Table::from_words(&WORDS, 3);
        assert_eq!((table.rows(), table.columns()), (2, 3));
        assert_eq!(table.int(0, 0), 7);
        assert_eq!(table.float(0, 1), 1.5);
        assert!(table.bool(0, 2));
        assert_eq!(table.int(1, 0), -5, "a negative int survives the word");
        assert_eq!(table.float(1, 1), -0.5);
        assert!(!table.bool(1, 2));
    }

    #[test]
    fn the_largest_int_is_exact() {
        static WORDS: [u32; 2] = [0x7FFF_FFFF, 0x8000_0000];
        let table = Table::from_words(&WORDS, 1);
        assert_eq!(table.int(0, 0), i32::MAX, "frame positions beyond 2^24 are not rounded");
        assert_eq!(table.int(1, 0), i32::MIN);
    }

    #[test]
    fn a_float_keeps_its_bits() {
        static WORDS: [u32; 3] = [0x7FC0_0001, 0x8000_0000, 0x0000_0001];
        let table = Table::from_words(&WORDS, 1);
        assert_eq!(table.float(0, 0).to_bits(), 0x7FC0_0001, "a NaN payload is not normalized");
        assert_eq!(table.float(1, 0).to_bits(), 0x8000_0000, "negative zero stays negative");
        assert_eq!(table.float(2, 0).to_bits(), 1, "a denormal stays");
    }

    #[test]
    fn a_pointer_cell_reports_unbound() {
        static WORDS: [u32; 3] = [0, 0x0001_0002, TABLE_NONE];
        let table = Table::from_words(&WORDS, 1);
        assert_eq!(table.link(0, 0), Some(0), "handle 0 is a handle, not unbound");
        assert_eq!(table.link(1, 0), Some(0x0001_0002));
        assert_eq!(table.link(2, 0), None);
    }

    #[test]
    #[should_panic(expected = "table cell out of range")]
    fn a_row_past_the_end_panics() {
        static WORDS: [u32; 2] = [1, 2];
        Table::from_words(&WORDS, 2).word(1, 0);
    }

    #[test]
    #[should_panic(expected = "table cell out of range")]
    fn a_column_past_the_end_panics() {
        static WORDS: [u32; 2] = [1, 2];
        Table::from_words(&WORDS, 2).word(0, 2);
    }

    #[test]
    #[should_panic(expected = "table cell out of range")]
    fn reading_an_empty_table_panics() {
        Table::empty().word(0, 0);
    }

    #[test]
    #[should_panic(expected = "words do not fill whole rows")]
    fn words_that_do_not_fill_a_row_are_rejected() {
        static WORDS: [u32; 3] = [1, 2, 3];
        Table::from_words(&WORDS, 2);
    }

    #[test]
    fn column_constructors_set_the_kind() {
        assert_eq!(TableColumn::value(10), TableColumn {key: 10, kind: TABLE_VALUE, target_key: 0});
        assert_eq!(TableColumn::sample(2), TableColumn {key: 2, kind: TABLE_SAMPLE, target_key: 0});
        assert_eq!(TableColumn::target(3, 4), TableColumn {key: 3, kind: TABLE_TARGET, target_key: 4});
        assert_eq!(TableColumn::target_field(3), TableColumn {key: 3, kind: TABLE_TARGET_KEY, target_key: 0});
        assert_eq!(TableColumn::id(), TableColumn {key: 0, kind: TABLE_BOX, target_key: 0});
        assert_eq!(TableColumn::target_id(3), TableColumn {key: 3, kind: TABLE_BOX, target_key: 0});
    }

    #[test]
    fn a_column_is_three_u16_on_the_wire() {
        assert_eq!(core::mem::size_of::<TableColumn>(), 6);
        assert_eq!(core::mem::align_of::<TableColumn>(), 2);
        let columns = [TableColumn::target(3, 4), TableColumn::sample(2)];
        let wire = unsafe { core::slice::from_raw_parts(columns.as_ptr() as *const u16, 6) };
        assert_eq!(wire, [3, 2, 4, 2, 1, 0], "key, kind, target key, in that order");
    }
}

#[cfg(test)]
mod native_input_tests {
    use super::{clear_native_input, resolve_input, set_native_input, MAIN_INPUT};

    #[test]
    fn an_unset_input_resolves_to_none() {
        assert!(resolve_input(MAIN_INPUT).is_none());
    }

    #[test]
    fn a_set_input_resolves_to_its_channels() {
        set_native_input(MAIN_INPUT, &[0.1, 0.2, 0.3], &[-0.1, -0.2, -0.3]);
        let input = resolve_input(MAIN_INPUT).unwrap();
        assert_eq!(input.frames, 3);
        assert_eq!(input.channels(), [&[0.1f32, 0.2, 0.3][..], &[-0.1f32, -0.2, -0.3][..]]);
        assert!(resolve_input(2).is_none());
    }

    #[test]
    fn setting_again_replaces_and_clearing_disconnects() {
        set_native_input(2, &[1.0], &[1.0]);
        set_native_input(2, &[0.5, 0.25], &[0.0, 0.0]);
        assert_eq!(resolve_input(2).unwrap().left(), &[0.5f32, 0.25][..]);
        clear_native_input(2);
        assert!(resolve_input(2).is_none());
    }

    #[test]
    #[should_panic]
    fn channels_of_different_length_are_refused() {
        set_native_input(MAIN_INPUT, &[0.0, 0.0], &[0.0]);
    }
}

#[cfg(test)]
mod sample_view_tests {
    use super::{resolve_sample, set_native_sample, set_native_sample_i16, SampleView, SAMPLE_FORMAT_F32, SAMPLE_FORMAT_I16};

    extern crate std;
    use std::boxed::Box;
    use std::vec;

    #[test]
    fn a_float_sample_resolves_to_float_planes() {
        set_native_sample(20, Box::leak(vec![0.1f32, 0.2, 0.3, 0.4].into_boxed_slice()), 2, 48_000.0);
        let sample = resolve_sample(20).unwrap();
        assert_eq!(sample.format, SAMPLE_FORMAT_F32);
        let SampleView::F32 {left, right} = sample.view() else {panic!("float frames expected")};
        assert_eq!((left, right), (&[0.1f32, 0.2][..], &[0.3f32, 0.4][..]));
    }

    #[test]
    fn a_sixteen_bit_sample_resolves_to_its_own_planes() {
        set_native_sample_i16(21, Box::leak(vec![1i16, -2, 3, -4, 5, -6].into_boxed_slice()), 2, 44_100.0);
        let sample = resolve_sample(21).unwrap();
        assert_eq!((sample.format, sample.frame_count, sample.channel_count, sample.sample_rate), (SAMPLE_FORMAT_I16, 3, 2, 44_100.0));
        let SampleView::I16 {left, right} = sample.view() else {panic!("16 bit frames expected")};
        assert_eq!((left, right), (&[1i16, -2, 3][..], &[-4i16, 5, -6][..]));
    }

    #[test]
    fn a_mono_sample_answers_right_with_left() {
        set_native_sample_i16(22, Box::leak(vec![7i16, 8].into_boxed_slice()), 1, 48_000.0);
        let ints = resolve_sample(22).unwrap();
        let SampleView::I16 {left, right} = ints.view() else {panic!("16 bit frames expected")};
        assert_eq!(left, right);
        set_native_sample(23, Box::leak(vec![0.5f32, 0.25].into_boxed_slice()), 1, 48_000.0);
        let floats = resolve_sample(23).unwrap();
        let SampleView::F32 {left, right} = floats.view() else {panic!("float frames expected")};
        assert_eq!(left, right);
    }

    #[test]
    fn re_registering_a_handle_changes_its_format() {
        set_native_sample_i16(24, Box::leak(vec![1i16].into_boxed_slice()), 1, 48_000.0);
        set_native_sample(24, Box::leak(vec![1.0f32].into_boxed_slice()), 1, 48_000.0);
        assert_eq!(resolve_sample(24).unwrap().format, SAMPLE_FORMAT_F32);
    }

    #[test]
    fn with_planes_runs_the_body_for_the_resident_format() {
        set_native_sample_i16(25, Box::leak(vec![16_384i16, -32_768].into_boxed_slice()), 1, 48_000.0);
        set_native_sample(26, Box::leak(vec![0.5f32, -1.0].into_boxed_slice()), 1, 48_000.0);
        fn first<T: math::Pcm>(plane: &[T]) -> [f32; 2] {[plane[0].to_f32(), plane[1].to_f32()]}
        let ints = resolve_sample(25).unwrap();
        let floats = resolve_sample(26).unwrap();
        assert_eq!(crate::with_planes!(ints, |left, _right| first(left)), crate::with_planes!(floats, |left, _right| first(left)));
    }
}

#[cfg(test)]
mod job_tests {
    // The native stand-in for a plugin's workers: a job runs at submit, its status is reported once by a poll.
    extern crate std;
    use super::{poll_job, set_native_job_runner, submit_job, JobStatus};

    fn runner(worker: u32, method: &str, input: &[&[u8]], output: &mut [u8]) -> i32 {
        let input: std::vec::Vec<u8> = input.concat();
        match method {
            "reverse" if input.len() <= output.len() => {
                input.iter().rev().enumerate().for_each(|(index, byte)| output[index] = byte.wrapping_add(worker as u8));
                input.len() as i32
            }
            "overflow" => output.len() as i32 + 1,
            "pending" => -1,
            _ => -2
        }
    }

    #[test]
    fn jobs_report_once() {
        set_native_job_runner(runner);
        let mut output = [0u8; 4];
        let job = submit_job(1, "reverse", &[&[1, 2], &[3]], &mut output).unwrap();
        assert_eq!(poll_job(job), JobStatus::Done(3));
        assert_eq!(&output[..3], &[4, 3, 2]);
        assert_eq!(poll_job(job), JobStatus::Failed);
        let failed = submit_job(0, "unknown", &[], &mut output).unwrap();
        assert!(submit_job(0, "reverse", &[&[0u8][..]; 9], &mut output).is_none());
        assert_eq!(poll_job(failed), JobStatus::Failed);
        let overflow = submit_job(0, "overflow", &[], &mut output).unwrap();
        assert_eq!(poll_job(overflow), JobStatus::Failed);
        let pending = submit_job(0, "pending", &[], &mut output).unwrap();
        assert_eq!(poll_job(pending), JobStatus::Pending);
        assert_eq!(poll_job(pending), JobStatus::Pending);
    }
}
