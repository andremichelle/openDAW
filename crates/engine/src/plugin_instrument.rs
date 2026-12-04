//! The `PluginInstrument` graph node: voices an audio unit's notes through a loaded instrument device.
//!
//! It owns the device-facing memory (descriptor, IO buffers, event scratch, block array, state block, all
//! talc-allocated so they free with the node) and drives the device once per quantum: it fills the block
//! array, hands the device its pull context via the shared `PULL` cell, calls `process` wasm-to-wasm (zero
//! copy), and copies the device's stereo output (both channels) into its output buffer for the bus. The
//! device PULLS its own events (notes + param updates) through `host_pull_events`, so this node pushes no event list.

use alloc::boxed::Box;
use alloc::rc::Rc;
use core::cell::Cell;
use alloc::string::String;
use boxgraph::address::Uuid;
use alloc::vec;
use alloc::vec::Vec;
use abi::EventRecord;
use engine_env::audio_buffer::{shared_audio_buffer, SharedAudioBuffer};
use engine_env::audio_generator::AudioGenerator;
use engine_env::engine_context::NodeId;
use engine_env::event_buffer::EventBuffer;
use engine_env::event_receiver::EventReceiver;
use engine_env::process_info::ProcessInfo;
use engine_env::processor::Processor;
use transport::transport::RENDER_QUANTUM;
use crate::param_automation::{ParamHandle, ParamSink};
use crate::audio_unit::SidechainSink;
use crate::{call_device_process, call_device_reset, DeviceReg, PullLink, DEVICE_MAX_EVENTS, INPUTS, PULL};

/// A graph node that voices its notes through a loaded instrument device (e.g. `device_sine.wasm`). It
/// pulls notes from its `PullLink` chain (resolved by the device via `host_pull_events`), fills the
/// engine-allocated (shared-memory) descriptor + block array, and calls the device's `process`
/// wasm-to-wasm (zero copy). The device renders into the engine-allocated stereo output buffers, which this
/// node copies to its output for the master bus. All device-facing memory (state, IO, descriptor)
/// is talc-allocated here, so it is freed when the instrument is dropped.
pub(crate) struct PluginInstrument {
    process_index: u32, // the device's `process` slot in the shared function table
    reset_index: u32,   // the device's `reset` slot (clears voices on STOP); 0 if none
    sample_rate: f32,
    // A disabled instrument is SILENCED at the source (mirrors TS instrument processors, e.g. Nano:
    // `if (!enabled) return` in processAudio + `reset()` on disable). Unlike an effect (bypassed = passthrough),
    // a source has nothing to pass through, so it renders silence and drops its voices.
    enabled: bool,
    pull_chain: Option<PullLink>, // the top of this unit's event pull chain (sequencer, or a midi-fx over it)
    released: Vec<EventRecord>, // note-offs of effects that left the chain, handed to the device's next pull
    // This device's bound parameters, swapped into `PULL` for the device call so `host_update_parameters`
    // resolves + diffs them; `clock_armed` is true iff one is automated (so the clock injects update ticks).
    params: Vec<ParamHandle>,
    clock_armed: bool,
    events: EventBuffer,
    output: SharedAudioBuffer,
    meter: engine_env::meter::Meter, // peaks/RMS of the device output (a broadcast slot)
    // The owning UNIT's note-bits slot (TS `NoteEventInstrument`'s `NoteBroadcaster` at the unit address):
    // pulled note starts SET, completes CLEAR the pitch bit. Captured from the engine's wiring context at
    // construction; composite slots share their unit's slot (idempotent bit writes).
    note_bits: Option<engine_env::telemetry::BroadcastSlot>,
    // Resolved sidechain ports (id 2+, left, right), swapped into `INPUTS` for the device call; no MAIN input.
    input_ports: Vec<(u32, u32, u32)>,
    sidechain_buffers: Vec<SharedAudioBuffer>,
    device_output: [Box<[f32]>; 2], // the device's stereo output buffers ([left, right])
    uuid: Uuid,
    type_name: String,
    webclap: bool,
    reported_non_finite: bool,
    in_feedback: bool,
    // `device_events` (the event scratch the device pulls into), `device_state`, and `out_offsets` are
    // referenced only by raw address inside `descriptor`; they must stay alive (dropping them frees the
    // memory the device reads/writes), so keep the fields even though Rust sees no direct reads. The block
    // array is NOT held here: the descriptor points straight at the engine's per-quantum `ProcessInfo`
    // blocks (the shared wire type), set in `process`.
    #[allow(dead_code)]
    device_events: Box<[EventRecord]>,
    #[allow(dead_code)]
    device_state: Box<[u32]>, // u32 so the block is 4-aligned for the device's SynthState
    #[allow(dead_code)]
    out_offsets: Box<[u32]>,
    descriptor: Box<[u32]>,
    latency: Rc<Cell<u32>>
}

impl PluginInstrument {
    pub(crate) fn new(sample_rate: f32, device: DeviceReg, uuid: Uuid, type_name: String) -> Self {
        crate::note_device_build();
        let device_output = [
            vec![0.0f32; RENDER_QUANTUM].into_boxed_slice(),
            vec![0.0f32; RENDER_QUANTUM].into_boxed_slice()
        ];
        let blank = EventRecord {position: 0.0, offset: 0, kind: 0, id: 0, pitch: 0, velocity: 0.0, cent: 0.0, duration: 0.0};
        let device_events = vec![blank; DEVICE_MAX_EVENTS].into_boxed_slice();
        let state_size = device.state_size as usize;
        let device_state = vec![0u32; state_size.div_ceil(4)].into_boxed_slice(); // 4-aligned, >= state_size bytes
        // Two output offsets (L, R) -> the two device output buffers; the engine is stereo.
        let out_offsets = vec![device_output[0].as_ptr() as u32, device_output[1].as_ptr() as u32].into_boxed_slice();
        // descriptor words (see the `abi` layout): frames, in_count/ptr, out_count/ptr (2, stereo),
        // param_count/ptr, state_ptr, in_event_cap/ptr (pull scratch), out_event_cap/ptr (0, instrument has no
        // event out), block_count/ptr (set per quantum from the ProcessInfo), sample_rate (f32 bits).
        let descriptor = vec![
            RENDER_QUANTUM as u32,
            0, 0,
            2, out_offsets.as_ptr() as u32,
            0, 0,
            device_state.as_ptr() as u32,
            DEVICE_MAX_EVENTS as u32, device_events.as_ptr() as u32,
            0, 0,
            0, 0,
            sample_rate.to_bits()
        ].into_boxed_slice();
        let latency = Rc::new(Cell::new(0));
        unsafe { crate::LATENCIES.get() }.insert(device_state.as_ptr() as u32, latency.clone());
        Self {
            process_index: device.process_index,
            reset_index: device.reset_index,
            sample_rate,
            enabled: true,
            pull_chain: None,
            released: Vec::new(),
            params: Vec::new(),
            clock_armed: false,
            events: EventBuffer::new(),
            output: shared_audio_buffer(),
            meter: engine_env::meter::Meter::new(sample_rate),
            uuid,
            webclap: crate::is_webclap(&type_name),
            type_name,
            reported_non_finite: false,
            in_feedback: false,
            note_bits: crate::current_unit_note_bits(),
            input_ports: Vec::new(),
            sidechain_buffers: Vec::new(),
            device_output,
            device_events,
            device_state,
            out_offsets,
            descriptor,
            latency
        }
    }

    /// TS `setNoteEventSource` resets its receiver: a note a removed or bypassed MIDI effect started never gets its end.
    pub(crate) fn set_pull_chain(&mut self, chain: PullLink) {
        let changed = self.pull_chain.as_ref().is_some_and(|previous| !previous.same(&chain));
        if let Some(previous) = self.pull_chain.as_ref() {previous.release_leavers(&chain, &mut self.released)}
        self.pull_chain = Some(chain);
        if changed { self.reset(); }
    }

    // the midi effects in the pull chain, from the note source up
    #[cfg(test)]
    pub(crate) fn pulled_midi_effects(&self) -> alloc::vec::Vec<[u8; 16]> {
        let mut uuids = alloc::vec::Vec::new();
        let mut link = self.pull_chain.clone();
        while let Some(current) = link {
            link = match current {
                PullLink::MidiFx {effect, upstream} => {
                    uuids.push(effect.box_uuid());
                    Some((*upstream).clone())
                }
                PullLink::PadRoute {upstream, ..} => Some((*upstream).clone()),
                _ => None
            };
        }
        uuids.reverse();
        uuids
    }
    /// The peak/RMS broadcast slot of this instrument's output.

    pub(crate) fn meter_slot(&self) -> engine_env::telemetry::BroadcastSlot {
        self.meter.slot()
    }



    /// Enable / disable the instrument. Disabling drops its active voices immediately (TS instrument: the
    /// `enabled` observer calls `reset()`), so a held note stops rather than freezing; `process` then renders
    /// silence until re-enabled. Re-enabling resumes from the live note source. A no-op if unchanged.
    pub(crate) fn set_enabled(&mut self, enabled: bool) {
        if self.enabled == enabled { return; }
        self.enabled = enabled;
        if !enabled { self.reset(); }
    }
}

impl ParamSink for PluginInstrument {
    fn set_params(&mut self, params: Vec<ParamHandle>, clock_armed: bool) {
        self.params = params;
        self.clock_armed = clock_armed;
    }

    fn state_ptr(&self) -> u32 {
        self.device_state.as_ptr() as u32
    }
}

impl SidechainSink for PluginInstrument {
    fn set_sidechains(&mut self, sources: &[(u32, NodeId, SharedAudioBuffer)]) {
        self.input_ports.clear();
        self.sidechain_buffers.clear();
        for (port_id, _, source) in sources {
            let buffer = source.borrow();
            let (left, right) = (buffer.left.as_ptr() as u32, buffer.right.as_ptr() as u32);
            drop(buffer);
            self.input_ports.push((*port_id, left, right));
            self.sidechain_buffers.push(source.clone());
        }
    }
}

impl EventReceiver for PluginInstrument {
    fn event_input(&mut self) -> &mut EventBuffer {
        &mut self.events
    }
}

impl AudioGenerator for PluginInstrument {
    fn audio_output(&self) -> SharedAudioBuffer {
        self.output.clone()
    }
}

impl Drop for PluginInstrument {
    fn drop(&mut self) {
        unsafe { crate::LATENCIES.get() }.remove(&(self.device_state.as_ptr() as u32));
    }
}

impl Processor for PluginInstrument {
    fn set_feedback(&mut self, in_loop: bool) {
        self.in_feedback = in_loop;
    }

    fn latency(&self) -> u32 {
        self.latency.get()
    }

    fn reset(&mut self) {
        // Transport STOP: drop every active voice (the device clears its voice pool / envelopes), and clear the
        // buffered events.
        call_device_reset(self.reset_index, self.device_state.as_ptr() as u32);
        self.events.clear();
        self.meter.clear();
    }

    fn process(&mut self, info: &ProcessInfo) {
        if !self.enabled {
            // Disabled: render silence and don't call the device (no notes pulled, no CPU). Voices were already
            // dropped on the disable transition (`set_enabled`).
            let mut output = self.output.borrow_mut();
            output.left[..RENDER_QUANTUM].fill(0.0);
            output.right[..RENDER_QUANTUM].fill(0.0);
            return;
        }
        // Point the descriptor straight at the engine's per-quantum block array (the shared wire type, in
        // shared memory) — no per-node copy. The blocks Vec may move between quanta, so refresh the pointer.
        self.descriptor[0] = RENDER_QUANTUM as u32;
        self.descriptor[12] = info.blocks.len() as u32;
        self.descriptor[13] = info.blocks.as_ptr() as u32;
        // Hand the device its pull context, then call it. The device PULLS its events via host_pull_events.
        // Scope the `PULL.get()` borrow so none is live across `call_device_process` (the device's
        // host_pull_events takes its own `PULL.get()`); single-threaded, so the two never overlap.
        {
            let pull = unsafe { PULL.get() };
            pull.current = self.pull_chain.clone();
            pull.blocks = info.blocks.as_ptr();
            pull.block_count = info.blocks.len();
            pull.sample_rate = self.sample_rate;
            pull.clock_armed = self.clock_armed;
            pull.note_bits = self.note_bits.clone(); // pulled notes mark THIS unit's note indicator
            core::mem::swap(&mut self.params, &mut pull.params); // move our params in (no alloc)
            core::mem::swap(&mut self.released, &mut pull.released);
            core::mem::swap(&mut self.input_ports, unsafe { INPUTS.get() });
        }
        crate::calling_device(self.device_state.as_ptr() as u32);
        call_device_process(self.process_index, self.descriptor.as_ptr() as u32);
        {
            let pull = unsafe { PULL.get() };
            pull.current = None;
            pull.blocks = core::ptr::null();
            pull.block_count = 0;
            pull.clock_armed = false;
            pull.note_bits = None;
            core::mem::swap(&mut self.params, &mut pull.params); // and take them back
            core::mem::swap(&mut self.released, &mut pull.released);
            core::mem::swap(&mut self.input_ports, unsafe { INPUTS.get() });
        }
        if let Some((channel, frame)) = crate::first_non_finite(&self.device_output[0], &self.device_output[1]) {
            if self.in_feedback || self.webclap {
                self.device_output.iter_mut().for_each(|samples| samples.fill(0.0));
                call_device_reset(self.reset_index, self.device_state.as_ptr() as u32);
                if !self.reported_non_finite {
                    self.reported_non_finite = true;
                    let kind = if self.in_feedback {"non-finite"} else {"plugin-non-finite"};
                    crate::notice(format_args!("{}\t{}", kind, boxgraph::address::uuid_to_string(&self.uuid)));
                }
            } else if !self.reported_non_finite {
                self.reported_non_finite = true;
                crate::report_error(format_args!("{} {} wrote a non-finite sample (channel {}, frame {})",
                    self.type_name, boxgraph::address::uuid_to_string(&self.uuid), channel, frame));
            }
        }
        {
            let mut output = self.output.borrow_mut();
            for index in 0..RENDER_QUANTUM {
                output.left[index] = self.device_output[0][index];
                output.right[index] = self.device_output[1][index];
            }
        }
        self.meter.process(&self.device_output[0], &self.device_output[1]);
    }
}
