//! Mirrored regions: a NoteEventCollectionBox is observed ONCE by the cache and shared by every region
//! that references it; the observation survives until the last region leaves. Two regions sharing a
//! collection both read the same events, and removing one leaves the other reading it.

use super::*;

use super::params::build_param_track;
use super::tracks::{CollectionCache, EVENTS_POINTER_KEY};
use engine_env::clip_sequencer::ClipSequencer;

fn clip_rc() -> Rc<RefCell<ClipSequencer>> {
    Rc::new(RefCell::new(ClipSequencer::new()))
}
use crate::tempo_map::TempoMap;
use boxgraph::address::{Address, Uuid};
use boxgraph::boxes::GraphBox;
use boxgraph::field::{FieldValue, Fields};
use boxgraph::graph::BoxGraph;

const COLLECTION: Uuid = [1u8; 16];
const NOTE: Uuid = [2u8; 16];
const DEVICE: Uuid = [9u8; 16];
const TRACK: Uuid = [8u8; 16];
const REGION: Uuid = [7u8; 16];
const VCOLLECTION: Uuid = [6u8; 16];
const EVENT: Uuid = [4u8; 16];

fn graph_box(uuid: Uuid, name: &str, fields: &[(u16, FieldValue)]) -> GraphBox {
    let mut map = Fields::new();
    for (key, value) in fields {
        map.insert(*key, value.clone());
    }
    GraphBox {creation_index: 0, name: name.to_string(), uuid, fields: map}
}

// A collection with one note member, so the observed NoteCollection has exactly one event.
fn graph() -> BoxGraph {
    BoxGraph::from_boxes(vec![
        graph_box(COLLECTION, "NoteEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(NOTE, "NoteEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(COLLECTION, vec![1])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(240)),
            (20, FieldValue::Int32(60)), (21, FieldValue::Float32(0.8)), (24, FieldValue::Float32(0.0))
        ])
    ])
}

#[test]
fn shared_collection_is_observed_once_and_refcounted() {
    let mut graph = graph();
    let mut cache = CollectionCache::default();
    let base = graph.subscription_count();

    // First region acquires: the collection is observed once and reads its one note.
    let region_a = cache.acquire(&mut graph, COLLECTION);
    let observed = graph.subscription_count();
    assert!(observed > base, "first acquire observes the collection");
    assert_eq!(region_a.len(), 1);
    assert_eq!(cache.entries.len(), 1);
    assert_eq!(cache.entries[0].refs, 1);

    // A mirrored region acquires the SAME collection: no new observation, shared event list.
    let region_b = cache.acquire(&mut graph, COLLECTION);
    assert_eq!(graph.subscription_count(), observed, "a mirrored region adds no new subscription");
    assert_eq!(region_b.len(), 1, "the mirrored region reads the same events");
    assert_eq!(cache.entries[0].refs, 2);

    // Remove one region: the observation survives and the other still reads it.
    cache.release(&mut graph, COLLECTION);
    assert_eq!(cache.entries[0].refs, 1);
    assert_eq!(graph.subscription_count(), observed, "still observed while a region remains");
    assert_eq!(region_a.len(), 1, "the surviving region still reads the collection");

    // Remove the last region: the observation is terminated.
    cache.release(&mut graph, COLLECTION);
    assert!(cache.entries.is_empty());
    assert_eq!(graph.subscription_count(), base, "the last release unsubscribes the observation");
}

// A full automation chain (Value track -> region -> ValueEventCollection -> one event) whose track
// `target` reaches a parameter at `path` on the device. Used to prove the key is the path at any depth.
fn deep_automation_graph(path: &[u16]) -> BoxGraph {
    BoxGraph::from_boxes(vec![
        graph_box(DEVICE, "RevampDeviceBox", &[]),
        graph_box(TRACK, "TrackBox", &[
            (2, FieldValue::Pointer(Some(Address::of(DEVICE, path.to_vec())))), // target -> the deep field
            (3, FieldValue::Hook)                                               // regions hub
        ]),
        graph_box(REGION, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TRACK, vec![3])))),         // regions -> track.regions
            (2, FieldValue::Pointer(Some(Address::of(VCOLLECTION, vec![2])))),   // events -> collection.owners
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
            (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        graph_box(VCOLLECTION, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(EVENT, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VCOLLECTION, vec![1])))),   // events -> collection.events
            (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.7))
        ])
    ])
}

// ---- Per-member processor lifecycle ----
// Adding an effect to a unit's audio chain must KEEP the existing processors (instrument + surviving
// effects), creating only the joiner — not tear down and rebuild the whole cluster, which would reset
// every survivor's DSP state. We prove identity by NodeId: ids are handed out monotonically and never
// reused, so a rebuilt processor always gets a fresh (larger) id. A survivor keeping its id == its
// processor instance was kept.
use alloc::rc::Rc;
use core::cell::RefCell;
use crate::{DeviceReg, Engine, EFFECT_INDEX_KEY};
use super::{AudioUnitBinding, Wired, DEVICE_KIND_INSTRUMENT, UNIT_MIDI_KEY, UNIT_INPUT_KEY, UNIT_AUDIO_KEY, UNIT_TRACKS_KEY, UNIT_VOLUME_KEY, DEVICE_ENABLED_KEY};
use super::tracks::{TRACK_ENABLED_KEY, TRACK_TYPE_KEY, TRACK_TYPE_AUDIO, TRACK_REGIONS_KEY};
use abi::DEVICE_KIND_AUDIO_EFFECT;
use boxgraph::updates::Update;
use engine_env::engine_context::NodeId;
use engine_env::audio_buffer::shared_audio_buffer;
use engine_env::audio_bus_processor::AudioBusProcessor;

// The instrument node id + the audio-fx node ids (in chain order) of a reconciled leaf unit.
fn leaf_nodes(unit: &AudioUnitBinding) -> (NodeId, Vec<NodeId>) {
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Leaf(chain) => (
            chain.instrument.node_id.expect("instrument node"),
            chain.audio.iter().map(|member| member.node_id.expect("audio node")).collect()
        ),
        _ => panic!("expected a leaf chain")
    }
}

fn leaf_sequencer(unit: &AudioUnitBinding) -> engine_env::note_event_instrument::SharedNoteEventSource {
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Leaf(chain) => chain.sequencer.clone(),
        _ => panic!("expected a leaf chain")
    }
}

// The wired signal-path edges of a leaf unit. `node_in_path` says whether a processor node is connected.
fn leaf_edges(unit: &AudioUnitBinding) -> Vec<(NodeId, NodeId)> {
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Leaf(chain) => chain.edges.clone(),
        _ => panic!("expected a leaf chain")
    }
}
fn node_in_path(edges: &[(NodeId, NodeId)], node: NodeId) -> bool {
    edges.iter().any(|(source, target)| *source == node || *target == node)
}

const UNIT: Uuid = [10u8; 16];
const INSTR: Uuid = [11u8; 16];
const FX_A: Uuid = [12u8; 16];
const FX_B: Uuid = [13u8; 16];
const HOST_KEY: u16 = 1; // the device's `host` pointer field (-> the unit's chain hub)

fn stub_device(kind: u32) -> DeviceReg {
    DeviceReg {
        process_index: 0, state_size: 64, kind, init_index: 0, parameter_changed_index: 0,
        field_changed_index: 0, sample_changed_index: 0, soundfont_changed_index: 0, reset_index: 0, terminate_index: 0,
        midi_effects_field: 0, audio_effects_field: 0, param_collection_field: 0, sample_collection_field: 0, record_collection_field: 0, buffer_collection_field: 0, data_changed_index: 0,
        sidechain_collection_field: 0, release_all_index: 0, table_changed_index: 0
    }
}

// A unit with an instrument on `input` (host 22) and ONE audio effect (FX_A, index 0) on the audio
// chain (host 23). FX_B exists but is not yet connected (host pointer None), so it joins later.
fn unit_graph() -> BoxGraph {
    BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook), (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))
        ]),
        graph_box(FX_A, "TestEffect", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])))),
            (EFFECT_INDEX_KEY, FieldValue::Int32(0))
        ]),
        graph_box(FX_B, "TestEffect", &[
            (HOST_KEY, FieldValue::Pointer(None)),
            (EFFECT_INDEX_KEY, FieldValue::Int32(1))
        ])
    ])
}

fn engine_with_devices() -> Engine {
    let mut engine = Engine::new(48_000.0);
    engine.devices = vec![stub_device(DEVICE_KIND_INSTRUMENT), stub_device(DEVICE_KIND_AUDIO_EFFECT)];
    engine.device_box_types = vec![("TestInstrument".to_string(), 0), ("TestEffect".to_string(), 1)];
    let output_buffer = shared_audio_buffer();
    let master = Rc::new(RefCell::new(AudioBusProcessor::new(output_buffer)));
    engine.master_id = engine.context.register_processor(master.clone());
    engine.master = Some(master);
    engine
}

#[test]
fn adding_an_effect_keeps_the_existing_processors() {
    let mut engine = engine_with_devices();
    engine.graph = unit_graph();
    let mut unit = engine.build_unit(UNIT);
    // First reconcile builds the chain: instrument + FX_A.
    engine.reconcile_one(&mut unit);
    let (instr_node, audio_before) = leaf_nodes(&unit);
    assert_eq!(audio_before.len(), 1, "one audio effect (FX_A) before");
    let fx_a_node = audio_before[0];

    // Connect FX_B (index 1) to the audio chain via a real pointer transaction, so the audio
    // IndexedCollection observes the join and marks the unit dirty.
    let connect = Update::Pointer {
        address: Address::of(FX_B, vec![HOST_KEY]),
        old: None,
        new: Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY]))
    };
    engine.graph.transaction(&[connect], &engine.registry).expect("connect FX_B");
    assert_eq!(unit.audio.sorted(), vec![FX_A, FX_B], "FX_B joined the audio chain in index order");

    // Second reconcile: FX_B joins. The instrument and FX_A must be the SAME processors (same ids).
    engine.reconcile_one(&mut unit);
    let (instr_after, audio_after) = leaf_nodes(&unit);
    assert_eq!(audio_after.len(), 2, "FX_A + FX_B after");
    assert_eq!(instr_after, instr_node, "instrument processor identity preserved across chain edit");
    assert_eq!(audio_after[0], fx_a_node, "surviving effect FX_A processor identity preserved");
    assert!(audio_after[1] > fx_a_node, "the joiner FX_B is a freshly created processor");
}

#[test]
fn a_chain_teardown_never_leaves_a_dead_or_skipped_meter_entry() {
    // The studio PeakMeter NaN crash: a wholesale chain teardown (freeze, composite/tape rebuild, an
    // instrument unwire) removes its processors, but the context's CACHED render queue still holds Rc
    // clones — so the torn-down meter slots look ALIVE through the reconcile's sweep AND block a
    // same-address re-registration (the register dedup). The next render rebuilds the queue, the old
    // slots die, and the broadcast table serves a FREED pointer to the worklet: talc metadata read as
    // negative floats -> `gainToDb(negative)` = NaN in the UI meter. TS never exhibits this — a device's
    // terminate removes its LiveStreamBroadcaster package synchronously with the teardown.
    use engine_env::process_info::ProcessInfo;
    let mut engine = engine_with_devices();
    engine.graph = unit_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    engine.broadcasts.sweep();
    let render = |engine: &mut Engine| engine.context.process(&ProcessInfo {blocks: &[]});
    render(&mut engine); // cache the render queue (the studio always renders between reconciles)
    let alive_meter = |engine: &Engine, uuid: Uuid| (0..engine.broadcasts.len()).any(|index| {
        let entry = engine.broadcasts.entry(index).expect("entry");
        entry.uuid == uuid && entry.keys.is_empty()
            && entry.package_type == crate::broadcast::PACKAGE_FLOAT_ARRAY && entry.alive()
    });
    let dead_entries = |engine: &Engine| (0..engine.broadcasts.len())
        .filter(|index| !engine.broadcasts.entry(*index).expect("entry").alive()).count();
    assert!(alive_meter(&engine, FX_A), "FX_A meter registered after the first reconcile");
    // Unwire the instrument: `reconcile_leaf` tears the WHOLE chain down (no instrument -> silent).
    let point = |engine: &mut Engine, old: Option<Address>, new: Option<Address>|
        engine.graph.transaction(&[Update::Pointer {
            address: Address::of(INSTR, vec![HOST_KEY]), old, new
        }], &engine.registry).expect("point instrument host");
    point(&mut engine, Some(Address::of(UNIT, vec![UNIT_INPUT_KEY])), None);
    engine.reconcile_one(&mut unit);
    engine.broadcasts.sweep();
    // Re-wire it in the SAME apply pass (no render between): the chain rebuilds and re-registers its
    // meters at the SAME addresses while the queue still keeps the old slots alive.
    point(&mut engine, None, Some(Address::of(UNIT, vec![UNIT_INPUT_KEY])));
    engine.reconcile_one(&mut unit);
    engine.broadcasts.sweep();
    assert!(alive_meter(&engine, FX_A), "the rebuilt FX_A meter is registered (not dedup-skipped)");
    render(&mut engine); // the queue rebuild drops the torn-down processors for good
    assert_eq!(dead_entries(&engine), 0, "no dead entry (freed slot ptr) is served after the render");
    assert!(alive_meter(&engine, FX_A), "FX_A still meters after the rebuild's first render");
}

#[test]
fn launching_a_clip_plays_its_notes_instead_of_the_timeline() {
    const CLIP: Uuid = [30u8; 16];
    const CLIP_COLLECTION: Uuid = [31u8; 16];
    const CLIP_NOTE: Uuid = [32u8; 16];
    const TL_REGION: Uuid = [33u8; 16];
    const TL_COLLECTION: Uuid = [34u8; 16];
    const TL_NOTE: Uuid = [35u8; 16];
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))]),
        graph_box(TRACK, "TrackBox", &[
            (1, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_TRACKS_KEY])))),
            (TRACK_TYPE_KEY, FieldValue::Int32(1)), // Notes
            (TRACK_REGIONS_KEY, FieldValue::Hook),
            (super::TRACK_CLIPS_KEY, FieldValue::Hook),
            (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        // The timeline: one region spanning two bars with a note (pitch 60) inside the SECOND bar.
        graph_box(TL_REGION, "NoteRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TRACK, vec![TRACK_REGIONS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::of(TL_COLLECTION, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(7680)),
            (12, FieldValue::Int32(0)), (13, FieldValue::Int32(7680))
        ]),
        graph_box(TL_COLLECTION, "NoteEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(TL_NOTE, "NoteEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TL_COLLECTION, vec![1])))),
            (10, FieldValue::Int32(3850)), (11, FieldValue::Int32(240)),
            (20, FieldValue::Int32(60)), (21, FieldValue::Float32(0.8)), (24, FieldValue::Float32(0.0))
        ]),
        // The clip: one bar long (960 pulses would be a beat; use 960 to prove clip-duration cycling), a
        // note (pitch 72) at its start, attached to the track's `clips` collection.
        graph_box(CLIP, "NoteClipBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TRACK, vec![super::TRACK_CLIPS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::of(CLIP_COLLECTION, vec![2])))),
            (10, FieldValue::Int32(960))
        ]),
        graph_box(CLIP_COLLECTION, "NoteEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(CLIP_NOTE, "NoteEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(CLIP_COLLECTION, vec![1])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(240)),
            (20, FieldValue::Int32(72)), (21, FieldValue::Float32(0.9)), (24, FieldValue::Float32(0.0))
        ])
    ]);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let sequencer = leaf_sequencer(&unit);
    let flags = engine_env::block_flags::BlockFlags::create(true, false, true, false);
    let mut events: Vec<engine_env::event::Event> = Vec::new();
    // Before the launch, the timeline note plays.
    sequencer.borrow_mut().process_notes(3800.0, 3900.0, flags, &mut |event| events.push(event));
    assert!(events.iter().any(|event| matches!(event, engine_env::event::Event::NoteStart {pitch: 60, ..})),
        "the timeline note plays before any clip: {events:?}");
    // Launch the clip (resolves its track through the `clips` pointer). Handover on the NEXT bar,
    // and the TRANSPORT STARTS (TS: scheduleClipPlay sets transporting), so a stopped studio plays.
    assert!(!engine.transport.is_playing(), "transport starts stopped");
    engine.schedule_clip_play(CLIP);
    assert!(engine.transport.is_playing(), "launching a clip starts the transport (TS parity)");
    events.clear();
    sequencer.borrow_mut().process_notes(7660.0, 7700.0, flags, &mut |event| events.push(event));
    assert!(events.iter().any(|event| matches!(event, engine_env::event::Event::NoteStart {pitch: 72, position, ..} if *position == 7680.0)),
        "the clip note starts at the bar boundary: {events:?}");
    // While the clip plays, its collection cycles at the CLIP duration (960): next start at 8640, and
    // the timeline stays suppressed.
    events.clear();
    sequencer.borrow_mut().process_notes(8620.0, 8660.0, flags, &mut |event| events.push(event));
    assert!(events.iter().any(|event| matches!(event, engine_env::event::Event::NoteStart {pitch: 72, position, ..} if *position == 8640.0)),
        "the clip cycles at its own duration: {events:?}");
    assert!(!events.iter().any(|event| matches!(event, engine_env::event::Event::NoteStart {pitch: 60, ..})),
        "the timeline is suppressed while the clip plays: {events:?}");
    // The launch queued a STARTED transition for the back-channel.
    let mut started = 0;
    engine.clip_sequencer.borrow_mut().take_changes(&mut |uuid, change| {
        if uuid == &CLIP && change == engine_env::clip_sequencer::Change::Started {
            started += 1;
        }
    });
    assert_eq!(started, 1, "exactly one started notification");
}

#[test]
fn live_note_signal_reaches_the_leaf_sequencer() {
    let mut engine = engine_with_devices();
    engine.graph = unit_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    // A raw note-on routes to the unit's sequencer and emits at the next block, transport STOPPED.
    super::note_signal_to_unit(&unit, super::NoteSignal::On {pitch: 60, velocity: 0.9});
    let sequencer = leaf_sequencer(&unit);
    let stopped = engine_env::block_flags::BlockFlags::create(false, false, false, false);
    let mut events: Vec<engine_env::event::Event> = Vec::new();
    sequencer.borrow_mut().process_notes(0.0, 5.0, stopped, &mut |event| events.push(event));
    assert_eq!(events.len(), 1);
    assert!(matches!(events[0], engine_env::event::Event::NoteStart {pitch: 60, ..}));
    // The note-off releases it in the following block.
    super::note_signal_to_unit(&unit, super::NoteSignal::Off {pitch: 60});
    events.clear();
    sequencer.borrow_mut().process_notes(5.0, 10.0, stopped, &mut |event| events.push(event));
    assert_eq!(events.len(), 1);
    assert!(matches!(events[0], engine_env::event::Event::NoteComplete {pitch: 60, ..}));
}

// ---- MIDI-output unit (engine-side instrument, TS MIDIOutputDeviceProcessor) ----
const MIDI_DEV: Uuid = [30u8; 16];
const MIDI_TARGET: Uuid = [31u8; 16];
const MIDI_ROOT: Uuid = [32u8; 16];
const MIDI_PARAM: Uuid = [33u8; 16];

fn midi_out_graph() -> BoxGraph {
    BoxGraph::from_boxes(vec![
        graph_box(MIDI_ROOT, "RootBox", &[(35, FieldValue::Hook)]),
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(MIDI_DEV, "MIDIOutputDeviceBox", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY])))),
            (super::MIDI_OUT_CHANNEL_KEY, FieldValue::Int32(2)),
            (super::MIDI_OUT_PARAMETERS_KEY, FieldValue::Hook),
            (super::MIDI_OUT_DEVICE_KEY, FieldValue::Pointer(Some(Address::of(MIDI_TARGET, vec![2]))))
        ]),
        graph_box(MIDI_TARGET, "MIDIOutputBox", &[
            (1, FieldValue::Pointer(Some(Address::of(MIDI_ROOT, vec![35])))),
            (2, FieldValue::Hook),
            (3, FieldValue::String("unit-test-device".to_string())),
            (5, FieldValue::Int32(10)),
            (6, FieldValue::Boolean(true))
        ]),
        graph_box(MIDI_PARAM, "MIDIOutputParameterBox", &[
            (1, FieldValue::Pointer(Some(Address::of(MIDI_DEV, vec![super::MIDI_OUT_PARAMETERS_KEY])))),
            (super::MIDI_OUT_PARAM_CONTROLLER_KEY, FieldValue::Int32(74)),
            (super::MIDI_OUT_PARAM_VALUE_KEY, FieldValue::Float32(0.5))
        ])
    ])
}

fn note_bit(unit: &AudioUnitBinding, pitch: i32) -> bool {
    let values = unit.note_bits.borrow();
    (values[(pitch >> 5) as usize].to_bits() & (1u32 << (pitch & 31))) != 0
}

#[test]
fn a_midi_output_unit_wires_emits_timed_midi_and_lights_its_note_bits() {
    let mut engine = engine_with_devices();
    engine.graph = midi_out_graph();
    engine.observe_midi_outputs(); // registers the MIDIOutputBox target (catch-up + sync)
    assert_eq!(engine.midi_out.borrow().device_id(0), Some("unit-test-device"));
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert!(matches!(unit.wired, Some(Wired::MidiOut(_))), "an unregistered box type no longer tears the unit down");
    // The build's readAllParameters mirror: ONE initial CC (controller 74, round(0.5 * 127) = 64) at the delay of 10 ms.
    {
        let midi = engine.midi_out.borrow();
        assert_eq!(midi.queued().len(), 1);
        let cc = &midi.queued()[0];
        assert_eq!((cc.status, cc.data1, cc.data2, cc.time_ms), (0xB2, 74, 64, 10.0));
    }
    engine.midi_out.borrow_mut().drain_queue(|_| {});
    // A live note-on becomes a timed note-on record AND sets the unit's note-indicator bit.
    super::note_signal_to_unit(&unit, super::NoteSignal::On {pitch: 60, velocity: 0.9});
    let stopped = abi::BlockFlags::create(false, false, false, false);
    let blocks = [abi::Block {index: 0, flags: stopped, p0: 0.0, p1: 5.0, anchor: 0.0, anchor_frame: 0, s0: 0, s1: 128, bpm: 120.0}];
    engine.context.process(&engine_env::process_info::ProcessInfo {blocks: &blocks});
    {
        let midi = engine.midi_out.borrow();
        assert_eq!(midi.queued().len(), 1);
        let note_on = &midi.queued()[0];
        assert_eq!(note_on.device, 0);
        // channel 2, pitch 60, Math.round(0.9 * 127) = 114; time = (0/sr + 0s) * 1000 + delay 10 = 10 ms.
        assert_eq!((note_on.status, note_on.data1, note_on.data2, note_on.len), (0x92, 60, 114, 3));
        assert_eq!(note_on.time_ms, 10.0);
    }
    assert!(note_bit(&unit, 60), "the pulled note-on lights the unit's note indicator");
    engine.midi_out.borrow_mut().drain_queue(|_| {});
    // The note-off releases the bit and emits the note-off record.
    super::note_signal_to_unit(&unit, super::NoteSignal::Off {pitch: 60});
    let blocks = [abi::Block {index: 0, flags: stopped, p0: 5.0, p1: 10.0, anchor: 5.0, anchor_frame: 0, s0: 0, s1: 128, bpm: 120.0}];
    engine.context.process(&engine_env::process_info::ProcessInfo {blocks: &blocks});
    {
        let midi = engine.midi_out.borrow();
        assert_eq!(midi.queued().len(), 1);
        let note_off = &midi.queued()[0];
        assert_eq!((note_off.status, note_off.data1, note_off.data2), (0x82, 60, 0));
    }
    assert!(!note_bit(&unit, 60), "the note-off clears the indicator bit");
}

#[test]
fn a_channel_edit_flushes_held_notes_and_a_value_edit_emits_a_cc() {
    let mut engine = engine_with_devices();
    engine.graph = midi_out_graph();
    engine.observe_midi_outputs();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    engine.midi_out.borrow_mut().drain_queue(|_| {}); // drop the initial CC push
    // Hold a note, then edit the channel: the subscription flushes a note-off ON THE OLD channel.
    super::note_signal_to_unit(&unit, super::NoteSignal::On {pitch: 64, velocity: 1.0});
    let stopped = abi::BlockFlags::create(false, false, false, false);
    let blocks = [abi::Block {index: 0, flags: stopped, p0: 0.0, p1: 5.0, anchor: 0.0, anchor_frame: 0, s0: 0, s1: 128, bpm: 120.0}];
    engine.context.process(&engine_env::process_info::ProcessInfo {blocks: &blocks});
    engine.midi_out.borrow_mut().drain_queue(|_| {}); // drop the note-on
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(MIDI_DEV, vec![super::MIDI_OUT_CHANNEL_KEY]),
        old: FieldValue::Int32(2), new: FieldValue::Int32(5)
    }], &engine.registry).expect("edit channel");
    {
        let midi = engine.midi_out.borrow();
        assert_eq!(midi.queued().len(), 1);
        let flushed = &midi.queued()[0];
        assert_eq!((flushed.status, flushed.data1, flushed.time_ms), (0x82, 64, 10.0), "note-off on the OLD channel at the delay");
    }
    engine.midi_out.borrow_mut().drain_queue(|_| {});
    // A plain CC value edit surfaces at the next block, ON THE NEW channel, at the block start plus the delay.
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(MIDI_PARAM, vec![super::MIDI_OUT_PARAM_VALUE_KEY]),
        old: FieldValue::Float32(0.5), new: FieldValue::Float32(1.0)
    }], &engine.registry).expect("edit cc value");
    engine.context.process(&engine_env::process_info::ProcessInfo {blocks: &blocks});
    let midi = engine.midi_out.borrow();
    assert_eq!(midi.queued().len(), 1);
    let cc = &midi.queued()[0];
    assert_eq!((cc.status, cc.data1, cc.data2, cc.time_ms), (0xB5, 74, 127, 10.0));
}

#[test]
fn transport_commands_schedule_start_stop_and_song_position() {
    let mut engine = engine_with_devices();
    engine.graph = midi_out_graph();
    engine.observe_midi_outputs();
    engine.play();
    engine.pause();
    engine.set_position(3840.0);
    crate::midi_output::process_transport_clock(&engine.midi_out, &[], engine.sample_rate);
    let midi = engine.midi_out.borrow();
    let queued = midi.queued();
    assert_eq!(queued.len(), 3);
    assert_eq!((queued[0].status, queued[0].len, queued[0].time_ms), (0xFA, 1, 10.0), "play schedules Start");
    assert_eq!((queued[1].status, queued[1].len), (0xFC, 1), "pause schedules Stop");
    // SongPosition: Math.floor(3840 / 96) = 40 -> lsb 40, msb 0.
    assert_eq!((queued[2].status, queued[2].data1, queued[2].data2, queued[2].len), (0xF2, 40, 0, 3));
}

#[test]
fn reordering_effects_keeps_their_processors() {
    let mut engine = engine_with_devices();
    engine.graph = unit_graph();
    let mut unit = engine.build_unit(UNIT);
    // Connect FX_B (index 1) so the chain is [FX_A(0), FX_B(1)].
    engine.graph.transaction(&[Update::Pointer {
        address: Address::of(FX_B, vec![HOST_KEY]), old: None, new: Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY]))
    }], &engine.registry).expect("connect FX_B");
    engine.reconcile_one(&mut unit);
    let (_, audio_before) = leaf_nodes(&unit);
    assert_eq!(audio_before.len(), 2);
    let (fx_a_node, fx_b_node) = (audio_before[0], audio_before[1]);

    // SWAP the indices (a pure reorder): FX_A -> 1, FX_B -> 0, so the chain becomes [FX_B, FX_A].
    engine.graph.transaction(&[
        Update::Primitive {address: Address::of(FX_A, vec![EFFECT_INDEX_KEY]), old: FieldValue::Int32(0), new: FieldValue::Int32(1)},
        Update::Primitive {address: Address::of(FX_B, vec![EFFECT_INDEX_KEY]), old: FieldValue::Int32(1), new: FieldValue::Int32(0)}
    ], &engine.registry).expect("swap indices");
    assert_eq!(unit.audio.sorted(), vec![FX_B, FX_A], "the chain reordered");

    // A reorder must ONLY rewire edges: both processors keep their identity (no rebuild -> no DSP reset /
    // delay-offset glide). The order of the node list follows the new chain order.
    let sequencer_before = leaf_sequencer(&unit);
    engine.reconcile_one(&mut unit);
    let (_, audio_after) = leaf_nodes(&unit);
    assert_eq!(audio_after, vec![fx_b_node, fx_a_node],
        "reorder keeps the SAME processors, just re-ordered (FX_B then FX_A)");
    // And it must reuse the instrument's note source: recreating it would drop the notes held across blocks
    // (stuck / re-triggered notes while playing).
    assert!(Rc::ptr_eq(&sequencer_before, &leaf_sequencer(&unit)),
        "reorder reuses the instrument's note sequencer (held notes preserved)");
}

// A chain-edit REORDER must never terminate a survivor (a bridge-backed device — NeuralAmp / Werkstatt /
// Apparat / Spielwerk — would otherwise leak its JS-side instance on every reorder); removing a device
// from the chain must terminate it EXACTLY ONCE (never twice, never skipped). `TestEffect` here declares
// a `terminate` export (a nonzero sentinel slot; native builds never call through the table, but
// `device_terminate_count` still counts the attempt, mirroring `call_device_field_changed`'s native probe).
#[test]
fn removing_an_effect_terminates_it_once_and_a_reorder_terminates_none() {
    let mut engine = engine_with_devices();
    engine.devices[1].terminate_index = 777; // the "TestEffect" device type declares `terminate`
    engine.graph = unit_graph();
    let mut unit = engine.build_unit(UNIT);
    // Connect FX_B (index 1) so the chain is [FX_A(0), FX_B(1)].
    engine.graph.transaction(&[Update::Pointer {
        address: Address::of(FX_B, vec![HOST_KEY]), old: None, new: Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY]))
    }], &engine.registry).expect("connect FX_B");
    engine.reconcile_one(&mut unit);
    let before_reorder = crate::device_terminate_count();

    // A pure REORDER (swap indices): both FX_A and FX_B survive, neither is terminated.
    engine.graph.transaction(&[
        Update::Primitive {address: Address::of(FX_A, vec![EFFECT_INDEX_KEY]), old: FieldValue::Int32(0), new: FieldValue::Int32(1)},
        Update::Primitive {address: Address::of(FX_B, vec![EFFECT_INDEX_KEY]), old: FieldValue::Int32(1), new: FieldValue::Int32(0)}
    ], &engine.registry).expect("swap indices");
    engine.reconcile_one(&mut unit);
    assert_eq!(crate::device_terminate_count(), before_reorder, "a chain reorder terminates zero devices");

    // Disconnect FX_A (a genuine removal, the chain becomes [FX_B] only): terminated exactly once.
    engine.graph.transaction(&[Update::Pointer {
        address: Address::of(FX_A, vec![HOST_KEY]), old: Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])), new: None
    }], &engine.registry).expect("disconnect FX_A");
    engine.reconcile_one(&mut unit);
    assert_eq!(crate::device_terminate_count(), before_reorder + 1, "removing FX_A terminates it exactly once");

    // Reconciling again with nothing changed must not re-terminate anything (idempotent).
    engine.reconcile_one(&mut unit);
    assert_eq!(crate::device_terminate_count(), before_reorder + 1, "an unrelated reconcile never re-terminates");
}

#[test]
fn a_disabled_effect_is_bypassed_and_re_enabling_re_wires_it_edge_only() {
    let mut engine = engine_with_devices();
    // Unit: instrument + FX_A (enabled, index 0) + FX_B (DISABLED, index 1).
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))]),
        graph_box(FX_A, "TestEffect", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])))), (EFFECT_INDEX_KEY, FieldValue::Int32(0))
        ]),
        graph_box(FX_B, "TestEffect", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])))), (EFFECT_INDEX_KEY, FieldValue::Int32(1)),
            (DEVICE_ENABLED_KEY, FieldValue::Boolean(false)) // disabled
        ])
    ]);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let (_, audio) = leaf_nodes(&unit);
    assert_eq!(audio.len(), 2, "BOTH effects are built (a disabled effect's processor persists)");
    let (fx_a, fx_b) = (audio[0], audio[1]);
    let edges = leaf_edges(&unit);
    assert!(node_in_path(&edges, fx_a), "FX_A (enabled) is in the signal path");
    assert!(!node_in_path(&edges, fx_b), "FX_B (disabled) is BYPASSED — no edge touches it");

    // Enable FX_B: this must RE-WIRE edges only — the SAME processors, no rebuild, no param push.
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(FX_B, vec![DEVICE_ENABLED_KEY]),
        old: FieldValue::Boolean(false), new: FieldValue::Boolean(true)
    }], &engine.registry).expect("enable FX_B");
    engine.reconcile_one(&mut unit);
    let (_, audio_after) = leaf_nodes(&unit);
    assert_eq!(audio_after, vec![fx_a, fx_b], "same processor instances (edge-only re-wire, no rebuild)");
    assert!(node_in_path(&leaf_edges(&unit), fx_b), "FX_B is now wired into the signal path");
}

#[test]
fn a_parameter_write_in_the_same_transaction_as_an_enabled_toggle_reaches_the_device() {
    // Issue #459: an `enabled` toggle re-wires the chain (unit dirty), which skipped the plain parameter push,
    // so a value written in the SAME transaction stayed in the box but never reached the surviving device.
    use super::{DeviceParams, ParamNode};
    const PATH: u16 = 11;
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY])))), (PATH, FieldValue::Float32(0.5))
        ]),
        graph_box(FX_A, "TestEffect", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])))), (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
            (DEVICE_ENABLED_KEY, FieldValue::Boolean(false))
        ])
    ]);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    // The native stub instrument declares no params, so bind one by hand on the surviving instrument member.
    struct StubSink;
    impl crate::param_automation::ParamSink for StubSink {
        fn set_params(&mut self, _: alloc::vec::Vec<crate::param_automation::ParamHandle>, _: bool) {}
        fn state_ptr(&self) -> u32 { 0 }
    }
    super::params::set_params_signal(Some(super::params::params_invalidate(&unit)));
    let invalidate = super::params::automation_invalidate(&unit);
    let (handles, field_subs, collections, _armed) = engine.observe_params(INSTR, &[alloc::vec![PATH]], &invalidate);
    super::params::set_params_signal(None);
    let reg = stub_device(DEVICE_KIND_INSTRUMENT);
    super::params::refresh_params(&handles, reg, 0, 0.0);
    let last = handles[0].last.clone();
    match unit.wired.as_mut().expect("wired") {
        Wired::Leaf(chain) => chain.instrument.params = Some(DeviceParams {
            device_uuid: INSTR, reg, state_ptr: 0, sink: ParamNode::Audio(Rc::new(RefCell::new(StubSink))),
            paths: alloc::vec![alloc::vec![PATH]], handles, field_subs, collections,
            observe_subs: Vec::new(), pointer_field_subs: Vec::new(), sidechain_paths: Vec::new(), sample_subs: Vec::new(),
            param_hub_sub: None, sample_hub_sub: None, records: None, tables: None, broadcast_slots: Vec::new(), groove_slots: Vec::new()
        }),
        _ => panic!("expected a leaf chain")
    }
    unit.params_dirty.set(false);
    unit.automation_dirty.set(false);
    assert_eq!(last.get(), 0.5, "the initial value is pushed");
    let flip = |engine: &mut Engine, enabled: (bool, bool), value: (f32, f32)| engine.graph.transaction(&[
        Update::Primitive {address: Address::of(FX_A, vec![DEVICE_ENABLED_KEY]), old: FieldValue::Boolean(enabled.0), new: FieldValue::Boolean(enabled.1)},
        Update::Primitive {address: Address::of(INSTR, vec![PATH]), old: FieldValue::Float32(value.0), new: FieldValue::Float32(value.1)}
    ], &engine.registry).expect("flip enabled + write param");
    flip(&mut engine, (false, true), (0.5, 2.5));
    engine.reconcile_one(&mut unit);
    assert!(node_in_path(&leaf_edges(&unit), leaf_nodes(&unit).1[0]), "FX_A is wired in");
    assert_eq!(last.get(), 2.5, "enabling + writing in one transaction pushes the new value");
    flip(&mut engine, (true, false), (2.5, 0.5));
    engine.reconcile_one(&mut unit);
    assert!(!node_in_path(&leaf_edges(&unit), leaf_nodes(&unit).1[0]), "FX_A is bypassed");
    assert_eq!(last.get(), 0.5, "disabling + writing in one transaction pushes the new value");
}

#[test]
fn a_disabled_note_track_contributes_no_regions_and_re_enabling_restores_it() {
    const TRACK: Uuid = [20u8; 16];
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))]),
        graph_box(TRACK, "TrackBox", &[
            (1, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_TRACKS_KEY])))), // tracks -> unit.tracks
            (TRACK_TYPE_KEY, FieldValue::Int32(0)),                                   // a NOTE track
            (TRACK_REGIONS_KEY, FieldValue::Hook),
            (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
        ])
    ]);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert_eq!(unit.track_sets.borrow().len(), 1, "an enabled note track feeds its regions to the sequencer");

    // Disable the track: edge-only — its region collection is dropped from the sequencer's set, nothing rebuilt.
    let toggle = |engine: &mut Engine, from: bool, to: bool| engine.graph.transaction(&[Update::Primitive {
        address: Address::of(TRACK, vec![TRACK_ENABLED_KEY]),
        old: FieldValue::Boolean(from), new: FieldValue::Boolean(to)
    }], &engine.registry).expect("toggle track enabled");
    toggle(&mut engine, true, false);
    engine.reconcile_one(&mut unit);
    assert_eq!(unit.track_sets.borrow().len(), 0, "a disabled note track contributes no regions");

    toggle(&mut engine, false, true);
    engine.reconcile_one(&mut unit);
    assert_eq!(unit.track_sets.borrow().len(), 1, "re-enabling restores the track's regions");
}

#[test]
fn read_audio_region_reads_span_file_gain_and_fades() {
    use super::tracks::{read_audio_region, AUDIO_REGION_FADING_KEY};
    const REGION: Uuid = [50u8; 16];
    const FILE: Uuid = [51u8; 16];
    let mut fading = Fields::new();
    fading.insert(1u16, FieldValue::Float32(120.0)); // fade in (ppqn)
    fading.insert(2u16, FieldValue::Float32(240.0)); // fade out (ppqn)
    fading.insert(3u16, FieldValue::Float32(0.75));  // in slope
    fading.insert(4u16, FieldValue::Float32(0.25));  // out slope
    let graph = BoxGraph::from_boxes(vec![
        graph_box(FILE, "AudioFileBox", &[]),
        graph_box(REGION, "AudioRegionBox", &[
            (2, FieldValue::Pointer(Some(Address::box_of(FILE)))),  // file -> the AudioFileBox
            (10, FieldValue::Int32(1920)),      // position (ppqn)
            (11, FieldValue::Float32(3840.0)),  // duration (ppqn)
            (12, FieldValue::Float32(0.0)),     // loop offset
            (13, FieldValue::Float32(3840.0)),  // loop duration
            (7, FieldValue::Float32(0.5)),      // waveform offset (seconds)
            (14, FieldValue::Boolean(false)),   // mute
            (17, FieldValue::Float32(-6.0)),    // gain (dB)
            (AUDIO_REGION_FADING_KEY, FieldValue::Object(fading))
        ])
    ]);
    let region = read_audio_region(&graph, REGION, &TempoMap::fixed(120.0)).expect("a region with a file resolves");
    assert_eq!(region.position, 1920.0);
    assert_eq!(region.duration, 3840.0);
    assert_eq!(region.loop_duration, 3840.0);
    assert_eq!(region.file, FILE);
    assert_eq!(region.gain_db, -6.0);
    assert!(!region.mute);
    assert_eq!(region.waveform_offset, 0.5);
    assert_eq!(region.fade_in, 120.0);
    assert_eq!(region.fade_out, 240.0);
    assert_eq!(region.fade_in_slope, 0.75);
    assert_eq!(region.fade_out_slope, 0.25);
    // A region with no file pointer is skipped (never played), not a panic.
    let orphan = BoxGraph::from_boxes(vec![graph_box(REGION, "AudioRegionBox", &[(10, FieldValue::Int32(0))])]);
    assert!(read_audio_region(&orphan, REGION, &TempoMap::fixed(120.0)).is_none());
}

#[test]
fn read_audio_region_reads_pitch_stretch_warp_markers_sorted() {
    use super::tracks::read_audio_region;
    const REGION: Uuid = [60u8; 16];
    const FILE: Uuid = [61u8; 16];
    const PITCH: Uuid = [62u8; 16];
    const W0: Uuid = [63u8; 16];
    const W1: Uuid = [64u8; 16];
    let graph = BoxGraph::from_boxes(vec![
        graph_box(FILE, "AudioFileBox", &[]),
        graph_box(PITCH, "AudioPitchStretchBox", &[(1, FieldValue::Hook)]), // warp-markers hub (key 1)
        // out of order on purpose: the reader must sort by position
        graph_box(W1, "WarpMarkerBox", &[(1, FieldValue::Pointer(Some(Address::of(PITCH, vec![1])))), (2, FieldValue::Int32(3840)), (3, FieldValue::Float32(1.0))]),
        graph_box(W0, "WarpMarkerBox", &[(1, FieldValue::Pointer(Some(Address::of(PITCH, vec![1])))), (2, FieldValue::Int32(0)), (3, FieldValue::Float32(0.0))]),
        graph_box(REGION, "AudioRegionBox", &[
            (2, FieldValue::Pointer(Some(Address::box_of(FILE)))), (8, FieldValue::Pointer(Some(Address::box_of(PITCH)))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Float32(3840.0))
        ])
    ]);
    let region = read_audio_region(&graph, REGION, &TempoMap::fixed(120.0)).expect("region with a file");
    assert_eq!(region.warp, vec![(0.0, 0.0), (3840.0, 1.0)], "warp markers read from the play-mode, sorted by ppqn");
    assert!(region.time_stretch.is_none(), "a PitchStretch play-mode is not a TimeStretch config");
    assert!(region.transients.is_empty(), "transients are only read for a time-stretch region");
}

#[test]
fn read_audio_region_reads_time_stretch_config_and_file_transients() {
    use super::tracks::read_audio_region;
    use crate::time_stretch::TransientPlayMode;
    const REGION: Uuid = [70u8; 16];
    const FILE: Uuid = [71u8; 16];
    const STRETCH: Uuid = [72u8; 16];
    const W0: Uuid = [73u8; 16];
    const W1: Uuid = [74u8; 16];
    const T0: Uuid = [75u8; 16];
    const T1: Uuid = [76u8; 16];
    let graph = BoxGraph::from_boxes(vec![
        // the file carries two transient markers (key 10 hub), out of order on purpose -> the reader sorts them
        graph_box(FILE, "AudioFileBox", &[(10, FieldValue::Hook)]),
        graph_box(T1, "TransientMarkerBox", &[(1, FieldValue::Pointer(Some(Address::of(FILE, vec![10])))), (2, FieldValue::Float32(0.5))]),
        graph_box(T0, "TransientMarkerBox", &[(1, FieldValue::Pointer(Some(Address::of(FILE, vec![10])))), (2, FieldValue::Float32(0.0))]),
        // the time-stretch play-mode: warp hub (key 1), transient-play-mode (key 2 = Repeat), playback-rate (key 3)
        graph_box(STRETCH, "AudioTimeStretchBox", &[(1, FieldValue::Hook), (2, FieldValue::Int32(1)), (3, FieldValue::Float32(1.5))]),
        graph_box(W1, "WarpMarkerBox", &[(1, FieldValue::Pointer(Some(Address::of(STRETCH, vec![1])))), (2, FieldValue::Int32(3840)), (3, FieldValue::Float32(1.0))]),
        graph_box(W0, "WarpMarkerBox", &[(1, FieldValue::Pointer(Some(Address::of(STRETCH, vec![1])))), (2, FieldValue::Int32(0)), (3, FieldValue::Float32(0.0))]),
        graph_box(REGION, "AudioRegionBox", &[
            (2, FieldValue::Pointer(Some(Address::box_of(FILE)))), (8, FieldValue::Pointer(Some(Address::box_of(STRETCH)))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Float32(3840.0))
        ])
    ]);
    let region = read_audio_region(&graph, REGION, &TempoMap::fixed(120.0)).expect("region with a file");
    let config = region.time_stretch.expect("a time-stretch play-mode resolves a config");
    assert_eq!(config.warp, vec![(0.0, 0.0), (3840.0, 1.0)], "warp markers sorted by ppqn");
    assert_eq!(config.transient_play_mode, TransientPlayMode::Repeat);
    assert_eq!(config.playback_rate, 1.5);
    assert_eq!(region.transients, vec![0.0, 0.5], "file transients read in seconds, sorted");
    assert!(region.warp.is_empty(), "the PitchStretch warp field stays empty for a time-stretch region");
}

#[test]
fn a_transient_marker_drag_live_updates_a_time_stretch_region() {
    // Editing a transient marker in the studio (issue #114) must reach the running time-stretch sequencer:
    // the markers live on the SOURCE FILE, not the region or play-mode box, so `build_audio_region` gives each
    // marker its own drag monitor. Regression for "moving a transient does nothing until reload".
    use super::tracks::{build_audio_region, unsubscribe_audio_region, AudioTrackContent};
    use value::region::RegionCollection;
    const REGION: Uuid = [80u8; 16];
    const FILE: Uuid = [81u8; 16];
    const STRETCH: Uuid = [82u8; 16];
    const W0: Uuid = [83u8; 16];
    const W1: Uuid = [84u8; 16];
    const T0: Uuid = [85u8; 16];
    const T1: Uuid = [86u8; 16];
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(FILE, "AudioFileBox", &[(10, FieldValue::Hook)]),
        graph_box(T0, "TransientMarkerBox", &[(1, FieldValue::Pointer(Some(Address::of(FILE, vec![10])))), (2, FieldValue::Float32(0.0))]),
        graph_box(T1, "TransientMarkerBox", &[(1, FieldValue::Pointer(Some(Address::of(FILE, vec![10])))), (2, FieldValue::Float32(0.5))]),
        graph_box(STRETCH, "AudioTimeStretchBox", &[(1, FieldValue::Hook), (2, FieldValue::Int32(1)), (3, FieldValue::Float32(1.0))]),
        graph_box(W0, "WarpMarkerBox", &[(1, FieldValue::Pointer(Some(Address::of(STRETCH, vec![1])))), (2, FieldValue::Int32(0)), (3, FieldValue::Float32(0.0))]),
        graph_box(W1, "WarpMarkerBox", &[(1, FieldValue::Pointer(Some(Address::of(STRETCH, vec![1])))), (2, FieldValue::Int32(3840)), (3, FieldValue::Float32(1.0))]),
        graph_box(REGION, "AudioRegionBox", &[
            (2, FieldValue::Pointer(Some(Address::box_of(FILE)))), (8, FieldValue::Pointer(Some(Address::box_of(STRETCH)))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Float32(3840.0))
        ])
    ]);
    let content: super::tracks::SharedAudioTrack = Rc::new(RefCell::new(AudioTrackContent {
        uuid: [88u8; 16], regions: RegionCollection::new(), clips: Vec::new()
    }));
    let tempo_map = Rc::new(RefCell::new(TempoMap::fixed(120.0)));
    let mark = super::DirtyMark {units: Rc::new(RefCell::new(Vec::new())), unit: [88u8; 16]};
    let region_changes = Rc::new(RefCell::new(super::Members::default()));
    let binding = build_audio_region(&mut engine.graph, &content, REGION, &tempo_map, &mark, &region_changes)
        .expect("a time-stretch region builds");
    assert_eq!(content.borrow().regions.iter().next().expect("one region").transients, vec![0.0, 0.5],
        "transients read at build");
    // DRAG T1 0.5 -> 0.8: the per-marker monitor re-reads the region's transients live.
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(T1, vec![2]),
        old: FieldValue::Float32(0.5), new: FieldValue::Float32(0.75)
    }], &engine.registry).expect("drag transient marker");
    assert_eq!(content.borrow().regions.iter().next().expect("one region").transients, vec![0.0, 0.75],
        "a transient DRAG live-updates the region's transient positions (kept sorted)");
    unsubscribe_audio_region(&mut engine.graph, binding);
}

#[test]
fn switching_play_mode_live_rebinds_so_new_box_field_edits_take_effect() {
    // Bug: after switching a region TO time-stretch, changing Once/Repeat/Pingpong (or transpose/rate) did nothing
    // until save+reopen — `playmode_sub` was bound once to the play-mode target present AT BUILD (here: none, the
    // region starts native) and never re-resolved when the pointer was repointed to the new box. The pointer
    // monitor must queue a region rebuild on repoint so the new box's subsequent field edits are seen live.
    use super::tracks::{build_audio_region, unsubscribe_audio_region, AudioTrackContent, AUDIO_REGION_PLAYMODE_KEY};
    use crate::time_stretch::TransientPlayMode;
    use value::region::RegionCollection;
    const REGION: Uuid = [90u8; 16];
    const FILE: Uuid = [91u8; 16];
    const STRETCH: Uuid = [92u8; 16];
    const W0: Uuid = [93u8; 16];
    const W1: Uuid = [94u8; 16];
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(FILE, "AudioFileBox", &[(10, FieldValue::Hook)]),
        // A time-stretch play-mode box exists (mode 1 = Repeat) but the region starts NATIVE (playMode = None).
        graph_box(STRETCH, "AudioTimeStretchBox", &[(1, FieldValue::Hook), (2, FieldValue::Int32(1)), (3, FieldValue::Float32(1.0))]),
        graph_box(W0, "WarpMarkerBox", &[(1, FieldValue::Pointer(Some(Address::of(STRETCH, vec![1])))), (2, FieldValue::Int32(0)), (3, FieldValue::Float32(0.0))]),
        graph_box(W1, "WarpMarkerBox", &[(1, FieldValue::Pointer(Some(Address::of(STRETCH, vec![1])))), (2, FieldValue::Int32(3840)), (3, FieldValue::Float32(1.0))]),
        graph_box(REGION, "AudioRegionBox", &[
            (2, FieldValue::Pointer(Some(Address::box_of(FILE)))),
            (AUDIO_REGION_PLAYMODE_KEY, FieldValue::Pointer(None)),
            (10, FieldValue::Int32(0)), (11, FieldValue::Float32(3840.0))
        ])
    ]);
    let content: super::tracks::SharedAudioTrack = Rc::new(RefCell::new(AudioTrackContent {
        uuid: [99u8; 16], regions: RegionCollection::new(), clips: Vec::new()
    }));
    let tempo_map = Rc::new(RefCell::new(TempoMap::fixed(120.0)));
    let mark = super::DirtyMark {units: Rc::new(RefCell::new(Vec::new())), unit: [99u8; 16]};
    let region_changes = Rc::new(RefCell::new(super::Members::default()));
    let binding = build_audio_region(&mut engine.graph, &content, REGION, &tempo_map, &mark, &region_changes)
        .expect("native region builds");
    assert!(content.borrow().regions.iter().next().expect("one region").time_stretch.is_none(), "starts native");
    // SWITCH to time-stretch: repoint the region's play-mode pointer to the new box.
    engine.graph.transaction(&[Update::Pointer {
        address: Address::of(REGION, vec![AUDIO_REGION_PLAYMODE_KEY]),
        old: None, new: Some(Address::box_of(STRETCH))
    }], &engine.registry).expect("switch to time-stretch");
    assert!(region_changes.borrow().removed.contains(&REGION) && region_changes.borrow().added.contains(&REGION),
        "repointing the play-mode pointer queues a full region rebuild (else the new box's subs never bind)");
    // Play out the queued rebuild the way reconcile_audio_regions would: drop the stale binding, rebuild fresh.
    content.borrow_mut().regions.retain(|region| region.region_uuid != REGION);
    unsubscribe_audio_region(&mut engine.graph, binding);
    region_changes.borrow_mut().removed.clear();
    region_changes.borrow_mut().added.clear();
    let binding = build_audio_region(&mut engine.graph, &content, REGION, &tempo_map, &mark, &region_changes)
        .expect("rebuilt time-stretch region");
    assert_eq!(content.borrow().regions.iter().next().expect("one region").time_stretch.as_ref()
        .expect("now time-stretch").transient_play_mode, TransientPlayMode::Repeat, "rebuilt region reads the new box");
    // THE FIX: editing Once/Repeat/Pingpong on the now-bound box must re-read the region live (Repeat -> Once).
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(STRETCH, vec![2]),
        old: FieldValue::Int32(1), new: FieldValue::Int32(0)
    }], &engine.registry).expect("change transient play-mode");
    assert_eq!(content.borrow().regions.iter().next().expect("one region").time_stretch.as_ref()
        .expect("still time-stretch").transient_play_mode, TransientPlayMode::Once,
        "a transient-play-mode edit updates the region live after a live play-mode switch");
    unsubscribe_audio_region(&mut engine.graph, binding);
}

#[test]
fn read_audio_region_converts_seconds_time_base_to_ppqn() {
    // A no-stretch (NoWarp) region uses the SECONDS time-base: duration / loop-duration are in seconds and
    // MUST be converted to ppqn, else the region reads as a few pulses and plays nothing (the bug).
    use super::tracks::read_audio_region;
    const REGION: Uuid = [65u8; 16];
    const FILE: Uuid = [66u8; 16];
    let graph = BoxGraph::from_boxes(vec![
        graph_box(FILE, "AudioFileBox", &[]),
        graph_box(REGION, "AudioRegionBox", &[
            (2, FieldValue::Pointer(Some(Address::box_of(FILE)))),
            (4, FieldValue::String("seconds".to_string())),                 // Seconds time-base
            (10, FieldValue::Int32(0)), (11, FieldValue::Float32(2.0)), (13, FieldValue::Float32(2.0)) // 2 seconds
        ])
    ]);
    let region = read_audio_region(&graph, REGION, &TempoMap::fixed(120.0)).expect("region with a file");
    assert_eq!(region.duration, 3840.0, "2 s at 120 bpm -> 3840 ppqn (one bar)");
    assert_eq!(region.loop_duration, 3840.0);
    assert_eq!(region.position, 0.0, "position is always ppqn, never converted");
}

#[test]
fn a_tempo_change_resizes_seconds_based_regions_and_clips_live() {
    // Bug: a no-stretch (seconds time-base) region's ppqn span was converted ONCE at bind. Changing the project
    // bpm (or a tempo-automation event) refreshed the tempo map (read offset) but never re-read the region, so
    // at a faster tempo the cached (too short) span stopped playback early — until any region field edit
    // (e.g. waveform offset) re-read it. The engine now re-sizes every seconds-based span after a transaction
    // that changed the tempo: an automation event edit, the bpm field, or the automation on/off toggle.
    use bindings::value_collection::ValueCollection;
    const TIMELINE: Uuid = [60u8; 16];
    const REGION: Uuid = [61u8; 16];
    const CLIP: Uuid = [62u8; 16];
    const FILE: Uuid = [63u8; 16];
    const TRACK: Uuid = [64u8; 16];
    const TEMPO_COLLECTION: Uuid = [65u8; 16];
    const TEMPO_EVENT: Uuid = [66u8; 16];
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(TIMELINE, "TimelineBox", &[(31, FieldValue::Float32(120.0))]),
        graph_box(TEMPO_COLLECTION, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(TEMPO_EVENT, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TEMPO_COLLECTION, vec![1])))),
            (10, FieldValue::Int32(0)), (13, FieldValue::Float32(120.0)) // a constant 120 bpm automation
        ]),
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(TRACK, "TrackBox", &[
            (1, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_TRACKS_KEY])))),
            (TRACK_TYPE_KEY, FieldValue::Int32(TRACK_TYPE_AUDIO)), (TRACK_REGIONS_KEY, FieldValue::Hook),
            (super::TRACK_CLIPS_KEY, FieldValue::Hook), (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(FILE, "AudioFileBox", &[]),
        graph_box(REGION, "AudioRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TRACK, vec![TRACK_REGIONS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::box_of(FILE)))),
            (4, FieldValue::String("seconds".to_string())),
            (10, FieldValue::Int32(0)), (11, FieldValue::Float32(2.0)), (13, FieldValue::Float32(2.0))
        ]),
        graph_box(CLIP, "AudioClipBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TRACK, vec![super::TRACK_CLIPS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::box_of(FILE)))),
            (21, FieldValue::String("seconds".to_string())),
            (10, FieldValue::Float32(2.0))
        ])
    ]);
    // The slice of `bind` this needs: the bpm control + the tempo collection, then the map + stamp primed.
    let bpm = engine.controls.clone();
    engine.graph.catchup_and_subscribe(Address::of(TIMELINE, vec![31]), move |value| {
        if let Some(value) = value.as_float32() { bpm.bpm.set(value) }
    });
    engine.tempo = Some(ValueCollection::observe(&mut engine.graph, TEMPO_COLLECTION));
    engine.refresh_tempo_map();
    engine.tempo_stamp = engine.tempo_stamp_now();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    engine.audio_units.push(unit);
    // The grid-walk integration under a curve lands within float noise of the exact span, so compare rounded.
    let spans = |engine: &Engine| {
        let sets = engine.audio_units[0].audio_track_sets.borrow();
        let content = sets[0].borrow();
        let region = content.regions.iter().next().expect("one region");
        (region.duration.round(), region.loop_duration.round(), content.clips[0].region.loop_duration.round())
    };
    assert_eq!(spans(&engine), (3840.0, 3840.0, 3840.0), "2 s at 120 bpm");
    // A tempo-automation event edit: 120 -> 140 bpm.
    engine.transact(&[Update::Primitive {
        address: Address::of(TEMPO_EVENT, vec![13]),
        old: FieldValue::Float32(120.0), new: FieldValue::Float32(140.0)
    }]).expect("edit tempo event");
    assert_eq!(spans(&engine), (4480.0, 4480.0, 4480.0), "2 s at 140 bpm -> 4480 ppqn: an automation edit re-sizes region + clip");
    // Automation OFF falls back to the bpm field (still 120).
    engine.controls.tempo_automation_enabled.set(false);
    engine.transact(&[]).expect("empty transaction");
    assert_eq!(spans(&engine), (3840.0, 3840.0, 3840.0), "automation off -> the nominal bpm sizes the spans again");
    // The bpm field: 120 -> 150.
    engine.transact(&[Update::Primitive {
        address: Address::of(TIMELINE, vec![31]),
        old: FieldValue::Float32(120.0), new: FieldValue::Float32(150.0)
    }]).expect("change bpm");
    assert_eq!(spans(&engine), (4800.0, 4800.0, 4800.0), "2 s at 150 bpm -> 4800 ppqn: the bpm change re-sizes region + clip");
}

#[test]
fn an_audio_track_feeds_its_regions_to_the_audio_player_set() {
    const TRACK: Uuid = [52u8; 16];
    const REGION: Uuid = [53u8; 16];
    const FILE: Uuid = [54u8; 16];
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(TRACK, "TrackBox", &[
            (1, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_TRACKS_KEY])))), // tracks -> unit.tracks
            (TRACK_TYPE_KEY, FieldValue::Int32(TRACK_TYPE_AUDIO)),                    // an AUDIO track
            (TRACK_REGIONS_KEY, FieldValue::Hook), (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(FILE, "AudioFileBox", &[]),
        graph_box(REGION, "AudioRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TRACK, vec![TRACK_REGIONS_KEY])))), // regions -> track.regions
            (2, FieldValue::Pointer(Some(Address::box_of(FILE)))),                       // file
            (10, FieldValue::Int32(0)), (11, FieldValue::Float32(3840.0)), (13, FieldValue::Float32(3840.0))
        ])
    ]);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let sets = unit.audio_track_sets.borrow();
    assert_eq!(sets.len(), 1, "the enabled audio track feeds one region collection to the player");
    assert_eq!(sets[0].borrow().regions.len(), 1, "with its one audio region");
    // It must NOT leak into the NOTE set (an audio track is not a note track).
    assert_eq!(unit.track_sets.borrow().len(), 0, "an audio track is not in the note-track set");
}

#[test]
fn a_tape_instrument_unit_builds_the_audio_region_player() {
    const TAPE: Uuid = [55u8; 16];
    const TRACK: Uuid = [56u8; 16];
    const REGION: Uuid = [57u8; 16];
    const FILE: Uuid = [58u8; 16];
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(TAPE, "TapeDeviceBox", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))]),
        graph_box(TRACK, "TrackBox", &[
            (1, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_TRACKS_KEY])))),
            (TRACK_TYPE_KEY, FieldValue::Int32(TRACK_TYPE_AUDIO)), (TRACK_REGIONS_KEY, FieldValue::Hook),
            (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(FILE, "AudioFileBox", &[]),
        graph_box(REGION, "AudioRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TRACK, vec![TRACK_REGIONS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::box_of(FILE)))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Float32(3840.0)), (13, FieldValue::Float32(3840.0))
        ])
    ]);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert!(matches!(unit.wired, Some(Wired::Tape(_))), "a TapeDeviceBox instrument builds the audio-region player -> strip -> master");
    assert_eq!(unit.audio_track_sets.borrow()[0].borrow().regions.len(), 1, "the player reads the unit's audio region");
}

#[test]
fn an_armed_tape_meters_and_carries_the_monitored_live_input() {
    // The armed tape sums its staged live input into its own output: the tape device meters it (a peak
    // shows) and a side-chain tapping the tape device (e.g. a vocoder modulator) receives it. Regression
    // for "monitoring with effects gives the tape device no signal / no peak".
    use crate::monitor::MonitorEntry;
    const TAPE: Uuid = [55u8; 16];
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(TAPE, "TapeDeviceBox", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))]),
    ]);
    let quantum = engine_env::RENDER_QUANTUM;
    {
        let staging = unsafe { crate::MONITOR_INPUT.get() };
        for sample in staging.iter_mut() {*sample = 0.0;}
        for index in 0..quantum {
            staging[index] = 0.5;
            staging[quantum + index] = 0.5;
        }
    }
    engine.monitoring_map = alloc::vec![MonitorEntry {uuid: UNIT, left: 0, right: 1}];
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    engine.context.process(&engine_env::process_info::ProcessInfo {blocks: &[]});
    match unit.wired.as_ref().expect("wired") {
        Wired::Tape(tape) => {
            let output = tape.player.borrow().audio_output();
            assert!((0..quantum).all(|index| (output.borrow().left[index] - 0.5).abs() < 1e-6),
                "the tape device output (its side-chain tap) carries the monitored live input");
            assert!(tape.player.borrow().meter_slot().borrow()[0] > 0.0,
                "the tape device meters the monitored live input (peak L)");
        }
        _ => panic!("expected a tape unit")
    }
}

#[test]
fn arming_a_tape_drops_the_old_player_so_its_meter_re_registers() {
    // Regression for "the tape device meter freezes when arming + monitoring": setting the monitoring map
    // rewires the unit; the rebuild must DROP the old player so its (now stale) meter slot dies and the fresh
    // meter registers instead of being dedup-skipped. The old player leaked through its unsubscribed `enabled`
    // observer's captured Rc, so the UI kept reading the old, no-longer-processed slot — frozen.
    use crate::monitor::MonitorEntry;
    use alloc::rc::Weak;
    const TAPE: Uuid = [55u8; 16];
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(TAPE, "TapeDeviceBox", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))]),
    ]);
    engine.unit_changes.borrow_mut().added.push(UNIT);
    engine.reconcile_units();
    let old_player: Weak<_> = match engine.audio_units.iter().find(|u| u.unit == UNIT)
        .and_then(|u| u.wired.as_ref()).expect("wired") {
        Wired::Tape(tape) => alloc::rc::Rc::downgrade(&tape.player),
        _ => panic!("expected a tape unit")
    };
    engine.set_monitoring_map(alloc::vec![MonitorEntry {uuid: UNIT, left: 0, right: 1}]); // arm+monitor -> rewire
    engine.broadcasts.sweep();
    assert!(old_player.upgrade().is_none(),
        "arming rewires the tape and drops the old player (its enabled observer is unsubscribed)");
    let alive_meters = (0..engine.broadcasts.len()).filter(|index| {
        let entry = engine.broadcasts.entry(*index).expect("entry");
        entry.uuid == TAPE && entry.keys.is_empty()
            && entry.package_type == crate::broadcast::PACKAGE_FLOAT_ARRAY && entry.alive()
    }).count();
    assert_eq!(alive_meters, 1, "exactly one alive tape-device meter after arming (the fresh one, not the frozen old)");
}

#[test]
fn effects_monitoring_keeps_the_unit_out_of_the_main_mix_and_its_sends() {
    // #528: an EFFECTS-monitored unit returns through the monitor output only (plans/done/advanced-monitoring.md,
    // TS AudioDeviceChain skipped the output bus and the aux sends while monitoring). It must neither sum into
    // its output bus nor feed its aux sends, and both come back when monitoring ends.
    use crate::monitor::MonitorEntry;
    const SEND: Uuid = [56u8; 16];
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook), (UNIT_INPUT_KEY, FieldValue::Hook),
            (UNIT_AUDIO_KEY, FieldValue::Hook), (super::UNIT_AUX_SENDS_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))]),
        graph_box(SEND, "AuxSendBox", &[
            (1, FieldValue::Pointer(Some(Address::of(UNIT, vec![super::UNIT_AUX_SENDS_KEY])))),
            (super::SEND_TARGET_KEY, FieldValue::Pointer(None)),
            (3, FieldValue::Int32(0)),
            (super::SEND_ROUTING_KEY, FieldValue::Int32(super::SEND_ROUTING_POST)),
            (super::SEND_GAIN_KEY, FieldValue::Float32(0.0)),
            (super::SEND_PAN_KEY, FieldValue::Float32(0.0))
        ])
    ]);
    engine.unit_changes.borrow_mut().added.push(UNIT);
    engine.reconcile_units();
    let routing = |engine: &Engine| {
        let unit = engine.audio_units.iter().find(|unit| unit.unit == UNIT).expect("unit");
        (unit.routed.is_some(), unit.sends.iter().map(|send| send.source.is_some()).collect::<Vec<_>>())
    };
    assert_eq!(routing(&engine), (true, vec![true]), "unmonitored: routed to the master and feeding its send");
    engine.set_monitoring_map(alloc::vec![MonitorEntry {uuid: UNIT, left: 0, right: 1}]);
    assert_eq!(routing(&engine), (false, vec![false]), "monitored with effects: no output bus, no aux send");
    engine.set_monitoring_map(alloc::vec![]);
    assert_eq!(routing(&engine), (true, vec![true]), "monitoring ends: output and send come back");
    engine.set_monitoring_map(alloc::vec![MonitorEntry {uuid: UNIT, left: -1, right: -1}]);
    assert_eq!(routing(&engine), (true, vec![true]), "an entry without a valid channel returns nothing, so the unit stays in the mix");
    engine.set_monitoring_map(alloc::vec![MonitorEntry {uuid: UNIT, left: 0, right: 1}]);
    engine.set_frozen_audio(UNIT, Rc::new(crate::frozen::FrozenData {frames: vec![0.0; 2], frame_count: 1, sample_rate: 48_000.0}));
    assert_eq!(routing(&engine), (true, vec![true]), "a frozen unit keeps its routes while monitored (TS)");
}

#[test]
fn aux_sends_follow_their_index_field() {
    // An AuxSendBox stores its position in `index` (3); field 2 is its `target-bus` pointer.
    const SEND_A: Uuid = [57u8; 16];
    const SEND_B: Uuid = [58u8; 16];
    let send = |uuid: Uuid, index: i32| graph_box(uuid, "AuxSendBox", &[
        (1, FieldValue::Pointer(Some(Address::of(UNIT, vec![super::UNIT_AUX_SENDS_KEY])))),
        (super::SEND_TARGET_KEY, FieldValue::Pointer(None)),
        (super::SEND_INDEX_KEY, FieldValue::Int32(index)),
        (super::SEND_GAIN_KEY, FieldValue::Float32(0.0)),
        (super::SEND_PAN_KEY, FieldValue::Float32(0.0))
    ]);
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook), (UNIT_INPUT_KEY, FieldValue::Hook),
            (UNIT_AUDIO_KEY, FieldValue::Hook), (super::UNIT_AUX_SENDS_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))]),
        send(SEND_A, 1),
        send(SEND_B, 0)
    ]);
    let unit = engine.build_unit(UNIT);
    assert_eq!(unit.aux_sends.sorted(), vec![SEND_B, SEND_A], "sends are ordered by their index field");
    engine.graph.transaction(&[
        Update::Primitive {address: Address::of(SEND_A, vec![super::SEND_INDEX_KEY]), old: FieldValue::Int32(1), new: FieldValue::Int32(0)},
        Update::Primitive {address: Address::of(SEND_B, vec![super::SEND_INDEX_KEY]), old: FieldValue::Int32(0), new: FieldValue::Int32(1)}
    ], &engine.registry).expect("reorder");
    assert_eq!(unit.aux_sends.sorted(), vec![SEND_A, SEND_B], "a reorder follows the index field");
    engine.teardown_unit(unit);
}

#[test]
fn effects_monitoring_detaches_the_units_audio_sinks() {
    use crate::monitor::MonitorEntry;
    let mut engine = sink_leaf_engine(Some(bus_input()));
    assert_eq!(sinks_of(&mut engine, SINK_UNIT).iter().map(|(_, bus)| *bus).collect::<Vec<_>>(), vec![Some(SINK_BUS_BOX)]);
    engine.set_monitoring_map(alloc::vec![MonitorEntry {uuid: SINK_UNIT, left: 0, right: 1}]);
    assert_eq!(sinks_of(&mut engine, SINK_UNIT).iter().map(|(_, bus)| *bus).collect::<Vec<_>>(), vec![None],
        "a monitored unit's sink does not feed its bus (#528)");
    engine.set_monitoring_map(alloc::vec![]);
    assert_eq!(sinks_of(&mut engine, SINK_UNIT).iter().map(|(_, bus)| *bus).collect::<Vec<_>>(), vec![Some(SINK_BUS_BOX)],
        "monitoring ends: the sink feeds its bus again");
}

// ---- Composite per-child lifecycle ----
// A composite (Playfield) unit: adding a child slot must KEEP the existing slots' processors. Same
// identity-by-NodeId proof as the leaf case, one level down.
use crate::CompositeSpec;

const COMPOSITE: Uuid = [30u8; 16];
const CHILD_A: Uuid = [31u8; 16];
const CHILD_B: Uuid = [32u8; 16];
const CHILDREN_FIELD: u16 = 30; // the composite's child-slot host hub
const CHILD_ENABLED_KEY: u16 = 22; // a child's `enabled` field (Playfield's slot key; the test mirrors it)

// A unit whose instrument is a composite hosting direct-instrument children (no choke, no routing). CHILD_A
// is connected; CHILD_B exists but joins later. The children are `TestInstrument` voices.
fn composite_graph() -> BoxGraph {
    BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook), (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(COMPOSITE, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY])))),
            (CHILDREN_FIELD, FieldValue::Hook)
        ]),
        graph_box(CHILD_A, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD])))),
            (CHILD_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(CHILD_B, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(None)),
            (CHILD_ENABLED_KEY, FieldValue::Boolean(true))
        ])
    ])
}

fn child_instrument_node(unit: &AudioUnitBinding, child: Uuid) -> Option<NodeId> {
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Composite(composite) => composite.binding.child_instrument_node(child),
        _ => panic!("expected a composite chain")
    }
}

fn child_audio_members(unit: &AudioUnitBinding, child: Uuid) -> Option<usize> {
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Composite(composite) => composite.binding.child_audio_member_count(child),
        _ => panic!("expected a composite chain")
    }
}
fn child_wired_audio(unit: &AudioUnitBinding, child: Uuid) -> Option<usize> {
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Composite(composite) => composite.binding.child_wired_audio_count(child),
        _ => panic!("expected a composite chain")
    }
}

// How many child outputs the composite's summing bus currently mixes (a removed child must leave the sum,
// else its stale buffer keeps sounding).
fn composite_sum_sources(unit: &AudioUnitBinding) -> usize {
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Composite(composite) => composite.binding.sum.borrow().audio_source_count(),
        _ => panic!("expected a composite chain")
    }
}

fn composite_engine() -> Engine {
    let mut engine = engine_with_devices(); // TestInstrument + TestEffect device table
    engine.composites = vec![CompositeSpec {
        box_type: "TestComposite".to_string(), children_field: CHILDREN_FIELD, index_key: 0, exclude_key: 0,
        cell_instrument_field: 0, cell_midi_field: 0, cell_audio_field: 0, // direct instruments, no choke
        child_enabled_key: CHILD_ENABLED_KEY, child_mute_key: 0, child_solo_key: 0, child_volume_key: 0, child_pan_key: 0, cell_key_key: 0
    }];
    engine
}

#[test]
fn a_cell_composite_builds_its_hosted_instrument_and_keeps_it_across_reconcile() {
    // A CELL composite (InstrumentCompositeBox path): children are generic wrappers that HOST one instrument at a
    // fixed field. Exercises the `ChildBody::Cell` build + survive + teardown path (otherwise untested).
    const CELL: Uuid = [40u8; 16];
    const CELL_INSTRUMENT_FIELD: u16 = 50;
    let mut engine = engine_with_devices();
    engine.composites = vec![CompositeSpec {
        box_type: "TestComposite".to_string(), children_field: CHILDREN_FIELD, index_key: 0, exclude_key: 0,
        cell_instrument_field: CELL_INSTRUMENT_FIELD, cell_midi_field: 0, cell_audio_field: 0,
        child_enabled_key: 0, child_mute_key: 0, child_solo_key: 0, child_volume_key: 0, child_pan_key: 0, cell_key_key: 0
    }];
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(COMPOSITE, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY])))), (CHILDREN_FIELD, FieldValue::Hook)
        ]),
        graph_box(CELL, "TestCell", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD])))), (CELL_INSTRUMENT_FIELD, FieldValue::Hook)
        ]),
        graph_box(CHILD_A, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(CELL, vec![CELL_INSTRUMENT_FIELD]))))
        ])
    ]);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert_eq!(composite_sum_sources(&unit), 1, "the cell's hosted instrument feeds the sum");
    let node = child_instrument(&unit, CELL).expect("cell child built");
    engine.reconcile_one(&mut unit);
    assert_eq!(child_instrument(&unit, CELL), Some(node), "the cell child survives an idle reconcile (same processor)");
}

// #415: a composite reconciles its children on EVERY reconcile, and re-binding a surviving child's strip
// automation fires the value catch-up, which re-enqueues the unit through the params signal. Every transaction
// then reconciled every composite (the per-transaction milliseconds that starved the render thread). An idle
// reconcile must leave the unit un-enqueued; the strip binds once and only a real automation change re-binds it.
#[test]
fn an_idle_composite_reconcile_does_not_enqueue_its_unit() {
    const CELL: Uuid = [40u8; 16];
    const CELL_INSTRUMENT_FIELD: u16 = 50;
    const CELL_VOLUME_KEY: u16 = 51;
    const CELL_PAN_KEY: u16 = 52;
    let mut engine = engine_with_devices();
    engine.composites = vec![CompositeSpec {
        box_type: "TestComposite".to_string(), children_field: CHILDREN_FIELD, index_key: 0, exclude_key: 0,
        cell_instrument_field: CELL_INSTRUMENT_FIELD, cell_midi_field: 0, cell_audio_field: 0,
        child_enabled_key: 0, child_mute_key: 0, child_solo_key: 0, child_volume_key: CELL_VOLUME_KEY, child_pan_key: CELL_PAN_KEY, cell_key_key: 0
    }];
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(COMPOSITE, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY])))), (CHILDREN_FIELD, FieldValue::Hook)
        ]),
        graph_box(CELL, "TestCell", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD])))), (CELL_INSTRUMENT_FIELD, FieldValue::Hook),
            (CELL_VOLUME_KEY, FieldValue::Float32(0.0)), (CELL_PAN_KEY, FieldValue::Float32(0.0))
        ]),
        graph_box(CHILD_A, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(CELL, vec![CELL_INSTRUMENT_FIELD]))))
        ])
    ]);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    // The build's own catch-ups may enqueue once; drain that, then an IDLE reconcile must stay quiet.
    engine.reconcile_one(&mut unit);
    engine.dirty_units.borrow_mut().clear();
    let subscriptions = engine.graph.subscription_count();
    engine.reconcile_one(&mut unit);
    assert!(engine.dirty_units.borrow().is_empty(), "an idle composite reconcile re-enqueued its unit");
    assert!(!unit.params_dirty.get(), "an idle composite reconcile flagged the params dirty");
    assert_eq!(engine.graph.subscription_count(), subscriptions, "an idle composite reconcile re-subscribed");
    assert_eq!(composite_sum_sources(&unit), 1, "the cell still feeds the sum");
}

#[test]
fn cell_composite_layers_share_one_clip_advance() {
    // Two layers read the unit's launched clip with DIFFERENT windows (one has its own Zeitgeist). The layers
    // never advance the clip machine, the engine does it once per block, and both hand over at the bar.
    const CELL_A: Uuid = [40u8; 16];
    const CELL_B: Uuid = [41u8; 16];
    const CELL_INSTRUMENT_FIELD: u16 = 50;
    const CLIP: Uuid = [60u8; 16];
    const CLIP_COLLECTION: Uuid = [61u8; 16];
    const CLIP_NOTE: Uuid = [62u8; 16];
    let mut engine = engine_with_devices();
    engine.composites = vec![CompositeSpec {
        box_type: "TestComposite".to_string(), children_field: CHILDREN_FIELD, index_key: 0, exclude_key: 0,
        cell_instrument_field: CELL_INSTRUMENT_FIELD, cell_midi_field: 0, cell_audio_field: 0,
        child_enabled_key: 0, child_mute_key: 0, child_solo_key: 0, child_volume_key: 0, child_pan_key: 0, cell_key_key: 0
    }];
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(COMPOSITE, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY])))), (CHILDREN_FIELD, FieldValue::Hook)
        ]),
        graph_box(CELL_A, "TestCell", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD])))), (CELL_INSTRUMENT_FIELD, FieldValue::Hook)
        ]),
        graph_box(CELL_B, "TestCell", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD])))), (CELL_INSTRUMENT_FIELD, FieldValue::Hook)
        ]),
        graph_box(CHILD_A, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(CELL_A, vec![CELL_INSTRUMENT_FIELD]))))
        ]),
        graph_box(CHILD_B, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(CELL_B, vec![CELL_INSTRUMENT_FIELD]))))
        ]),
        graph_box(TRACK, "TrackBox", &[
            (1, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_TRACKS_KEY])))),
            (TRACK_TYPE_KEY, FieldValue::Int32(1)),
            (TRACK_REGIONS_KEY, FieldValue::Hook),
            (super::TRACK_CLIPS_KEY, FieldValue::Hook),
            (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(CLIP, "NoteClipBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TRACK, vec![super::TRACK_CLIPS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::of(CLIP_COLLECTION, vec![2])))),
            (10, FieldValue::Int32(960))
        ]),
        graph_box(CLIP_COLLECTION, "NoteEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(CLIP_NOTE, "NoteEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(CLIP_COLLECTION, vec![1])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(240)),
            (20, FieldValue::Int32(72)), (21, FieldValue::Float32(0.9)), (24, FieldValue::Float32(0.0))
        ])
    ]);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let mut sources: Vec<engine_env::note_event_instrument::SharedNoteEventSource> = Vec::new();
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Composite(composite) => composite.binding.collect_note_sources(&mut sources),
        _ => panic!("expected a composite chain")
    }
    assert_eq!(sources.len(), 2);
    assert!(unit.shares_clip_read(), "a cell composite's layers read clips shared");
    engine.schedule_clip_play(CLIP);
    engine.audio_units.push(unit);
    let started = |engine: &mut Engine| {
        let mut count = 0;
        engine.clip_sequencer.borrow_mut().take_changes(&mut |uuid, change| {
            if uuid == &CLIP && change == engine_env::clip_sequencer::Change::Started {
                count += 1;
            }
        });
        count
    };
    let flags = engine_env::block_flags::BlockFlags::create(true, false, true, false);
    let block = |p0: f64, p1: f64| engine_env::block::Block {index: 0, flags, p0, p1, anchor: p0, anchor_frame: 0, s0: 0, s1: 128, bpm: 120.0};
    let pull = |source: &engine_env::note_event_instrument::SharedNoteEventSource, from: f64, to: f64| {
        let mut starts: Vec<f64> = Vec::new();
        source.borrow_mut().process_notes(from, to, flags, &mut |event| {
            if let engine_env::event::Event::NoteStart {pitch: 72, position, ..} = event {
                starts.push(position)
            }
        });
        starts
    };
    // A layer pulling on its own never launches the clip.
    assert!(pull(&sources[0], 3800.0, 3830.0).is_empty());
    assert_eq!(started(&mut engine), 0, "a layer read does not transition");
    // The engine advances once for the block, the layers read it with shifted windows.
    engine.advance_shared_clips(&[block(3830.0, 3860.0)]);
    assert_eq!(pull(&sources[0], 3830.0, 3860.0), [3840.0], "the straight layer");
    assert_eq!(pull(&sources[1], 3815.0, 3845.0), [3840.0], "the layer reading behind");
    assert_eq!(started(&mut engine), 1, "exactly one started notification for two layers");
    // A paused (non-transporting) block advances nothing.
    let paused = engine_env::block::Block {index: 0, flags: engine_env::block_flags::BlockFlags::create(false, false, false, false),
        p0: 3860.0, p1: 3890.0, anchor: 3860.0, anchor_frame: 0, s0: 0, s1: 128, bpm: 120.0};
    engine.advance_shared_clips(&[paused]);
    assert!(pull(&sources[0], 4790.0, 4810.0) == [4800.0], "ahead of the cursor the looping clip is predicted");
}

#[test]
fn each_cell_gets_its_own_replica_of_a_unit_level_midi_effect() {
    // A unit-level midi effect (an arp) is STATEFUL: two layers pulling one shared instance over the same
    // window corrupt each other. Every cell folds its OWN replica, bound to the same device box.
    const CELL_A: Uuid = [40u8; 16];
    const CELL_B: Uuid = [41u8; 16];
    const UNIT_FX: Uuid = [42u8; 16];
    const CELL_INSTRUMENT_FIELD: u16 = 50;
    let mut engine = engine_with_devices();
    engine.devices.push(stub_device(abi::DEVICE_KIND_MIDI_EFFECT));
    engine.device_box_types.push(("TestMidiEffect".to_string(), 2));
    engine.composites = vec![CompositeSpec {
        box_type: "TestComposite".to_string(), children_field: CHILDREN_FIELD, index_key: 0, exclude_key: 0,
        cell_instrument_field: CELL_INSTRUMENT_FIELD, cell_midi_field: 0, cell_audio_field: 0,
        child_enabled_key: 0, child_mute_key: 0, child_solo_key: 0, child_volume_key: 0, child_pan_key: 0, cell_key_key: 0
    }];
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(UNIT_FX, "TestMidiEffect", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_MIDI_KEY]))))
        ]),
        graph_box(COMPOSITE, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY])))), (CHILDREN_FIELD, FieldValue::Hook)
        ]),
        graph_box(CELL_A, "TestCell", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD])))), (CELL_INSTRUMENT_FIELD, FieldValue::Hook)
        ]),
        graph_box(CELL_B, "TestCell", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD])))), (CELL_INSTRUMENT_FIELD, FieldValue::Hook)
        ]),
        graph_box(CHILD_A, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(CELL_A, vec![CELL_INSTRUMENT_FIELD]))))
        ]),
        graph_box(CHILD_B, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(CELL_B, vec![CELL_INSTRUMENT_FIELD]))))
        ])
    ]);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let binding = match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Composite(composite) => &composite.binding,
        _ => panic!("expected a composite chain")
    };
    let replica_a = binding.child_midi_replica(CELL_A, UNIT_FX).expect("cell A folds a replica of the unit fx");
    let replica_b = binding.child_midi_replica(CELL_B, UNIT_FX).expect("cell B folds a replica of the unit fx");
    assert_ne!(replica_a, replica_b, "every cell owns its instance (its own device state)");
    let original = binding.unit_midi_state(UNIT_FX).expect("the unit-level member still exists");
    assert!(replica_a != original && replica_b != original, "no cell pulls the shared unit-level instance");
}

#[test]
fn a_leaving_cell_releases_its_midi_replica() {
    // The replica binds the unit-level effect's box a second time. When the cell leaves, every observation
    // of that second bind must go with it, and the surviving cell keeps its own replica.
    const CELL_A: Uuid = [40u8; 16];
    const CELL_B: Uuid = [41u8; 16];
    const UNIT_FX: Uuid = [42u8; 16];
    const CELL_INSTRUMENT_FIELD: u16 = 50;
    let mut engine = engine_with_devices();
    engine.devices.push(stub_device(abi::DEVICE_KIND_MIDI_EFFECT));
    engine.device_box_types.push(("TestMidiEffect".to_string(), 2));
    engine.composites = vec![CompositeSpec {
        box_type: "TestComposite".to_string(), children_field: CHILDREN_FIELD, index_key: 0, exclude_key: 0,
        cell_instrument_field: CELL_INSTRUMENT_FIELD, cell_midi_field: 0, cell_audio_field: 0,
        child_enabled_key: 0, child_mute_key: 0, child_solo_key: 0, child_volume_key: 0, child_pan_key: 0, cell_key_key: 0
    }];
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(UNIT_FX, "TestMidiEffect", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_MIDI_KEY]))))
        ]),
        graph_box(COMPOSITE, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY])))), (CHILDREN_FIELD, FieldValue::Hook)
        ]),
        graph_box(CELL_A, "TestCell", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD])))), (CELL_INSTRUMENT_FIELD, FieldValue::Hook)
        ]),
        graph_box(CELL_B, "TestCell", &[(HOST_KEY, FieldValue::Pointer(None)), (CELL_INSTRUMENT_FIELD, FieldValue::Hook)]),
        graph_box(CHILD_A, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(CELL_A, vec![CELL_INSTRUMENT_FIELD]))))
        ]),
        graph_box(CHILD_B, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(CELL_B, vec![CELL_INSTRUMENT_FIELD]))))
        ])
    ]);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let replica = |unit: &AudioUnitBinding, cell: Uuid| match unit.wired.as_ref().expect("wired") {
        Wired::Composite(composite) => composite.binding.child_midi_replica(cell, UNIT_FX),
        _ => panic!("expected a composite chain")
    };
    let replica_a = replica(&unit, CELL_A).expect("cell A folds a replica");
    let (nodes_one, subs_one) = (engine.context.debug_counts()[0], engine.graph.subscription_count());
    let join = Update::Pointer {address: Address::of(CELL_B, vec![HOST_KEY]), old: None, new: Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD]))};
    engine.graph.transaction(&[join], &engine.registry).expect("cell B joins");
    engine.reconcile_one(&mut unit);
    assert!(replica(&unit, CELL_B).is_some(), "the joiner folds its own replica");
    assert_eq!(replica(&unit, CELL_A), Some(replica_a), "the survivor keeps its replica (same device state)");
    assert!(engine.graph.subscription_count() > subs_one);
    let leave = Update::Pointer {address: Address::of(CELL_B, vec![HOST_KEY]), old: Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD])), new: None};
    engine.graph.transaction(&[leave], &engine.registry).expect("cell B leaves");
    engine.reconcile_one(&mut unit);
    assert_eq!(replica(&unit, CELL_B), None);
    assert_eq!(replica(&unit, CELL_A), Some(replica_a));
    assert_eq!(engine.context.debug_counts()[0], nodes_one, "the leaver's nodes are gone");
    assert_eq!(engine.graph.subscription_count(), subs_one, "the leaver's replica released every observation");
}

const LAYER_A: Uuid = [70u8; 16];
const LAYER_B: Uuid = [71u8; 16];
const LAYER_FX: Uuid = [72u8; 16];
const LAYER_SYNTH_C: Uuid = [73u8; 16];
const LAYER_INSTRUMENT_FIELD: u16 = 50;
const LAYER_AUDIO_FIELD: u16 = 52;
const EFFECT_INDEX_FIELD: u16 = 2;

fn layer_engine() -> Engine {
    let mut engine = engine_with_devices();
    engine.composites = vec![CompositeSpec {
        box_type: "TestComposite".to_string(), children_field: CHILDREN_FIELD, index_key: 0, exclude_key: 0,
        cell_instrument_field: LAYER_INSTRUMENT_FIELD, cell_midi_field: 0, cell_audio_field: LAYER_AUDIO_FIELD,
        child_enabled_key: 0, child_mute_key: 0, child_solo_key: 0, child_volume_key: 0, child_pan_key: 0, cell_key_key: 0
    }];
    engine
}

// Two layers, each hosting one instrument. LAYER_FX and LAYER_SYNTH_C exist DETACHED, tests attach them live.
fn layer_boxes() -> Vec<GraphBox> {
    let layer = |uuid: Uuid| graph_box(uuid, "TestCell", &[
        (HOST_KEY, FieldValue::Pointer(Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD])))),
        (LAYER_INSTRUMENT_FIELD, FieldValue::Hook), (LAYER_AUDIO_FIELD, FieldValue::Hook)
    ]);
    vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(COMPOSITE, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY])))), (CHILDREN_FIELD, FieldValue::Hook)
        ]),
        layer(LAYER_A),
        layer(LAYER_B),
        graph_box(CHILD_A, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(LAYER_A, vec![LAYER_INSTRUMENT_FIELD]))))]),
        graph_box(CHILD_B, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(LAYER_B, vec![LAYER_INSTRUMENT_FIELD]))))]),
        graph_box(LAYER_SYNTH_C, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(None))]),
        graph_box(LAYER_FX, "TestEffect", &[(HOST_KEY, FieldValue::Pointer(None)), (EFFECT_INDEX_FIELD, FieldValue::Int32(0))])
    ]
}

fn repoint_host(engine: &mut Engine, device: Uuid, old: Option<Address>, new: Option<Address>) {
    engine.graph.transaction(&[Update::Pointer {address: Address::of(device, vec![HOST_KEY]), old, new}], &engine.registry)
        .expect("repoint the device host");
}

#[test]
fn adding_an_effect_to_a_layer_keeps_every_instrument_processor() {
    // A layer is reconciled EDGE-ONLY like a leaf unit: a reverb joining layer A must not rebuild layer A's
    // synth (voices and tails live on), and must not touch layer B at all.
    let mut engine = layer_engine();
    engine.graph = BoxGraph::from_boxes(layer_boxes());
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let synth_a = child_instrument(&unit, LAYER_A).expect("layer A built");
    let synth_b = child_instrument(&unit, LAYER_B).expect("layer B built");
    assert_eq!(child_audio_members(&unit, LAYER_A), Some(0));
    repoint_host(&mut engine, LAYER_FX, None, Some(Address::of(LAYER_A, vec![LAYER_AUDIO_FIELD])));
    engine.reconcile_one(&mut unit);
    assert_eq!(child_audio_members(&unit, LAYER_A), Some(1), "the effect joined layer A's chain");
    assert_eq!(child_instrument(&unit, LAYER_A), Some(synth_a), "layer A's synth survives the join");
    assert_eq!(child_instrument(&unit, LAYER_B), Some(synth_b), "layer B is untouched");
    repoint_host(&mut engine, LAYER_FX, Some(Address::of(LAYER_A, vec![LAYER_AUDIO_FIELD])), None);
    engine.reconcile_one(&mut unit);
    assert_eq!(child_audio_members(&unit, LAYER_A), Some(0), "the effect left again");
    assert_eq!(child_instrument(&unit, LAYER_A), Some(synth_a), "and the synth still survives");
}

#[test]
fn swapping_a_layers_instrument_rebuilds_only_that_instrument() {
    let mut engine = layer_engine();
    engine.graph = BoxGraph::from_boxes(layer_boxes());
    let mut unit = engine.build_unit(UNIT);
    repoint_host(&mut engine, LAYER_FX, None, Some(Address::of(LAYER_A, vec![LAYER_AUDIO_FIELD])));
    engine.reconcile_one(&mut unit);
    let synth_a = child_instrument(&unit, LAYER_A).expect("layer A built");
    let synth_b = child_instrument(&unit, LAYER_B).expect("layer B built");
    let subs = engine.graph.subscription_count();
    engine.graph.transaction(&[
        Update::Pointer {address: Address::of(CHILD_A, vec![HOST_KEY]), old: Some(Address::of(LAYER_A, vec![LAYER_INSTRUMENT_FIELD])), new: None},
        Update::Pointer {address: Address::of(LAYER_SYNTH_C, vec![HOST_KEY]), old: None, new: Some(Address::of(LAYER_A, vec![LAYER_INSTRUMENT_FIELD]))}
    ], &engine.registry).expect("swap the instrument");
    engine.reconcile_one(&mut unit);
    let swapped = child_instrument(&unit, LAYER_A).expect("layer A still built");
    assert_ne!(swapped, synth_a, "layer A hosts the new synth");
    assert_eq!(child_audio_members(&unit, LAYER_A), Some(1), "layer A keeps its effect chain");
    assert_eq!(child_instrument(&unit, LAYER_B), Some(synth_b), "layer B is untouched");
    assert_eq!(composite_sum_sources(&unit), 2);
    assert_eq!(engine.graph.subscription_count(), subs, "the swap leaks no observation");
}

#[test]
fn an_empty_layer_comes_alive_when_its_instrument_arrives() {
    let mut engine = layer_engine();
    let mut boxes = layer_boxes();
    boxes.retain(|graph_box| graph_box.uuid != CHILD_A);
    engine.graph = BoxGraph::from_boxes(boxes);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert_eq!(child_instrument(&unit, LAYER_A), None, "an empty layer builds nothing");
    assert_eq!(composite_sum_sources(&unit), 1, "only layer B feeds the sum");
    engine.dirty_units.borrow_mut().clear();
    repoint_host(&mut engine, LAYER_SYNTH_C, None, Some(Address::of(LAYER_A, vec![LAYER_INSTRUMENT_FIELD])));
    assert!(engine.dirty_units.borrow().contains(&UNIT), "the arrival enqueues the owning unit");
    engine.reconcile_one(&mut unit);
    assert!(child_instrument(&unit, LAYER_A).is_some(), "the layer is built once its instrument arrives");
    assert_eq!(composite_sum_sources(&unit), 2);
}

const LAYER_GAIN_KEY: u16 = 40;
const LAYER_MUTE_KEY: u16 = 41;
const LAYER_SOLO_KEY: u16 = 42;
const LAYER_PAN_KEY: u16 = 43;

fn layer_strip_engine() -> Engine {
    let mut engine = layer_engine();
    engine.composites[0].child_volume_key = LAYER_GAIN_KEY;
    engine.composites[0].child_pan_key = LAYER_PAN_KEY;
    engine.composites[0].child_mute_key = LAYER_MUTE_KEY;
    engine.composites[0].child_solo_key = LAYER_SOLO_KEY;
    engine
}

fn layer_strip_boxes() -> Vec<GraphBox> {
    let mut boxes = layer_boxes();
    for graph_box in boxes.iter_mut().filter(|graph_box| graph_box.uuid == LAYER_A || graph_box.uuid == LAYER_B) {
        graph_box.fields.insert(LAYER_GAIN_KEY, FieldValue::Float32(0.0));
        graph_box.fields.insert(LAYER_MUTE_KEY, FieldValue::Boolean(false));
        graph_box.fields.insert(LAYER_SOLO_KEY, FieldValue::Boolean(false));
        graph_box.fields.insert(LAYER_PAN_KEY, FieldValue::Float32(0.0));
    }
    boxes
}

// (strip mute, strip forced-silent, note gate) of a child.
fn layer_gates(unit: &AudioUnitBinding, child: Uuid) -> (bool, bool, bool) {
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Composite(composite) => composite.binding.child_gates(child).expect("child with a strip"),
        _ => panic!("expected a composite chain")
    }
}

fn set_flag(engine: &mut Engine, target: Uuid, key: u16, value: bool) {
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(target, vec![key]), old: FieldValue::Boolean(!value), new: FieldValue::Boolean(value)
    }], &engine.registry).expect("edit the flag");
}

#[test]
fn muting_a_layer_silences_its_strip_and_keeps_its_notes_flowing() {
    // Unlike a Playfield pad (which drops note STARTS), a muted layer keeps running and is silenced at its
    // strip, so an unmute is instant and in phase.
    let mut engine = layer_strip_engine();
    engine.graph = BoxGraph::from_boxes(layer_strip_boxes());
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let synth_a = child_instrument(&unit, LAYER_A).expect("layer A built");
    assert_eq!(strip_values(&unit, LAYER_A), Some((0.0, 0.0)), "the layer has its own strip");
    assert_eq!(layer_gates(&unit, LAYER_A), (false, false, false));
    set_flag(&mut engine, LAYER_A, LAYER_MUTE_KEY, true);
    engine.reconcile_one(&mut unit);
    assert_eq!(layer_gates(&unit, LAYER_A), (true, true, false), "muted at the strip, the note gate stays open");
    assert_eq!(layer_gates(&unit, LAYER_B), (false, false, false), "the sibling is untouched");
    assert_eq!(child_instrument(&unit, LAYER_A), Some(synth_a), "a mute never rebuilds the layer");
    set_flag(&mut engine, LAYER_A, LAYER_MUTE_KEY, false);
    engine.reconcile_one(&mut unit);
    assert_eq!(layer_gates(&unit, LAYER_A), (false, false, false));
}

#[test]
fn soloing_a_layer_silences_the_other_strips() {
    let mut engine = layer_strip_engine();
    engine.graph = BoxGraph::from_boxes(layer_strip_boxes());
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    set_flag(&mut engine, LAYER_B, LAYER_SOLO_KEY, true);
    engine.reconcile_one(&mut unit);
    assert_eq!(layer_gates(&unit, LAYER_A), (false, true, false), "not soloed while a sibling is: silent at the strip");
    assert_eq!(layer_gates(&unit, LAYER_B), (false, false, false), "the soloed layer sounds");
    set_flag(&mut engine, LAYER_B, LAYER_SOLO_KEY, false);
    engine.reconcile_one(&mut unit);
    assert_eq!(layer_gates(&unit, LAYER_A), (false, false, false));
}

#[test]
fn a_playfield_style_slot_still_mutes_by_dropping_note_starts() {
    // Rule 0: a DIRECT slot composite keeps today's mute semantic (the note gate), its strip mute stays off.
    let mut engine = composite_engine_with_strip();
    engine.composites[0].child_mute_key = LAYER_MUTE_KEY;
    let mut boxes = strip_composite_boxes();
    for graph_box in boxes.iter_mut().filter(|graph_box| graph_box.uuid == CHILD_A) {
        graph_box.fields.insert(LAYER_MUTE_KEY, FieldValue::Boolean(true));
    }
    engine.graph = BoxGraph::from_boxes(boxes);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert_eq!(layer_gates(&unit, CHILD_A), (false, false, true));
}

const NESTED_PADS: Uuid = [80u8; 16];
const PAD_1: Uuid = [81u8; 16];
const PAD_2: Uuid = [82u8; 16];
const PAD_3: Uuid = [83u8; 16];
const PADS_FIELD: u16 = 31;

// Layer A hosts a NESTED direct-slot composite (a Playfield shape) with two pads, layer B hosts a plain synth.
fn nested_layer_engine() -> Engine {
    let mut engine = layer_engine();
    engine.composites.push(CompositeSpec {
        box_type: "TestPads".to_string(), children_field: PADS_FIELD, index_key: 0, exclude_key: 0,
        cell_instrument_field: 0, cell_midi_field: 0, cell_audio_field: 0,
        child_enabled_key: 0, child_mute_key: 0, child_solo_key: 0, child_volume_key: 0, child_pan_key: 0, cell_key_key: 0
    });
    engine
}

fn nested_layer_boxes() -> Vec<GraphBox> {
    let mut boxes = layer_boxes();
    boxes.retain(|graph_box| graph_box.uuid != CHILD_A);
    let pad = |uuid: Uuid, attached: bool| graph_box(uuid, "TestInstrument", &[
        (HOST_KEY, FieldValue::Pointer(attached.then(|| Address::of(NESTED_PADS, vec![PADS_FIELD]))))
    ]);
    boxes.push(graph_box(NESTED_PADS, "TestPads", &[
        (HOST_KEY, FieldValue::Pointer(Some(Address::of(LAYER_A, vec![LAYER_INSTRUMENT_FIELD])))), (PADS_FIELD, FieldValue::Hook)
    ]));
    boxes.push(pad(PAD_1, true));
    boxes.push(pad(PAD_2, true));
    boxes.push(pad(PAD_3, false));
    boxes
}

fn nested_pad(unit: &AudioUnitBinding, layer: Uuid, pad: Uuid) -> Option<NodeId> {
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Composite(composite) => composite.binding.nested_in(layer).and_then(|nested| nested.child_instrument_node(pad)),
        _ => panic!("expected a composite chain")
    }
}

#[test]
fn a_layer_hosts_a_nested_composite() {
    let mut engine = nested_layer_engine();
    engine.graph = BoxGraph::from_boxes(nested_layer_boxes());
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert_eq!(composite_sum_sources(&unit), 2, "the nested composite's layer and layer B feed the sum");
    assert!(nested_pad(&unit, LAYER_A, PAD_1).is_some() && nested_pad(&unit, LAYER_A, PAD_2).is_some(), "both pads are built");
    let mut sources: Vec<engine_env::note_event_instrument::SharedNoteEventSource> = Vec::new();
    match unit.wired.as_ref().expect("wired") {
        Wired::Composite(composite) => composite.binding.collect_note_sources(&mut sources),
        _ => panic!("expected a composite chain")
    }
    assert_eq!(sources.len(), 3, "live notes reach both nested pads and layer B");
}

#[test]
fn edits_inside_a_nested_composite_keep_every_other_processor() {
    let mut engine = nested_layer_engine();
    engine.graph = BoxGraph::from_boxes(nested_layer_boxes());
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let pad_1 = nested_pad(&unit, LAYER_A, PAD_1).expect("pad 1");
    let synth_b = child_instrument(&unit, LAYER_B).expect("layer B");
    repoint_host(&mut engine, PAD_3, None, Some(Address::of(NESTED_PADS, vec![PADS_FIELD])));
    engine.reconcile_one(&mut unit);
    assert!(nested_pad(&unit, LAYER_A, PAD_3).is_some(), "the joining pad is built");
    assert_eq!(nested_pad(&unit, LAYER_A, PAD_1), Some(pad_1), "a pad joining keeps its siblings' voices");
    assert_eq!(child_instrument(&unit, LAYER_B), Some(synth_b));
    repoint_host(&mut engine, LAYER_FX, None, Some(Address::of(LAYER_A, vec![LAYER_AUDIO_FIELD])));
    engine.reconcile_one(&mut unit);
    assert_eq!(nested_pad(&unit, LAYER_A, PAD_1), Some(pad_1), "an effect joining the LAYER keeps the nested pads");
    assert_eq!(child_instrument(&unit, LAYER_B), Some(synth_b));
}

// (graph subscriptions, graph nodes) after a composite was built with an effect on layer A and then detached.
fn residue_after_detach(mut engine: Engine, boxes: Vec<GraphBox>) -> (usize, u32) {
    engine.graph = BoxGraph::from_boxes(boxes);
    let mut unit = engine.build_unit(UNIT);
    repoint_host(&mut engine, LAYER_FX, None, Some(Address::of(LAYER_A, vec![LAYER_AUDIO_FIELD])));
    engine.reconcile_one(&mut unit);
    repoint_host(&mut engine, COMPOSITE, Some(Address::of(UNIT, vec![UNIT_INPUT_KEY])), None);
    engine.reconcile_one(&mut unit);
    (engine.graph.subscription_count(), engine.context.debug_counts()[0])
}

#[test]
fn removing_a_composite_with_a_nested_layer_leaks_nothing() {
    // The unit keeps its own observations (tracks, strip) after the composite left. A nested cascade must
    // leave exactly what a plain two-layer composite leaves.
    let plain = residue_after_detach(layer_engine(), layer_boxes());
    let nested = residue_after_detach(nested_layer_engine(), nested_layer_boxes());
    assert_eq!(nested, plain);
}

fn layer_mute_automated(unit: &AudioUnitBinding, child: Uuid) -> bool {
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Composite(composite) => composite.binding.child_mute_automated(child),
        _ => panic!("expected a composite chain")
    }
}

#[test]
fn automating_layer_gain_and_mute_binds_and_unbinds_without_leaks() {
    const VALUE_TRACK: Uuid = [90u8; 16];
    const VALUE_REGION: Uuid = [91u8; 16];
    const VALUE_COLLECTION: Uuid = [92u8; 16];
    const VALUE_EVENT: Uuid = [93u8; 16];
    let mut engine = layer_strip_engine();
    let mut boxes = layer_strip_boxes();
    boxes.push(graph_box(VALUE_TRACK, "TrackBox", &[
        (1, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_TRACKS_KEY])))),
        (2, FieldValue::Pointer(None)),
        (TRACK_TYPE_KEY, FieldValue::Int32(2)),
        (TRACK_REGIONS_KEY, FieldValue::Hook),
        (super::TRACK_CLIPS_KEY, FieldValue::Hook),
        (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
    ]));
    boxes.push(graph_box(VALUE_REGION, "ValueRegionBox", &[
        (1, FieldValue::Pointer(Some(Address::of(VALUE_TRACK, vec![TRACK_REGIONS_KEY])))),
        (2, FieldValue::Pointer(Some(Address::of(VALUE_COLLECTION, vec![2])))),
        (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
        (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
    ]));
    boxes.push(graph_box(VALUE_COLLECTION, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]));
    boxes.push(graph_box(VALUE_EVENT, "ValueEventBox", &[
        (1, FieldValue::Pointer(Some(Address::of(VALUE_COLLECTION, vec![1])))),
        (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.25))
    ]));
    engine.graph = BoxGraph::from_boxes(boxes);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let synth_a = child_instrument(&unit, LAYER_A).expect("layer A built");
    let baseline = engine.graph.subscription_count();
    for (key, automated) in [(LAYER_GAIN_KEY, volume_automated as fn(&AudioUnitBinding, Uuid) -> bool), (LAYER_MUTE_KEY, layer_mute_automated)] {
        for _cycle in 0..2 {
            engine.graph.transaction(&[Update::Pointer {
                address: Address::of(VALUE_TRACK, vec![2]), old: None, new: Some(Address::of(LAYER_A, vec![key]))
            }], &engine.registry).expect("aim the track at the layer field");
            engine.reconcile_one(&mut unit);
            assert!(automated(&unit, LAYER_A), "the curve drives the layer strip (key {key})");
            assert!(!automated(&unit, LAYER_B), "the sibling stays static");
            engine.graph.transaction(&[Update::Pointer {
                address: Address::of(VALUE_TRACK, vec![2]), old: Some(Address::of(LAYER_A, vec![key])), new: None
            }], &engine.registry).expect("detach the track");
            engine.reconcile_one(&mut unit);
            assert!(!automated(&unit, LAYER_A), "detaching drops the override (key {key})");
        }
    }
    assert_eq!(engine.graph.subscription_count(), baseline, "attach / detach cycles leave no observers behind");
    assert_eq!(child_instrument(&unit, LAYER_A), Some(synth_a), "automation never rebuilds the layer");
}

#[test]
fn reordering_layers_keeps_every_processor() {
    const LAYER_INDEX_KEY: u16 = 5;
    let mut engine = layer_engine();
    engine.composites[0].index_key = LAYER_INDEX_KEY;
    let mut boxes = layer_boxes();
    for (uuid, index) in [(LAYER_A, 0), (LAYER_B, 1)] {
        for graph_box in boxes.iter_mut().filter(|graph_box| graph_box.uuid == uuid) {
            graph_box.fields.insert(LAYER_INDEX_KEY, FieldValue::Int32(index));
        }
    }
    engine.graph = BoxGraph::from_boxes(boxes);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let (synth_a, synth_b) = (child_instrument(&unit, LAYER_A), child_instrument(&unit, LAYER_B));
    engine.graph.transaction(&[
        Update::Primitive {address: Address::of(LAYER_A, vec![LAYER_INDEX_KEY]), old: FieldValue::Int32(0), new: FieldValue::Int32(1)},
        Update::Primitive {address: Address::of(LAYER_B, vec![LAYER_INDEX_KEY]), old: FieldValue::Int32(1), new: FieldValue::Int32(0)}
    ], &engine.registry).expect("swap the layer order");
    engine.reconcile_one(&mut unit);
    assert_eq!((child_instrument(&unit, LAYER_A), child_instrument(&unit, LAYER_B)), (synth_a, synth_b));
    assert_eq!(composite_sum_sources(&unit), 2);
}

#[test]
fn live_note_signal_reaches_a_cell_composites_sequencer() {
    // A CELL-based composite dropped live notes: `build_cell` moved its sequencer into the pull link with
    // no retained handle, so `collect_note_sources` skipped cells (on-screen keys / MIDI stayed silent
    // while sequenced playback worked). The retained `note_source` clone shares the pull link's `Rc`.
    const CELL: Uuid = [40u8; 16];
    const CELL_INSTRUMENT_FIELD: u16 = 50;
    let mut engine = engine_with_devices();
    engine.composites = vec![CompositeSpec {
        box_type: "TestComposite".to_string(), children_field: CHILDREN_FIELD, index_key: 0, exclude_key: 0,
        cell_instrument_field: CELL_INSTRUMENT_FIELD, cell_midi_field: 0, cell_audio_field: 0,
        child_enabled_key: 0, child_mute_key: 0, child_solo_key: 0, child_volume_key: 0, child_pan_key: 0, cell_key_key: 0
    }];
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(COMPOSITE, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY])))), (CHILDREN_FIELD, FieldValue::Hook)
        ]),
        graph_box(CELL, "TestCell", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD])))), (CELL_INSTRUMENT_FIELD, FieldValue::Hook)
        ]),
        graph_box(CHILD_A, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(CELL, vec![CELL_INSTRUMENT_FIELD]))))
        ])
    ]);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    // A raw note-on routes to the cell's sequencer and emits at the next block, transport STOPPED.
    super::note_signal_to_unit(&unit, super::NoteSignal::On {pitch: 60, velocity: 0.9});
    let mut sources: Vec<engine_env::note_event_instrument::SharedNoteEventSource> = Vec::new();
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Composite(composite) => composite.binding.collect_note_sources(&mut sources),
        _ => panic!("expected a composite chain")
    }
    assert_eq!(sources.len(), 1, "the cell's sequencer is a live-note injection target");
    let stopped = engine_env::block_flags::BlockFlags::create(false, false, false, false);
    let mut events: Vec<engine_env::event::Event> = Vec::new();
    sources[0].borrow_mut().process_notes(0.0, 5.0, stopped, &mut |event| events.push(event));
    assert_eq!(events.len(), 1);
    assert!(matches!(events[0], engine_env::event::Event::NoteStart {pitch: 60, ..}));
    // The note-off releases it in the following block.
    super::note_signal_to_unit(&unit, super::NoteSignal::Off {pitch: 60});
    events.clear();
    sources[0].borrow_mut().process_notes(5.0, 10.0, stopped, &mut |event| events.push(event));
    assert_eq!(events.len(), 1);
    assert!(matches!(events[0], engine_env::event::Event::NoteComplete {pitch: 60, ..}));
}

#[test]
fn a_nested_composite_builds_and_sums_its_subtree() {
    // A NESTED composite: a child of a composite is ITSELF a composite (recurses). Exercises `ChildBody::Nested`
    // build + survive + teardown (otherwise untested). OUTER hosts INNER (a composite) which hosts a LEAF voice.
    const INNER: Uuid = [40u8; 16];
    const LEAF: Uuid = [41u8; 16];
    let mut engine = composite_engine(); // TestComposite, direct children, child_enabled_key 22
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(COMPOSITE, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY])))), (CHILDREN_FIELD, FieldValue::Hook)
        ]),
        graph_box(INNER, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD])))),
            (CHILDREN_FIELD, FieldValue::Hook), (CHILD_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(LEAF, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(INNER, vec![CHILDREN_FIELD])))), (CHILD_ENABLED_KEY, FieldValue::Boolean(true))
        ])
    ]);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert_eq!(composite_sum_sources(&unit), 1, "the outer sum sums the nested composite's one output");
    engine.reconcile_one(&mut unit);
    assert_eq!(composite_sum_sources(&unit), 1, "the nested subtree is stable across an idle reconcile");
}

#[test]
fn adding_a_composite_child_keeps_the_existing_children() {
    let mut engine = composite_engine();
    engine.graph = composite_graph();
    let mut unit = engine.build_unit(UNIT);
    // First reconcile builds the composite with CHILD_A summed.
    engine.reconcile_one(&mut unit);
    let child_a_node = child_instrument_node(&unit, CHILD_A).expect("CHILD_A built");

    // Connect CHILD_B to the composite's child hub, so the children collection observes the join.
    let connect = Update::Pointer {
        address: Address::of(CHILD_B, vec![HOST_KEY]),
        old: None,
        new: Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD]))
    };
    engine.graph.transaction(&[connect], &engine.registry).expect("connect CHILD_B");

    // Second reconcile: CHILD_B joins. CHILD_A's instrument processor must be the SAME (its voices live on).
    engine.reconcile_one(&mut unit);
    let child_a_after = child_instrument_node(&unit, CHILD_A).expect("CHILD_A survives");
    let child_b_node = child_instrument_node(&unit, CHILD_B).expect("CHILD_B joined");
    assert_eq!(child_a_after, child_a_node, "existing composite child keeps its processor identity");
    assert!(child_b_node > child_a_node, "the joining child is a freshly created processor");
}

#[test]
fn removing_a_composite_child_keeps_the_others() {
    let mut engine = composite_engine();
    engine.graph = composite_graph();
    let mut unit = engine.build_unit(UNIT);
    // Connect CHILD_B so both A and B are children.
    engine.graph.transaction(&[Update::Pointer {
        address: Address::of(CHILD_B, vec![HOST_KEY]), old: None, new: Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD]))
    }], &engine.registry).expect("connect CHILD_B");
    engine.reconcile_one(&mut unit);
    let child_b_node = child_instrument_node(&unit, CHILD_B).expect("CHILD_B built");
    assert_eq!(composite_sum_sources(&unit), 2, "both children feed the sum");

    // Disconnect CHILD_A: it leaves, CHILD_B must survive untouched.
    engine.graph.transaction(&[Update::Pointer {
        address: Address::of(CHILD_A, vec![HOST_KEY]), old: Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD])), new: None
    }], &engine.registry).expect("disconnect CHILD_A");
    engine.reconcile_one(&mut unit);
    assert_eq!(child_instrument_node(&unit, CHILD_A), None, "the removed child is gone");
    assert_eq!(child_instrument_node(&unit, CHILD_B), Some(child_b_node), "the surviving child keeps its processor");
    assert_eq!(composite_sum_sources(&unit), 1, "the removed child no longer feeds the sum (no stale buffer)");
}

// ---- Composite per-child STRIP (volume / pan) ----
// A composite declaring `child_volume_key` / `child_pan_key` (Playfield's slot keys 50 / 51) runs one
// `ChannelStripProcessor` per child between the child's output and the sum.
const CHILD_VOLUME_KEY: u16 = 50;
const CHILD_PAN_KEY: u16 = 51;

fn composite_engine_with_strip() -> Engine {
    let mut engine = engine_with_devices();
    engine.composites = vec![CompositeSpec {
        box_type: "TestComposite".to_string(), children_field: CHILDREN_FIELD, index_key: 0, exclude_key: 0,
        cell_instrument_field: 0, cell_midi_field: 0, cell_audio_field: 0,
        child_enabled_key: CHILD_ENABLED_KEY, child_mute_key: 0, child_solo_key: 0,
        child_volume_key: CHILD_VOLUME_KEY, child_pan_key: CHILD_PAN_KEY, cell_key_key: 0
    }];
    engine
}

fn strip_composite_boxes() -> Vec<GraphBox> {
    vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(COMPOSITE, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY])))),
            (CHILDREN_FIELD, FieldValue::Hook)
        ]),
        graph_box(CHILD_A, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD])))),
            (CHILD_ENABLED_KEY, FieldValue::Boolean(true)),
            (CHILD_VOLUME_KEY, FieldValue::Float32(0.0)), (CHILD_PAN_KEY, FieldValue::Float32(0.0))
        ]),
        graph_box(CHILD_B, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD])))),
            (CHILD_ENABLED_KEY, FieldValue::Boolean(true)),
            (CHILD_VOLUME_KEY, FieldValue::Float32(0.0)), (CHILD_PAN_KEY, FieldValue::Float32(0.0))
        ])
    ]
}

fn strip_composite_graph() -> BoxGraph {
    BoxGraph::from_boxes(strip_composite_boxes())
}

fn strip_values(unit: &AudioUnitBinding, child: Uuid) -> Option<(f32, f32)> {
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Composite(composite) => composite.binding.child_strip_values(child),
        _ => panic!("expected a composite chain")
    }
}

fn child_sum_node(unit: &AudioUnitBinding, child: Uuid) -> Option<NodeId> {
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Composite(composite) => composite.binding.child_output_node(child),
        _ => panic!("expected a composite chain")
    }
}

fn volume_automated(unit: &AudioUnitBinding, child: Uuid) -> bool {
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Composite(composite) => composite.binding.child_volume_automated(child),
        _ => panic!("expected a composite chain")
    }
}

#[test]
fn slot_strip_sits_between_the_child_and_the_sum() {
    let mut engine = composite_engine_with_strip();
    engine.graph = strip_composite_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert_eq!(composite_sum_sources(&unit), 2, "both children feed the sum through their strips");
    let instrument = child_instrument_node(&unit, CHILD_A).expect("CHILD_A built");
    let sum_node = child_sum_node(&unit, CHILD_A).expect("CHILD_A wired");
    assert_ne!(sum_node, instrument, "the sum reads the STRIP node, not the child's own output");
    assert_eq!(strip_values(&unit, CHILD_A), Some((0.0, 0.0)), "0dB / centre by default (bit-transparent)");
}

#[test]
fn slot_volume_and_pan_reach_the_strip_live_without_a_rebuild() {
    let mut engine = composite_engine_with_strip();
    engine.graph = strip_composite_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let instrument = child_instrument_node(&unit, CHILD_A).expect("CHILD_A built");
    let strip_node = child_sum_node(&unit, CHILD_A).expect("CHILD_A wired");
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(CHILD_A, vec![CHILD_VOLUME_KEY]),
        old: FieldValue::Float32(0.0), new: FieldValue::Float32(-6.0)
    }, Update::Primitive {
        address: Address::of(CHILD_A, vec![CHILD_PAN_KEY]),
        old: FieldValue::Float32(0.0), new: FieldValue::Float32(-1.0)
    }], &engine.registry).expect("drag volume + pan");
    assert_eq!(strip_values(&unit, CHILD_A), Some((-6.0, -1.0)), "the drag reaches the strip cells live");
    assert_eq!(strip_values(&unit, CHILD_B), Some((0.0, 0.0)), "the sibling's strip is untouched");
    engine.reconcile_one(&mut unit);
    assert_eq!(child_instrument_node(&unit, CHILD_A), Some(instrument), "a drag never rebuilds the child (voices live on)");
    assert_eq!(child_sum_node(&unit, CHILD_A), Some(strip_node), "the strip keeps its identity");
}

#[test]
fn automating_slot_volume_installs_the_curve_and_unbinds_without_leaks() {
    const VOLUME_TRACK: Uuid = [50u8; 16];
    const VOLUME_REGION: Uuid = [51u8; 16];
    const VOLUME_COLLECTION: Uuid = [52u8; 16];
    const VOLUME_EVENT: Uuid = [53u8; 16];
    let mut engine = composite_engine_with_strip();
    let mut boxes = strip_composite_boxes();
    boxes.push(graph_box(VOLUME_TRACK, "TrackBox", &[
        (1, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_TRACKS_KEY])))),
        (2, FieldValue::Pointer(None)), // target: attached LIVE by the test
        (TRACK_TYPE_KEY, FieldValue::Int32(2)), // Value
        (TRACK_REGIONS_KEY, FieldValue::Hook),
        (super::TRACK_CLIPS_KEY, FieldValue::Hook),
        (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
    ]));
    boxes.push(graph_box(VOLUME_REGION, "ValueRegionBox", &[
        (1, FieldValue::Pointer(Some(Address::of(VOLUME_TRACK, vec![TRACK_REGIONS_KEY])))),
        (2, FieldValue::Pointer(Some(Address::of(VOLUME_COLLECTION, vec![2])))),
        (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
        (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
    ]));
    boxes.push(graph_box(VOLUME_COLLECTION, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]));
    boxes.push(graph_box(VOLUME_EVENT, "ValueEventBox", &[
        (1, FieldValue::Pointer(Some(Address::of(VOLUME_COLLECTION, vec![1])))),
        (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.25))
    ]));
    engine.graph = BoxGraph::from_boxes(boxes);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert!(!volume_automated(&unit, CHILD_A), "nothing is automated before the track is aimed");
    let baseline = engine.graph.subscription_count();
    for _cycle in 0..2 {
        engine.graph.transaction(&[Update::Pointer {
            address: Address::of(VOLUME_TRACK, vec![2]),
            old: None,
            new: Some(Address::of(CHILD_A, vec![CHILD_VOLUME_KEY]))
        }], &engine.registry).expect("aim the track at the slot volume");
        engine.reconcile_one(&mut unit);
        assert!(volume_automated(&unit, CHILD_A), "the curve now drives the strip — with no reload");
        engine.graph.transaction(&[Update::Pointer {
            address: Address::of(VOLUME_TRACK, vec![2]),
            old: Some(Address::of(CHILD_A, vec![CHILD_VOLUME_KEY])),
            new: None
        }], &engine.registry).expect("detach the track");
        engine.reconcile_one(&mut unit);
        assert!(!volume_automated(&unit, CHILD_A), "detaching drops the override (static cells rule again)");
    }
    assert_eq!(engine.graph.subscription_count(), baseline,
        "attach / detach cycles leave no observers behind (subs + curve collections balanced)");
}

fn child_instrument(unit: &AudioUnitBinding, child: Uuid) -> Option<NodeId> {
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Composite(composite) => composite.binding.child_instrument_node(child),
        _ => panic!("expected a composite chain")
    }
}

#[test]
fn disabling_an_effect_inside_a_composite_child_bypasses_it_edge_only() {
    // A composite child (e.g. a Playfield slot) hosts its OWN audio-fx chain. Disabling one of those effects
    // (its `enabled`, key 4) must BYPASS it EDGE-ONLY: the effect's processor + the slot's instrument are kept
    // (no rebuild, no voice reset), only the wiring drops — exactly like a unit-level effect.
    const CHILD_FX: Uuid = [33u8; 16];
    const CHILD_AUDIO_FIELD: u16 = 40; // the child instrument hosts its audio chain here
    let mut engine = composite_engine();
    engine.devices[0].audio_effects_field = CHILD_AUDIO_FIELD; // TestInstrument children host an audio chain
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(COMPOSITE, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY])))),
            (CHILDREN_FIELD, FieldValue::Hook)
        ]),
        graph_box(CHILD_A, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD])))),
            (CHILD_ENABLED_KEY, FieldValue::Boolean(true)), (CHILD_AUDIO_FIELD, FieldValue::Hook)
        ]),
        graph_box(CHILD_FX, "TestEffect", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(CHILD_A, vec![CHILD_AUDIO_FIELD])))),
            (EFFECT_INDEX_KEY, FieldValue::Int32(0)), (DEVICE_ENABLED_KEY, FieldValue::Boolean(true))
        ])
    ]);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let instrument_node = child_instrument(&unit, CHILD_A).expect("slot instrument built");
    assert_eq!(child_audio_members(&unit, CHILD_A), Some(1), "the slot owns its one effect");
    assert_eq!(child_wired_audio(&unit, CHILD_A), Some(1), "and the enabled effect is wired in");

    // Disable the child's effect: it is BYPASSED — still OWNED (member persists) but no longer wired. The
    // slot's instrument processor is the SAME (no rebuild, voice preserved).
    let toggle = |engine: &mut Engine, from: bool, to: bool| engine.graph.transaction(&[Update::Primitive {
        address: Address::of(CHILD_FX, vec![DEVICE_ENABLED_KEY]),
        old: FieldValue::Boolean(from), new: FieldValue::Boolean(to)
    }], &engine.registry).expect("toggle child effect enabled");
    toggle(&mut engine, true, false);
    engine.reconcile_one(&mut unit);
    assert_eq!(child_audio_members(&unit, CHILD_A), Some(1), "the disabled effect is still owned (not torn down)");
    assert_eq!(child_wired_audio(&unit, CHILD_A), Some(0), "but it is bypassed — not wired into the slot");
    assert_eq!(child_instrument(&unit, CHILD_A), Some(instrument_node), "the slot instrument is untouched (edge-only)");

    // Re-enable: the SAME effect processor is wired back, instrument still untouched.
    toggle(&mut engine, false, true);
    engine.reconcile_one(&mut unit);
    assert_eq!(child_wired_audio(&unit, CHILD_A), Some(1), "the re-enabled effect is wired back in");
    assert_eq!(child_instrument(&unit, CHILD_A), Some(instrument_node), "still the same slot instrument");
}

#[test]
fn disabling_a_composite_child_drops_it_from_the_sum_edge_only() {
    let mut engine = composite_engine();
    engine.graph = composite_graph();
    let mut unit = engine.build_unit(UNIT);
    // Connect CHILD_B so both children are summed.
    engine.graph.transaction(&[Update::Pointer {
        address: Address::of(CHILD_B, vec![HOST_KEY]), old: None, new: Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD]))
    }], &engine.registry).expect("connect CHILD_B");
    engine.reconcile_one(&mut unit);
    let child_b_node = child_instrument_node(&unit, CHILD_B).expect("CHILD_B built");
    assert_eq!(composite_sum_sources(&unit), 2, "both enabled children feed the sum");

    // Disable CHILD_B (its `enabled` field): it must leave the sum, but keep its processor (edge-only).
    let toggle = |engine: &mut Engine, from: bool, to: bool| engine.graph.transaction(&[Update::Primitive {
        address: Address::of(CHILD_B, vec![CHILD_ENABLED_KEY]),
        old: FieldValue::Boolean(from), new: FieldValue::Boolean(to)
    }], &engine.registry).expect("toggle CHILD_B enabled");
    toggle(&mut engine, true, false);
    engine.reconcile_one(&mut unit);
    assert_eq!(composite_sum_sources(&unit), 1, "the disabled child no longer feeds the sum");
    assert_eq!(child_instrument_node(&unit, CHILD_B), Some(child_b_node), "but its processor is kept (not rebuilt)");

    // Re-enable: it rejoins the sum, same processor.
    toggle(&mut engine, false, true);
    engine.reconcile_one(&mut unit);
    assert_eq!(composite_sum_sources(&unit), 2, "the re-enabled child feeds the sum again");
    assert_eq!(child_instrument_node(&unit, CHILD_B), Some(child_b_node), "still the same processor instance");
}

#[test]
fn solo_forces_other_strips_silent_keeping_the_output_bus_audible() {
    use super::{UNIT_SOLO_KEY, UNIT_OUTPUT_KEY, BUS_ENABLED_KEY};
    const UNIT_A: Uuid = [60u8; 16];
    const INSTR_A: Uuid = [61u8; 16];
    const UNIT_C: Uuid = [62u8; 16];
    const INSTR_C: Uuid = [63u8; 16];
    const BUS_UNIT: Uuid = [64u8; 16];
    const BUS_BOX: Uuid = [65u8; 16];
    let unit_fields = |solo: bool| alloc::vec![
        (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
        (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook),
        (UNIT_SOLO_KEY, FieldValue::Boolean(solo))
    ];
    let mut engine = engine_with_devices();
    let mut a_fields = unit_fields(false);
    a_fields.push((UNIT_OUTPUT_KEY, FieldValue::Pointer(Some(Address::of(BUS_BOX, vec![6]))))); // A -> the bus input
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT_A, "AudioUnitBox", &a_fields),
        graph_box(INSTR_A, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT_A, vec![UNIT_INPUT_KEY]))))]),
        graph_box(UNIT_C, "AudioUnitBox", &unit_fields(false)),
        graph_box(INSTR_C, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT_C, vec![UNIT_INPUT_KEY]))))]),
        graph_box(BUS_UNIT, "AudioUnitBox", &unit_fields(false)),
        graph_box(BUS_BOX, "AudioBusBox", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(BUS_UNIT, vec![UNIT_INPUT_KEY])))),
            (6, FieldValue::Hook),
            (BUS_ENABLED_KEY, FieldValue::Boolean(true))
        ])
    ]);
    for uuid in [BUS_UNIT, UNIT_A, UNIT_C] {
        let mut unit = engine.build_unit(uuid);
        engine.reconcile_one(&mut unit);
        engine.audio_units.push(unit);
    }
    engine.resolve_outputs();
    let params_of = |engine: &Engine, uuid: Uuid| engine.audio_units.iter()
        .find(|unit| unit.unit == uuid).expect("unit").strip_params.clone();
    let set_solo = |engine: &mut Engine, uuid: Uuid, from: bool, to: bool| engine.graph.transaction(&[Update::Primitive {
        address: Address::of(uuid, vec![UNIT_SOLO_KEY]),
        old: FieldValue::Boolean(from), new: FieldValue::Boolean(to)
    }], &engine.registry).expect("toggle solo");
    // Soloing A silences C, keeps A and its OUTPUT BUS audible (virtual solo along the routing).
    set_solo(&mut engine, UNIT_A, false, true);
    engine.update_solo();
    assert!(!params_of(&engine, UNIT_A).forced_silent.get(), "the soloed unit stays audible");
    assert!(params_of(&engine, UNIT_C).forced_silent.get(), "a non-soloed unit is forced silent");
    assert!(!params_of(&engine, BUS_UNIT).forced_silent.get(), "the soloed unit's output bus stays audible");
    // Unsolo: everything audible again.
    set_solo(&mut engine, UNIT_A, true, false);
    engine.update_solo();
    assert!(!params_of(&engine, UNIT_A).forced_silent.get());
    assert!(!params_of(&engine, UNIT_C).forced_silent.get());
    assert!(!params_of(&engine, BUS_UNIT).forced_silent.get());
    // Soloing the BUS keeps its FEEDER (A) audible, silences the unrelated C.
    set_solo(&mut engine, BUS_UNIT, false, true);
    engine.update_solo();
    assert!(!params_of(&engine, BUS_UNIT).forced_silent.get(), "the soloed bus stays audible");
    assert!(!params_of(&engine, UNIT_A).forced_silent.get(), "the bus feeder stays audible (virtual solo)");
    assert!(params_of(&engine, UNIT_C).forced_silent.get(), "an unrelated unit is forced silent");
}

#[test]
fn a_soloed_unit_keeps_the_bus_it_sends_to_audible() {
    // #625: soloing a track keeps its FX return audible, a send counts like the output for the solo walk
    use super::{UNIT_SOLO_KEY, BUS_ENABLED_KEY};
    const UNIT_A: Uuid = [80u8; 16];
    const INSTR_A: Uuid = [81u8; 16];
    const UNIT_C: Uuid = [82u8; 16];
    const INSTR_C: Uuid = [83u8; 16];
    const FX_UNIT: Uuid = [84u8; 16];
    const FX_BOX: Uuid = [85u8; 16];
    const SEND: Uuid = [86u8; 16];
    const PRE_SEND: Uuid = [87u8; 16];
    let unit_fields = || alloc::vec![
        (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
        (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook),
        (super::UNIT_AUX_SENDS_KEY, FieldValue::Hook), (UNIT_SOLO_KEY, FieldValue::Boolean(false))
    ];
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT_A, "AudioUnitBox", &unit_fields()),
        graph_box(INSTR_A, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT_A, vec![UNIT_INPUT_KEY]))))]),
        graph_box(UNIT_C, "AudioUnitBox", &unit_fields()),
        graph_box(INSTR_C, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT_C, vec![UNIT_INPUT_KEY]))))]),
        graph_box(FX_UNIT, "AudioUnitBox", &unit_fields()),
        graph_box(FX_BOX, "AudioBusBox", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(FX_UNIT, vec![UNIT_INPUT_KEY])))),
            (6, FieldValue::Hook),
            (BUS_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(SEND, "AuxSendBox", &[
            (1, FieldValue::Pointer(Some(Address::of(UNIT_A, vec![super::UNIT_AUX_SENDS_KEY])))),
            (super::SEND_TARGET_KEY, FieldValue::Pointer(Some(Address::of(FX_BOX, vec![6])))),
            (3, FieldValue::Int32(0)),
            (super::SEND_ROUTING_KEY, FieldValue::Int32(super::SEND_ROUTING_POST)),
            (super::SEND_GAIN_KEY, FieldValue::Float32(0.0)),
            (super::SEND_PAN_KEY, FieldValue::Float32(0.0))
        ]),
        graph_box(PRE_SEND, "AuxSendBox", &[
            (1, FieldValue::Pointer(Some(Address::of(UNIT_C, vec![super::UNIT_AUX_SENDS_KEY])))),
            (super::SEND_TARGET_KEY, FieldValue::Pointer(Some(Address::of(FX_BOX, vec![6])))),
            (3, FieldValue::Int32(0)),
            (super::SEND_ROUTING_KEY, FieldValue::Int32(0)), // Pre
            (super::SEND_GAIN_KEY, FieldValue::Float32(0.0)),
            (super::SEND_PAN_KEY, FieldValue::Float32(0.0))
        ])
    ]);
    for uuid in [FX_UNIT, UNIT_A, UNIT_C] {
        let mut unit = engine.build_unit(uuid);
        engine.reconcile_one(&mut unit);
        engine.audio_units.push(unit);
    }
    engine.resolve_outputs();
    engine.resolve_sends();
    let params_of = |engine: &Engine, uuid: Uuid| engine.audio_units.iter()
        .find(|unit| unit.unit == uuid).expect("unit").strip_params.clone();
    let set_solo = |engine: &mut Engine, uuid: Uuid, from: bool, to: bool| engine.graph.transaction(&[Update::Primitive {
        address: Address::of(uuid, vec![UNIT_SOLO_KEY]),
        old: FieldValue::Boolean(from), new: FieldValue::Boolean(to)
    }], &engine.registry).expect("toggle solo");
    set_solo(&mut engine, UNIT_A, false, true);
    engine.update_solo();
    assert!(!params_of(&engine, UNIT_A).forced_silent.get(), "the soloed unit stays audible");
    assert!(!params_of(&engine, FX_UNIT).forced_silent.get(), "the bus it sends to stays audible");
    assert!(params_of(&engine, UNIT_C).forced_silent.get(), "an unrelated unit is forced silent");
    let send_silent = |engine: &Engine, uuid: Uuid| engine.audio_units.iter().find(|unit| unit.unit == uuid)
        .expect("unit").sends[0].params.silent.get();
    assert!(send_silent(&engine, UNIT_C), "the Pre send of a unit silenced by solo does not reach the kept bus");
    assert!(!send_silent(&engine, UNIT_A), "the soloed unit keeps feeding its send");
    set_solo(&mut engine, UNIT_A, true, false);
    engine.update_solo();
    assert!(!send_silent(&engine, UNIT_C), "without a solo every send feeds again");
    set_solo(&mut engine, UNIT_C, false, true);
    engine.update_solo();
    assert!(!params_of(&engine, FX_UNIT).forced_silent.get(), "a Pre send keeps its bus audible as well");
    assert!(params_of(&engine, UNIT_A).forced_silent.get());
    assert!(send_silent(&engine, UNIT_A), "the silenced unit's Post send is silenced too");
}

#[test]
fn a_soloed_bus_keeps_the_fx_returns_of_its_members() {
    // #643: the members of a soloed group (routed into it, at any depth) keep the FX buses they send to audible,
    // a unit that only sends into the group stays audible but its other FX returns do not
    use super::{UNIT_SOLO_KEY, UNIT_OUTPUT_KEY, BUS_ENABLED_KEY};
    const GROUP: Uuid = [100u8; 16];
    const GROUP_BUS: Uuid = [101u8; 16];
    const SUB: Uuid = [102u8; 16];
    const SUB_BUS: Uuid = [103u8; 16];
    const FX: Uuid = [104u8; 16];
    const FX_BUS: Uuid = [105u8; 16];
    const FX_DEEP: Uuid = [106u8; 16];
    const FX_DEEP_BUS: Uuid = [107u8; 16];
    const FX_OTHER: Uuid = [108u8; 16];
    const FX_OTHER_BUS: Uuid = [109u8; 16];
    const MEMBER: Uuid = [110u8; 16];
    const DEEP: Uuid = [111u8; 16];
    const SENDER: Uuid = [112u8; 16];
    const OTHER: Uuid = [113u8; 16];
    let unit = |output: Option<Uuid>| {
        let mut fields = alloc::vec![
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook),
            (super::UNIT_AUX_SENDS_KEY, FieldValue::Hook), (UNIT_SOLO_KEY, FieldValue::Boolean(false))
        ];
        if let Some(bus) = output {fields.push((UNIT_OUTPUT_KEY, FieldValue::Pointer(Some(Address::of(bus, vec![6])))));}
        fields
    };
    let bus = |uuid: Uuid, host: Uuid| graph_box(uuid, "AudioBusBox", &[
        (HOST_KEY, FieldValue::Pointer(Some(Address::of(host, vec![UNIT_INPUT_KEY])))),
        (6, FieldValue::Hook),
        (BUS_ENABLED_KEY, FieldValue::Boolean(true))
    ]);
    let instrument = |uuid: Uuid, host: Uuid| graph_box(uuid, "TestInstrument",
        &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(host, vec![UNIT_INPUT_KEY]))))]);
    let send = |uuid: Uuid, from: Uuid, to: Uuid, index: i32| graph_box(uuid, "AuxSendBox", &[
        (1, FieldValue::Pointer(Some(Address::of(from, vec![super::UNIT_AUX_SENDS_KEY])))),
        (super::SEND_TARGET_KEY, FieldValue::Pointer(Some(Address::of(to, vec![6])))),
        (3, FieldValue::Int32(index)),
        (super::SEND_ROUTING_KEY, FieldValue::Int32(super::SEND_ROUTING_POST)),
        (super::SEND_GAIN_KEY, FieldValue::Float32(0.0)),
        (super::SEND_PAN_KEY, FieldValue::Float32(0.0))
    ]);
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(GROUP, "AudioUnitBox", &unit(None)), bus(GROUP_BUS, GROUP),
        graph_box(SUB, "AudioUnitBox", &unit(Some(GROUP_BUS))), bus(SUB_BUS, SUB),
        graph_box(FX, "AudioUnitBox", &unit(None)), bus(FX_BUS, FX),
        graph_box(FX_DEEP, "AudioUnitBox", &unit(None)), bus(FX_DEEP_BUS, FX_DEEP),
        graph_box(FX_OTHER, "AudioUnitBox", &unit(None)), bus(FX_OTHER_BUS, FX_OTHER),
        graph_box(MEMBER, "AudioUnitBox", &unit(Some(GROUP_BUS))), instrument([120u8; 16], MEMBER),
        graph_box(DEEP, "AudioUnitBox", &unit(Some(SUB_BUS))), instrument([121u8; 16], DEEP),
        graph_box(SENDER, "AudioUnitBox", &unit(None)), instrument([122u8; 16], SENDER),
        graph_box(OTHER, "AudioUnitBox", &unit(None)), instrument([123u8; 16], OTHER),
        send([130u8; 16], MEMBER, FX_BUS, 0),
        send([131u8; 16], DEEP, FX_DEEP_BUS, 0),
        send([132u8; 16], SENDER, GROUP_BUS, 0),
        send([133u8; 16], SENDER, FX_OTHER_BUS, 1)
    ]);
    let units = [GROUP, SUB, FX, FX_DEEP, FX_OTHER, MEMBER, DEEP, SENDER, OTHER];
    for uuid in units {
        let mut unit = engine.build_unit(uuid);
        engine.reconcile_one(&mut unit);
        engine.audio_units.push(unit);
    }
    engine.resolve_outputs();
    engine.resolve_sends();
    let silent = |engine: &Engine| units.iter().map(|uuid| engine.audio_units.iter()
        .find(|unit| unit.unit == *uuid).expect("unit").strip_params.forced_silent.get()).collect::<Vec<bool>>();
    let set_solo = |engine: &mut Engine, uuid: Uuid, from: bool, to: bool| engine.graph.transaction(&[Update::Primitive {
        address: Address::of(uuid, vec![UNIT_SOLO_KEY]),
        old: FieldValue::Boolean(from), new: FieldValue::Boolean(to)
    }], &engine.registry).expect("toggle solo");
    //                      GROUP  SUB    FX     FX_DEEP FX_OTHER MEMBER DEEP   SENDER OTHER
    set_solo(&mut engine, GROUP, false, true);
    engine.update_solo();
    assert_eq!(silent(&engine), [false, false, false, false, true, false, false, false, true]);
    set_solo(&mut engine, GROUP, true, false);
    set_solo(&mut engine, SUB, false, true);
    engine.update_solo();
    assert_eq!(silent(&engine), [false, false, true, false, true, true, false, true, true],
        "a soloed sub group keeps only its own members' returns, and the group it feeds");
    set_solo(&mut engine, SUB, true, false);
    set_solo(&mut engine, MEMBER, false, true);
    engine.update_solo();
    assert_eq!(silent(&engine), [false, true, false, true, true, false, true, true, true], "a soloed member is unchanged");
    set_solo(&mut engine, MEMBER, true, false);
    set_solo(&mut engine, FX, false, true);
    engine.update_solo();
    assert_eq!(silent(&engine), [true, true, false, true, true, false, true, true, true],
        "a soloed FX bus keeps its senders, not their groups");
    set_solo(&mut engine, FX, true, false);
    engine.update_solo();
    assert_eq!(silent(&engine), [false; 9]);
}

#[test]
fn the_masters_own_solo_does_not_count() {
    // #625: the master has no solo of its own, soloed with a track it must not keep every other track audible
    use super::{UNIT_SOLO_KEY, UNIT_OUTPUT_KEY, BUS_ENABLED_KEY};
    const UNIT_A: Uuid = [90u8; 16];
    const INSTR_A: Uuid = [91u8; 16];
    const UNIT_C: Uuid = [92u8; 16];
    const INSTR_C: Uuid = [93u8; 16];
    const MASTER: Uuid = [94u8; 16];
    const MASTER_BUS: Uuid = [95u8; 16];
    let unit_fields = || alloc::vec![
        (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
        (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook),
        (UNIT_SOLO_KEY, FieldValue::Boolean(false))
    ];
    let routed = || {
        let mut fields = unit_fields();
        fields.push((UNIT_OUTPUT_KEY, FieldValue::Pointer(Some(Address::of(MASTER_BUS, vec![6])))));
        fields
    };
    let mut master_fields = unit_fields();
    master_fields.push((1, FieldValue::String("output".to_string())));
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT_A, "AudioUnitBox", &routed()),
        graph_box(INSTR_A, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT_A, vec![UNIT_INPUT_KEY]))))]),
        graph_box(UNIT_C, "AudioUnitBox", &routed()),
        graph_box(INSTR_C, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT_C, vec![UNIT_INPUT_KEY]))))]),
        graph_box(MASTER, "AudioUnitBox", &master_fields),
        graph_box(MASTER_BUS, "AudioBusBox", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(MASTER, vec![UNIT_INPUT_KEY])))),
            (6, FieldValue::Hook),
            (BUS_ENABLED_KEY, FieldValue::Boolean(true))
        ])
    ]);
    for uuid in [MASTER, UNIT_A, UNIT_C] {
        let mut unit = engine.build_unit(uuid);
        engine.reconcile_one(&mut unit);
        engine.audio_units.push(unit);
    }
    engine.resolve_outputs();
    let params_of = |engine: &Engine, uuid: Uuid| engine.audio_units.iter()
        .find(|unit| unit.unit == uuid).expect("unit").strip_params.clone();
    let set_solo = |engine: &mut Engine, uuid: Uuid, from: bool, to: bool| engine.graph.transaction(&[Update::Primitive {
        address: Address::of(uuid, vec![UNIT_SOLO_KEY]),
        old: FieldValue::Boolean(from), new: FieldValue::Boolean(to)
    }], &engine.registry).expect("toggle solo");
    set_solo(&mut engine, MASTER, false, true);
    engine.update_solo();
    assert!(!params_of(&engine, UNIT_A).forced_silent.get(), "the master's solo alone silences nothing");
    assert!(!params_of(&engine, UNIT_C).forced_silent.get());
    set_solo(&mut engine, UNIT_A, false, true);
    engine.update_solo();
    assert!(!params_of(&engine, UNIT_A).forced_silent.get(), "the soloed track sounds");
    assert!(params_of(&engine, UNIT_C).forced_silent.get(), "the master's solo does not keep the other track audible");
    assert!(!params_of(&engine, MASTER).forced_silent.get(), "the master is never silenced");
}

#[test]
fn an_automated_solo_curve_forces_other_strips_silent() {
    // #305 (solo half): a Value track automating UNIT A's solo (key 15) must silence the non-soloed unit C while
    // playing, exactly like a manual solo. Solo is engine-level, so `resolve_automated_solo` writes the curve's
    // on/off into A's static solo cell and re-runs `update_solo`. Before the fix the curve was never bound.
    use super::{UNIT_SOLO_KEY, UNIT_OUTPUT_KEY, BUS_ENABLED_KEY};
    const UNIT_A: Uuid = [70u8; 16];
    const INSTR_A: Uuid = [71u8; 16];
    const UNIT_C: Uuid = [72u8; 16];
    const INSTR_C: Uuid = [73u8; 16];
    const BUS_UNIT: Uuid = [74u8; 16];
    const BUS_BOX: Uuid = [75u8; 16];
    const VTRACK: Uuid = [76u8; 16];
    const VREGION: Uuid = [77u8; 16];
    const VCOLL: Uuid = [78u8; 16];
    const VEVENT: Uuid = [79u8; 16];
    let unit_fields = || alloc::vec![
        (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
        (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook),
        (UNIT_SOLO_KEY, FieldValue::Boolean(false))
    ];
    let mut engine = engine_with_devices();
    let mut a_fields = unit_fields();
    a_fields.push((UNIT_OUTPUT_KEY, FieldValue::Pointer(Some(Address::of(BUS_BOX, vec![6]))))); // A -> the bus input
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT_A, "AudioUnitBox", &a_fields),
        graph_box(INSTR_A, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT_A, vec![UNIT_INPUT_KEY]))))]),
        graph_box(UNIT_C, "AudioUnitBox", &unit_fields()),
        graph_box(INSTR_C, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT_C, vec![UNIT_INPUT_KEY]))))]),
        graph_box(BUS_UNIT, "AudioUnitBox", &unit_fields()),
        graph_box(BUS_BOX, "AudioBusBox", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(BUS_UNIT, vec![UNIT_INPUT_KEY])))),
            (6, FieldValue::Hook),
            (BUS_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        // A Value track automating UNIT A's solo, one event at 1.0 (soloed) covering the region.
        graph_box(VTRACK, "TrackBox", &[
            (2, FieldValue::Pointer(Some(Address::of(UNIT_A, vec![UNIT_SOLO_KEY])))),
            (3, FieldValue::Hook)
        ]),
        graph_box(VREGION, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VTRACK, vec![3])))),
            (2, FieldValue::Pointer(Some(Address::of(VCOLL, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)), (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        graph_box(VCOLL, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(VEVENT, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VCOLL, vec![1])))), (10, FieldValue::Int32(0)), (13, FieldValue::Float32(1.0))
        ])
    ]);
    for uuid in [BUS_UNIT, UNIT_A, UNIT_C] {
        let mut unit = engine.build_unit(uuid);
        engine.reconcile_one(&mut unit); // binds A's solo automation curve (first reconcile)
        engine.audio_units.push(unit);
    }
    engine.resolve_outputs();
    let params_of = |engine: &Engine, uuid: Uuid| engine.audio_units.iter()
        .find(|unit| unit.unit == uuid).expect("unit").strip_params.clone();
    // Nothing is statically soloed yet, so every strip is audible.
    engine.update_solo();
    assert!(!params_of(&engine, UNIT_C).forced_silent.get(), "no solo yet: C is audible");
    // Resolve the automation at a position the curve covers: A becomes soloed, silencing C, A + its bus stay audible.
    engine.resolve_automated_solo(0.0);
    assert!(params_of(&engine, UNIT_A).solo.get(), "the solo curve (event 1.0) wrote the unit's solo cell");
    assert!(!params_of(&engine, UNIT_A).forced_silent.get(), "the automation-soloed unit stays audible");
    assert!(params_of(&engine, UNIT_C).forced_silent.get(), "a non-soloed unit is forced silent by the automated solo");
    assert!(!params_of(&engine, BUS_UNIT).forced_silent.get(), "the soloed unit's output bus stays audible");
}

#[test]
fn detaching_solo_automation_restores_the_static_solo_cell_from_the_field() {
    // `resolve_automated_solo` writes the solo curve's value into the static solo cell. Detaching the automation
    // (a rebind that finds no track) must restore that cell from the FIELD — the field subscription only fires on a
    // field edit, not on a track detach — else the unit would stay soloed forever after its automation is removed.
    use super::UNIT_SOLO_KEY;
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook), (UNIT_INPUT_KEY, FieldValue::Hook),
            (UNIT_AUDIO_KEY, FieldValue::Hook), (UNIT_SOLO_KEY, FieldValue::Boolean(false))
        ]),
        graph_box(INSTR, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))])
    ]);
    let mut unit = engine.build_unit(UNIT);
    engine.bind_strip_automation(&mut unit); // no solo track attached
    // Simulate a prior `resolve_automated_solo` having left the cell hot (soloed), diverging from the field (false).
    unit.strip_params.solo.set(true);
    engine.solo_dirty.set(false);
    engine.bind_strip_automation(&mut unit); // rebind with no track -> restore from the field
    assert!(!unit.strip_params.solo.get(), "detach restored the static solo cell from the field (false)");
    assert!(engine.solo_dirty.get(), "detach re-armed the solo resolution so forced_silent reverts");
    engine.teardown_unit(unit);
}

#[test]
fn an_automated_parameter_broadcasts_its_unit_value_at_its_field_address() {
    const VTRACK: Uuid = [45u8; 16];
    const VREGION: Uuid = [46u8; 16];
    const VCOL: Uuid = [47u8; 16];
    const VEVENT: Uuid = [48u8; 16];
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook),
            (UNIT_VOLUME_KEY, FieldValue::Float32(0.0))
        ]),
        graph_box(INSTR, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))]),
        // A VALUE track automating the unit's strip volume.
        graph_box(VTRACK, "TrackBox", &[
            (2, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_VOLUME_KEY])))),
            (3, FieldValue::Hook)
        ]),
        graph_box(VREGION, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VTRACK, vec![3])))),
            (2, FieldValue::Pointer(Some(Address::of(VCOL, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
            (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        graph_box(VCOL, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(VEVENT, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VCOL, vec![1])))),
            (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.75))
        ])
    ]);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    // The armed strip-volume parameter registered a FLOAT broadcast at (UNIT, [volume]) carrying the
    // current unit value (TS `onStartAutomation` -> `broadcastFloat(adapter.address, getUnitValue)`).
    let volume_entry = (0..engine.broadcasts.len()).find(|index| {
        let entry = engine.broadcasts.entry(*index).expect("entry");
        entry.uuid == UNIT && entry.keys == vec![UNIT_VOLUME_KEY] && entry.package_type == crate::broadcast::PACKAGE_FLOAT_ARRAY
    });
    assert!(volume_entry.is_some(), "the automated volume broadcasts at its field address");
    // Detach the automation track: the rebind drops the slot; the sweep unregisters the entry.
    engine.graph.transaction(&[Update::Pointer {
        address: Address::of(VTRACK, vec![2]), old: Some(Address::of(UNIT, vec![UNIT_VOLUME_KEY])), new: None
    }], &engine.registry).expect("detach automation");
    engine.reconcile_one(&mut unit);
    engine.broadcasts.sweep();
    let still_there = (0..engine.broadcasts.len()).any(|index| {
        let entry = engine.broadcasts.entry(index).expect("entry");
        entry.uuid == UNIT && entry.keys == vec![UNIT_VOLUME_KEY]
    });
    assert!(!still_there, "detaching the track unregisters the parameter broadcast");
}

#[test]
fn a_device_param_automation_rebind_keeps_its_ui_broadcast_alive() {
    // A device param's automated value drives a UI broadcast at its field address (the knob animates). Every
    // automation edit re-observes the device's params (rebind_one). rebind_one held the OLD handles + the device
    // pull alive while re-registering, so the register dedup treated the outgoing slot as the winner and SKIPPED
    // the new one; the sweep then dropped the stale slot, leaving NO live broadcast — the knob froze while audio
    // kept updating (audio reads the handle directly). A fresh load registered once cleanly, which is why
    // save+load "fixed" it. The rebind must leave a LIVE broadcast matching the current handle's slot.
    use super::{DeviceParams, ParamNode};
    const DEV: Uuid = [80u8; 16];
    const TRACK: Uuid = [81u8; 16];
    const REGION: Uuid = [82u8; 16];
    const COL: Uuid = [83u8; 16];
    const EVENT: Uuid = [84u8; 16];
    const PATH: u16 = 11;
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(DEV, "TestEffect", &[(PATH, FieldValue::Float32(0.0))]),
        graph_box(TRACK, "TrackBox", &[
            (2, FieldValue::Pointer(Some(Address::of(DEV, vec![PATH])))),
            (3, FieldValue::Hook)
        ]),
        graph_box(REGION, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TRACK, vec![3])))),
            (2, FieldValue::Pointer(Some(Address::of(COL, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
            (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        graph_box(COL, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(EVENT, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(COL, vec![1])))),
            (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.75))
        ])
    ]);
    let invalidate: Rc<dyn Fn()> = Rc::new(|| {});
    let (handles, field_subs, collections, _armed) = engine.observe_params(DEV, &[alloc::vec![PATH]], &invalidate);
    struct StubSink;
    impl crate::param_automation::ParamSink for StubSink {
        fn set_params(&mut self, _: alloc::vec::Vec<crate::param_automation::ParamHandle>, _: bool) {}
        fn state_ptr(&self) -> u32 { 0 }
    }
    let mut params = DeviceParams {
        device_uuid: DEV, reg: stub_device(DEVICE_KIND_AUDIO_EFFECT), state_ptr: 0,
        sink: ParamNode::Audio(Rc::new(RefCell::new(StubSink))),
        paths: alloc::vec![alloc::vec![PATH]], handles, field_subs, collections,
        observe_subs: Vec::new(), pointer_field_subs: Vec::new(), sidechain_paths: Vec::new(),
        param_hub_sub: None, sample_hub_sub: None, sample_subs: Vec::new(), records: None, tables: None, broadcast_slots: Vec::new(), groove_slots: Vec::new()
    };
    let entry_ptr = |engine: &Engine| (0..engine.broadcasts.len()).find_map(|index| {
        let entry = engine.broadcasts.entry(index).expect("entry");
        (entry.uuid == DEV && entry.keys == vec![PATH] && entry.package_type == crate::broadcast::PACKAGE_FLOAT_ARRAY && entry.alive())
            .then_some(entry.ptr)
    });
    assert!(entry_ptr(&engine).is_some(), "initial bind registers a live broadcast at the param address");
    // An automation edit re-observes the params. The UI broadcast must stay live AND point at the CURRENT slot.
    engine.rebind_one(&mut params, &invalidate, 0.0);
    engine.broadcasts.sweep();
    let live = entry_ptr(&engine).expect("the rebind leaves a LIVE broadcast at the param address");
    let handle_ptr = params.handles[0].broadcast.as_ref().expect("automated handle has a slot").borrow().as_ptr() as u32;
    assert_eq!(live, handle_ptr, "the live broadcast matches the current handle's slot, not a stale dead one");
}

// #567: recording automation grows its region on every frame. Each duration edit re-bound the whole unit (every
// parameter of every device re-observed), with a large WebCLAP plugin about 4 ms per edit on the audio thread.
// A region's timing or mute edit must update the curve in place and only push the values (the light signal).
#[test]
fn a_region_timing_or_mute_edit_updates_the_curve_without_a_rebind() {
    const DEV: Uuid = [90u8; 16];
    const TRACK: Uuid = [91u8; 16];
    const REGION: Uuid = [92u8; 16];
    const COL: Uuid = [93u8; 16];
    const EVENT_A: Uuid = [94u8; 16];
    const EVENT_B: Uuid = [95u8; 16];
    const OTHER_COL: Uuid = [96u8; 16];
    const PATH: u16 = 11;
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(DEV, "TestEffect", &[(PATH, FieldValue::Float32(0.0))]),
        graph_box(TRACK, "TrackBox", &[
            (2, FieldValue::Pointer(Some(Address::of(DEV, vec![PATH])))),
            (3, FieldValue::Hook)
        ]),
        graph_box(REGION, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TRACK, vec![3])))),
            (2, FieldValue::Pointer(Some(Address::of(COL, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
            (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840)),
            (14, FieldValue::Boolean(false))
        ]),
        graph_box(COL, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(EVENT_A, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(COL, vec![1])))),
            (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.25))
        ]),
        graph_box(EVENT_B, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(COL, vec![1])))),
            (10, FieldValue::Int32(1920)), (13, FieldValue::Float32(0.75))
        ]),
        graph_box(OTHER_COL, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)])
    ]);
    let rebinds = Rc::new(Cell::new(0));
    let pushes = Rc::new(Cell::new(0));
    let rebind_count = rebinds.clone();
    let push_count = pushes.clone();
    let invalidate: Rc<dyn Fn()> = Rc::new(move || rebind_count.set(rebind_count.get() + 1));
    super::params::set_params_signal(Some(Rc::new(move || push_count.set(push_count.get() + 1))));
    let (handles, _subs, _collections, _armed) = engine.observe_params(DEV, &[alloc::vec![PATH]], &invalidate);
    super::params::set_params_signal(None);
    let curve = handles[0].track.clone().expect("the parameter is automated");
    let edit = |engine: &mut Engine, key: u16, old: FieldValue, new: FieldValue| {
        engine.graph.transaction(&[Update::Primitive {address: Address::of(REGION, vec![key]), old, new}], &engine.registry)
            .expect("edit the region");
    };
    let matches_a_fresh_bind = |engine: &mut Engine, step: &str| {
        let fresh = build_param_track(&mut engine.graph, DEV, &[PATH], &engine.clip_sequencer).0.expect("a fresh curve");
        for position in [0.0, 500.0, 1200.0, 1600.0, 2500.0, 2900.0, 4000.0, 8000.0] {
            assert_eq!(curve.value_at(position), fresh.value_at(position), "{step}: in place equals a fresh bind at {position}");
        }
    };
    let (bound_rebinds, bound_pushes) = (rebinds.get(), pushes.get());
    assert_eq!(curve.value_at(2500.0), Some(0.75), "inside the region, after the second event");
    edit(&mut engine, 10, FieldValue::Int32(0), FieldValue::Int32(1000));
    assert!(curve.value_at(2500.0).expect("inside the moved region") < 0.75, "the move reached the curve: local 1500");
    matches_a_fresh_bind(&mut engine, "move");
    edit(&mut engine, 11, FieldValue::Int32(3840), FieldValue::Int32(1500));
    matches_a_fresh_bind(&mut engine, "duration");
    edit(&mut engine, 12, FieldValue::Int32(0), FieldValue::Int32(480));
    matches_a_fresh_bind(&mut engine, "loop offset");
    edit(&mut engine, 13, FieldValue::Int32(3840), FieldValue::Int32(960));
    matches_a_fresh_bind(&mut engine, "loop duration");
    edit(&mut engine, 14, FieldValue::Boolean(false), FieldValue::Boolean(true));
    matches_a_fresh_bind(&mut engine, "mute");
    assert_eq!(rebinds.get(), bound_rebinds, "no timing or mute edit re-binds the unit");
    assert_eq!(pushes.get(), bound_pushes + 5, "each edit pushes the values once");
    engine.graph.transaction(&[Update::Pointer {
        address: Address::of(REGION, vec![2]),
        old: Some(Address::of(COL, vec![2])), new: Some(Address::of(OTHER_COL, vec![2]))
    }], &engine.registry).expect("re-target the events");
    assert_eq!(rebinds.get(), bound_rebinds + 1, "a structural edit (another event collection) still re-binds");
}

#[test]
fn a_launched_value_clip_replaces_the_region_automation() {
    const VCLIP: Uuid = [40u8; 16];
    const VCLIP_COLLECTION: Uuid = [41u8; 16];
    const VCLIP_EVENT: Uuid = [42u8; 16];
    let path: Vec<u16> = vec![4];
    let mut graph = BoxGraph::from_boxes(vec![
        graph_box(DEVICE, "RevampDeviceBox", &[]),
        graph_box(TRACK, "TrackBox", &[
            (2, FieldValue::Pointer(Some(Address::of(DEVICE, path.clone())))),
            (3, FieldValue::Hook),
            (super::TRACK_CLIPS_KEY, FieldValue::Hook)
        ]),
        graph_box(REGION, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TRACK, vec![3])))),
            (2, FieldValue::Pointer(Some(Address::of(VCOLLECTION, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
            (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        graph_box(VCOLLECTION, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(EVENT, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VCOLLECTION, vec![1])))),
            (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.7))
        ]),
        // The launchable VALUE clip: one bar long, a single event at 0.9.
        graph_box(VCLIP, "ValueClipBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TRACK, vec![super::TRACK_CLIPS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::of(VCLIP_COLLECTION, vec![2])))),
            (10, FieldValue::Int32(960))
        ]),
        graph_box(VCLIP_COLLECTION, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(VCLIP_EVENT, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VCLIP_COLLECTION, vec![1])))),
            (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.9))
        ])
    ]);
    let sequencer = clip_rc();
    let (curve, _, collections, rebind_uuids) = build_param_track(&mut graph, DEVICE, &path, &sequencer);
    let curve = curve.expect("a targeting track with a region -> a curve");
    assert_eq!(rebind_uuids, vec![REGION, VCLIP], "the region and the value clip are bound for re-binds");
    // Timeline automation resolves while nothing is launched.
    assert_eq!(curve.value_at(0.0), Some(0.7));
    // Launching the clip replaces the timeline value (the section starts at the queried position).
    sequencer.borrow_mut().schedule_play(TRACK, VCLIP);
    assert_eq!(curve.value_at(0.0), Some(0.9));
    // The clip's curve reads modulo ITS duration while it keeps playing.
    assert_eq!(curve.value_at(1920.0), Some(0.9));
    // A scheduled stop hands back to the timeline at the boundary.
    sequencer.borrow_mut().schedule_stop(TRACK);
    assert_eq!(curve.value_at(3840.0), Some(0.7));
    assert!(!collections.is_empty());
}

#[test]
fn build_param_track_resolves_the_full_field_path_at_any_depth() {
    // A three-level path — deeper than the old packed u32 key could ever represent — resolves the track.
    let deep = [16u16, 5, 10];
    let mut graph = deep_automation_graph(&deep);
    let (curve, track_uuid, collections, _) = build_param_track(&mut graph, DEVICE, &deep, &clip_rc());
    let curve = curve.expect("the parameter at the deep path has an automation track");
    assert_eq!(track_uuid, Some(TRACK), "the targeting track is found (its region hub is then watched)");
    assert_eq!(collections.len(), 1, "its one value region's collection is observed");
    assert_eq!(curve.value_at(0.0), Some(0.7), "and the curve reads its event through that path");
    // A different path on the same device has no track.
    let (none, _, _, _) = build_param_track(&mut graph, DEVICE, &[16, 5, 11], &clip_rc());
    assert!(none.is_none(), "an unbound path has no automation track");
}

#[test]
fn a_suspended_lane_reads_the_parameter_field_and_the_curve_returns_after_the_transport_stops() {
    // #347: a hand on the knob (or a CC) bypasses that parameter's automation WHOLE for as long as the
    // transport runs, so the manual value is heard at once instead of fighting the curve. Cleared on
    // pause / stop / stopRecording, so the next PLAY reads the curve again.
    let path = [5u16];
    let mut graph = deep_automation_graph(&path);
    let (curve, _, _, _) = build_param_track(&mut graph, DEVICE, &path, &clip_rc());
    let handle = crate::param_automation::ParamHandle {
        id: 0,
        field: Rc::new(core::cell::Cell::new(0.2)),
        kind: abi::PARAM_KIND_FLOAT,
        track: curve,
        modulation: None,
        last: Rc::new(core::cell::Cell::new(f32::NAN)),
        last_modulation: Rc::new(core::cell::Cell::new(f32::NAN)),
        broadcast: None
    };
    assert_eq!(handle.resolve(0.0).0, 0.7, "the curve rules while no hand is on the parameter");
    unsafe { crate::SUSPENDED_AUTOMATION.get() }.push(TRACK);
    let (value, kind, _) = handle.resolve(0.0);
    assert_eq!(value, 0.2, "the suspended lane reads the parameter's own field");
    assert_eq!(kind, abi::PARAM_KIND_FLOAT, "and reports the field's kind, not a unit value");
    unsafe { crate::SUSPENDED_AUTOMATION.get() }.clear();
    assert_eq!(handle.resolve(0.0).0, 0.7, "and the curve is back on the next run");
}

// A suspended lane bypasses the CURVE only. Modulation is summed beside it and must keep moving, else a hand
// on an automated + modulated parameter would freeze its modulators too.
#[test]
fn a_suspended_lane_still_receives_its_modulation() {
    use crate::modulation::{BoundModulation, MacroState, ModulationChain, ModulatorKind, ModulatorState};
    let path = [5u16];
    let mut graph = deep_automation_graph(&path);
    let (curve, _, _, _) = build_param_track(&mut graph, DEVICE, &path, &clip_rc());
    let state = Rc::new(ModulatorState::of(ModulatorKind::Macro(MacroState::new())));
    state.bipolar.set(false);
    let chain: ModulationChain = Rc::from(alloc::vec![crate::modulation::BoundTerm::from(BoundModulation {
        modulator: state, depth: Rc::new(core::cell::Cell::new(0.5)),
        depth_handle: None, enabled: Rc::new(core::cell::Cell::new(true))
    })]);
    let handle = crate::param_automation::ParamHandle {
        id: 0, field: Rc::new(core::cell::Cell::new(0.2)), kind: abi::PARAM_KIND_FLOAT, track: curve,
        modulation: Some(chain), last: Rc::new(core::cell::Cell::new(f32::NAN)),
        last_modulation: Rc::new(core::cell::Cell::new(f32::NAN)),
        broadcast: None
    };
    let (_, _, playing) = handle.resolve(0.0);
    unsafe { crate::SUSPENDED_AUTOMATION.get() }.push(TRACK);
    let (value, _, suspended) = handle.resolve(0.0);
    assert_eq!(value, 0.2, "the curve is bypassed");
    assert!(!suspended.is_nan(), "the modulation still contributes");
    assert_eq!(suspended, playing, "and contributes exactly as much as before");
    unsafe { crate::SUSPENDED_AUTOMATION.get() }.clear();
}

// The UI reads `[0]` of the broadcast slot as the automated value, NaN meaning "no curve applies, show the
// storage value". A suspended lane must publish NaN, else the knob would sit at a frozen automated value while
// the sound follows the hand.
#[test]
fn a_suspended_lane_publishes_no_automated_value_to_the_ui() {
    let path = [5u16];
    let mut graph = deep_automation_graph(&path);
    let (curve, _, _, _) = build_param_track(&mut graph, DEVICE, &path, &clip_rc());
    let slot = engine_env::telemetry::broadcast_slot(2);
    let handle = crate::param_automation::ParamHandle {
        id: 0, field: Rc::new(core::cell::Cell::new(0.2)), kind: abi::PARAM_KIND_FLOAT, track: curve,
        modulation: None, last: Rc::new(core::cell::Cell::new(f32::NAN)),
        last_modulation: Rc::new(core::cell::Cell::new(f32::NAN)),
        broadcast: Some(slot.clone())
    };
    handle.resolve(0.0);
    assert_eq!(slot.borrow()[0], 0.7, "the curve's value reaches the knob while the curve rules");
    unsafe { crate::SUSPENDED_AUTOMATION.get() }.push(TRACK);
    handle.resolve(0.0);
    assert!(slot.borrow()[0].is_nan(), "a suspended lane sends the knob back to its storage value");
    unsafe { crate::SUSPENDED_AUTOMATION.get() }.clear();
    handle.resolve(0.0);
    assert_eq!(slot.borrow()[0], 0.7, "and the automated value returns with the curve");
}

// The parameter binding is rebuilt on every automation edit, which is constant while recording. The
// suspension is keyed by lane uuid in its own cell precisely so a rebind cannot drop it.
#[test]
fn a_rebound_parameter_stays_under_manual_control() {
    let path = [5u16];
    let mut graph = deep_automation_graph(&path);
    let (curve, _, _, _) = build_param_track(&mut graph, DEVICE, &path, &clip_rc());
    unsafe { crate::SUSPENDED_AUTOMATION.get() }.push(TRACK);
    assert!(curve.expect("curve").is_suspended());
    let (rebound, _, _, _) = build_param_track(&mut graph, DEVICE, &path, &clip_rc());
    assert!(rebound.expect("rebound curve").is_suspended(), "the fresh binding is still under the hand");
    unsafe { crate::SUSPENDED_AUTOMATION.get() }.clear();
}

// The suspension must never outlive the run that created it. These are the same three exits that clear the
// ignored note regions, and a fourth exit added without clearing would strand a parameter under manual control.
#[test]
fn every_transport_exit_drops_the_manual_control() {
    let mut engine = engine_with_devices();
    let suspend = || unsafe { crate::SUSPENDED_AUTOMATION.get() }.push(TRACK);
    let suspended = || !unsafe { crate::SUSPENDED_AUTOMATION.get() }.is_empty();
    suspend();
    engine.pause();
    assert!(!suspended(), "pause drops it");
    suspend();
    engine.stop();
    assert!(!suspended(), "stop drops it");
    suspend();
    engine.is_recording = true;
    engine.stop_recording();
    assert!(!suspended(), "ending a recording drops it");
}

// #537: the UI sees the engine stop only a frame later, so a write in between still sends a suspension. The
// stopped engine must refuse it, else the lane would ignore its curve through the whole next playback.
#[test]
fn a_suspension_reaching_the_stopped_engine_is_ignored() {
    let mut engine = engine_with_devices();
    let suspended = || !unsafe { crate::SUSPENDED_AUTOMATION.get() }.is_empty();
    engine.play();
    engine.stop();
    engine.suspend_automation(TRACK);
    assert!(!suspended(), "a write after stop leaves the curve in charge");
    engine.play();
    assert!(!suspended(), "and the next playback reads the curve");
    engine.suspend_automation(TRACK);
    assert!(suspended(), "a write while playing still takes over");
    unsafe { crate::SUSPENDED_AUTOMATION.get() }.clear();
}

#[test]
fn build_param_track_resolves_only_the_targeting_track_among_unrelated_ones() {
    // Two automation chains on ONE device at DIFFERENT parameter paths. The targeted (incoming-pointer)
    // lookup must resolve each parameter to its OWN track and ONLY that track's value regions — never the
    // other chain's. This is the behaviour the find_all_by_name scans had; it must survive the rewrite.
    const TRACK_B: Uuid = [18u8; 16];
    const REGION_B: Uuid = [17u8; 16];
    const VCOLLECTION_B: Uuid = [16u8; 16];
    const EVENT_B: Uuid = [15u8; 16];
    let path_a = [5u16];
    let path_b = [6u16];
    let chain = |track: Uuid, region: Uuid, collection: Uuid, event: Uuid, path: &[u16], value: f32| vec![
        graph_box(track, "TrackBox", &[
            (2, FieldValue::Pointer(Some(Address::of(DEVICE, path.to_vec())))),
            (3, FieldValue::Hook)
        ]),
        graph_box(region, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(track, vec![3])))),
            (2, FieldValue::Pointer(Some(Address::of(collection, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)), (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        graph_box(collection, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(event, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(collection, vec![1])))), (10, FieldValue::Int32(0)), (13, FieldValue::Float32(value))
        ])
    ];
    let mut boxes = vec![graph_box(DEVICE, "RevampDeviceBox", &[])];
    boxes.extend(chain(TRACK, REGION, VCOLLECTION, EVENT, &path_a, 0.7));
    boxes.extend(chain(TRACK_B, REGION_B, VCOLLECTION_B, EVENT_B, &path_b, 0.3));
    let mut graph = BoxGraph::from_boxes(boxes);

    let (curve_a, track_a, cols_a, _) = build_param_track(&mut graph, DEVICE, &path_a, &clip_rc());
    assert_eq!(track_a, Some(TRACK), "param A resolves to its own track");
    assert_eq!(cols_a.len(), 1, "param A observes ONLY its own track's value region");
    assert_eq!(curve_a.expect("curve A").value_at(0.0), Some(0.7));

    let (curve_b, track_b, cols_b, _) = build_param_track(&mut graph, DEVICE, &path_b, &clip_rc());
    assert_eq!(track_b, Some(TRACK_B), "param B resolves to the OTHER track");
    assert_eq!(cols_b.len(), 1, "param B observes ONLY its own track's value region");
    assert_eq!(curve_b.expect("curve B").value_at(0.0), Some(0.3));
}

#[test]
fn param_curve_holds_boundary_values_around_and_between_regions() {
    // Two value regions on one track: A spans [0,100) holding 0.2, B spans [200,300) holding 0.8.
    // `ParamCurve::value_at` must (TS `TrackBoxAdapter.valueAt`): before the first region read its
    // INCOMING value; inside a region read its curve; OUTSIDE a region (the gap after it, or past the
    // last) HOLD that region's OUTGOING value — never jump to the next region early or fall back.
    const REGION_A: Uuid = [20u8; 16];
    const COLL_A: Uuid = [21u8; 16];
    const EVENT_A: Uuid = [22u8; 16];
    const REGION_B: Uuid = [23u8; 16];
    const COLL_B: Uuid = [24u8; 16];
    const EVENT_B: Uuid = [25u8; 16];
    let path = [5u16];
    // One constant-value region: events collection with a single event (held) at local 0.
    let region = |region: Uuid, collection: Uuid, event: Uuid, position: i32, value: f32| vec![
        graph_box(region, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TRACK, vec![3])))),
            (2, FieldValue::Pointer(Some(Address::of(collection, vec![2])))),
            (10, FieldValue::Int32(position)), (11, FieldValue::Int32(100)), (12, FieldValue::Int32(0)), (13, FieldValue::Int32(0))
        ]),
        graph_box(collection, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(event, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(collection, vec![1])))), (10, FieldValue::Int32(0)), (13, FieldValue::Float32(value))
        ])
    ];
    let mut boxes = vec![
        graph_box(DEVICE, "RevampDeviceBox", &[]),
        graph_box(TRACK, "TrackBox", &[(2, FieldValue::Pointer(Some(Address::of(DEVICE, path.to_vec())))), (3, FieldValue::Hook)])
    ];
    boxes.extend(region(REGION_A, COLL_A, EVENT_A, 0, 0.2));
    boxes.extend(region(REGION_B, COLL_B, EVENT_B, 200, 0.8));
    let mut graph = BoxGraph::from_boxes(boxes);
    let curve = build_param_track(&mut graph, DEVICE, &path, &clip_rc()).0.expect("two regions -> a curve");

    assert_eq!(curve.value_at(-10.0), Some(0.2), "before the first region: its incoming value");
    assert_eq!(curve.value_at(50.0), Some(0.2), "inside region A");
    assert_eq!(curve.value_at(150.0), Some(0.2), "in the gap after A: A's HELD outgoing value, not B's");
    assert_eq!(curve.value_at(250.0), Some(0.8), "inside region B");
    assert_eq!(curve.value_at(500.0), Some(0.8), "past the last region: B's HELD outgoing value");
}

#[test]
fn build_param_track_resolves_a_scriptable_devices_child_parameter() {
    // A scriptable device's @param is a WerkstattParameterBox CHILD under the device's `parameters` hub
    // (key 11); a Value track automating it targets the CHILD's `value` field (key 4) — NOT a field on the
    // device box. `observe_script_params` binds `(child, [4])`, so `build_param_track` must resolve the
    // child's automation exactly as it does a fixed device field. This is the param-hub reuse claim.
    const CHILD: Uuid = [42u8; 16];
    let mut graph = BoxGraph::from_boxes(vec![
        graph_box(DEVICE, "WerkstattDeviceBox", &[(11, FieldValue::Hook)]),
        graph_box(CHILD, "WerkstattParameterBox", &[
            (1, FieldValue::Pointer(Some(Address::of(DEVICE, vec![11])))), // owner -> device.parameters
            (3, FieldValue::Int32(0)),                                     // declaration index
            (4, FieldValue::Float32(0.3))                                  // static value (ignored when automated)
        ]),
        graph_box(TRACK, "TrackBox", &[
            (2, FieldValue::Pointer(Some(Address::of(CHILD, vec![4])))),   // target -> the CHILD's value field
            (3, FieldValue::Hook)
        ]),
        graph_box(REGION, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TRACK, vec![3])))),
            (2, FieldValue::Pointer(Some(Address::of(VCOLLECTION, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)), (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        graph_box(VCOLLECTION, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(EVENT, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VCOLLECTION, vec![1])))), (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.7))
        ])
    ]);
    let (curve, track_uuid, collections, _) = build_param_track(&mut graph, CHILD, &[4], &clip_rc());
    assert_eq!(track_uuid, Some(TRACK), "the track targeting the child's value field is found");
    assert_eq!(collections.len(), 1, "its one value region's collection is observed");
    assert_eq!(curve.expect("child param has an automation curve").value_at(0.0), Some(0.7),
        "the unit automation value reaches the child param (the bridge then maps it via the @param)");
}

#[test]
fn a_field_edit_raises_the_light_signal_and_an_attach_the_heavy_one() {
    // A knob drag (a Primitive field update) must NOT trigger the automation re-bind machinery: it raises
    // the LIGHT params signal (one value push at reconcile). Attaching a Value TRACK is structural and
    // keeps the heavy automation signal.
    const DEV: Uuid = [40u8; 16];
    const ATRACK: Uuid = [41u8; 16];
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(DEV, "TestEffect", &[(10, FieldValue::Float32(0.5))]),
        graph_box(ATRACK, "TrackBox", &[(2, FieldValue::Pointer(None)), (3, FieldValue::Hook)])
    ]);
    use core::cell::Cell;
    let params_flag = Rc::new(Cell::new(false));
    let automation_flag = Rc::new(Cell::new(false));
    let light = params_flag.clone();
    super::set_params_signal(Some(Rc::new(move || light.set(true))));
    let heavy = automation_flag.clone();
    let invalidate: Rc<dyn Fn()> = Rc::new(move || heavy.set(true));
    let (_handle, subs, collections, _) = engine.observe_param(DEV, &[10], 0, &invalidate);
    super::set_params_signal(None);
    params_flag.set(false); // the catch-up fired the light signal; only the EDITS below matter
    automation_flag.set(false);
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(DEV, vec![10]),
        old: FieldValue::Float32(0.5), new: FieldValue::Float32(0.75)
    }], &engine.registry).expect("field edit");
    assert!(params_flag.get(), "a plain value edit raises the LIGHT signal");
    assert!(!automation_flag.get(), "and must NOT trigger the automation re-bind");
    params_flag.set(false);
    engine.graph.transaction(&[Update::Pointer {
        address: Address::of(ATRACK, vec![2]),
        old: None, new: Some(Address::of(DEV, vec![10]))
    }], &engine.registry).expect("track attach");
    assert!(automation_flag.get(), "an automation ATTACH raises the heavy signal");
    for sub in subs {
        engine.graph.unsubscribe(sub);
    }
    for collection in collections {
        collection.terminate(&mut engine.graph);
    }
}

#[test]
fn adding_an_effect_to_the_output_unit_wires_it_live() {
    // The output unit is structurally a terminal bus (sum -> fx -> strip): it must reconcile like any bus so a
    // LIVE effect add is wired into the running master chain, not silently dropped until the next save + reload.
    // Regression for "a compressor/gate added to the master output does nothing until reload".
    use super::{UNIT_OUTPUT_KEY, BUS_ENABLED_KEY};
    let _ = UNIT_OUTPUT_KEY;
    const OUT_UNIT: Uuid = [70u8; 16];
    const OUT_BUS: Uuid = [71u8; 16];
    const FX: Uuid = [72u8; 16];
    const TYPE_KEY: u16 = 1; // AudioUnitBox `type`; "output" marks THE terminal master unit
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(OUT_UNIT, "AudioUnitBox", &[
            (TYPE_KEY, FieldValue::String("output".into())),
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(OUT_BUS, "AudioBusBox", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(OUT_UNIT, vec![UNIT_INPUT_KEY])))),
            (6, FieldValue::Hook),
            (BUS_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(FX, "TestEffect", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(OUT_UNIT, vec![UNIT_AUDIO_KEY])))),
            (EFFECT_INDEX_KEY, FieldValue::Int32(0))
        ])
    ]);
    // Drive the production reconcile loop: the output unit enters via the audio-units membership add.
    engine.unit_changes.borrow_mut().added.push(OUT_UNIT);
    engine.reconcile_units();
    let unit = engine.audio_units.iter().find(|unit| unit.unit == OUT_UNIT)
        .expect("the output unit reconciles like a normal bus unit (not a static singleton)");
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Bus(bus) => {
            // The master sum is shared (`sum_node` is None so a teardown never removes it); the live-added
            // effect is a chain member wired between the shared sum and the strip.
            assert!(bus.sum_node.is_none(), "the output unit reuses the shared master sum");
            assert_eq!(bus.audio.len(), 1, "the live-added output effect is built into the chain");
            assert!(bus.edges.len() >= 2, "the effect + strip are wired ({} edges)", bus.edges.len());
        }
        _ => panic!("expected the output unit to reconcile as a Bus")
    }
    // And the terminal wiring: `render` reads the output unit's strip output, not the raw master sum.
    assert!(engine.output_bus.is_some(), "the output unit republished its strip as the render buffer");
}

#[test]
fn an_effect_composite_on_the_output_unit_is_realized() {
    // A bus / output chain must build composites through the same member path as every other chain.
    // Regression for "a Frequency Split added to the output bus is inert: no spectrum, band solo does nothing"
    // — the old bus builder resolved plugin effects only and silently skipped composite boxes.
    use super::BUS_ENABLED_KEY;
    const OUT_UNIT: Uuid = [80u8; 16];
    const OUT_BUS: Uuid = [81u8; 16];
    const BUS_COMP: Uuid = [82u8; 16];
    const BUS_ENTRY: Uuid = [83u8; 16];
    const TYPE_KEY: u16 = 1;
    let mut engine = engine_with_composite();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(OUT_UNIT, "AudioUnitBox", &[
            (TYPE_KEY, FieldValue::String("output".into())),
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(OUT_BUS, "AudioBusBox", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(OUT_UNIT, vec![UNIT_INPUT_KEY])))),
            (6, FieldValue::Hook),
            (BUS_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(BUS_COMP, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(OUT_UNIT, vec![UNIT_AUDIO_KEY])))),
            (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
            (DEVICE_ENABLED_KEY, FieldValue::Boolean(true)),
            (ENTRIES_FIELD, FieldValue::Hook),
            (INPUT_TAP_FIELD, FieldValue::Hook),
            (DRY_KEY, FieldValue::Float32(f32::NEG_INFINITY)),
            (WET_KEY, FieldValue::Float32(0.0))
        ]),
        graph_box(BUS_ENTRY, "TestCompositeCell", &[
            (ENTRY_COMPOSITE_KEY, FieldValue::Pointer(Some(Address::of(BUS_COMP, vec![ENTRIES_FIELD])))),
            (ENTRY_CHAIN_FIELD, FieldValue::Hook),
            (ENTRY_INDEX_KEY, FieldValue::Int32(0)),
            (ENTRY_LABEL_KEY, FieldValue::String("A".to_string())),
            (ENTRY_GAIN_KEY, FieldValue::Float32(0.0)),
            (ENTRY_PAN_KEY, FieldValue::Float32(0.0)),
            (ENTRY_MUTE_KEY, FieldValue::Boolean(false)),
            (ENTRY_SOLO_KEY, FieldValue::Boolean(false))
        ])
    ]);
    engine.unit_changes.borrow_mut().added.push(OUT_UNIT);
    engine.reconcile_units();
    let unit = engine.audio_units.iter().find(|unit| unit.unit == OUT_UNIT).expect("output unit");
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Bus(bus) => {
            assert_eq!(bus.audio.len(), 1, "the composite is built into the master chain");
            let member = &bus.audio[0];
            assert!(matches!(member.proc, ProcHandle::EffectComposite(_)),
                "the member is the realized composite, not silently skipped");
            assert!(member.input_node.is_some(), "the chain enters at the composite's distributor");
            assert!(bus.edges.len() >= 2, "sum -> composite -> strip are wired ({} edges)", bus.edges.len());
            if let ProcHandle::EffectComposite(binding) = &member.proc {
                assert_eq!(binding.entry_count(), 1, "the composite's entry is built");
            }
        }
        _ => panic!("expected the output unit to reconcile as a Bus")
    }
    // A composite is the engine's own: the host is never asked for a device module of its type (it answered
    // "no device module for 'FrequencySplitBox'" for every composite in a chain, opendaw.community 2026-12-10).
    assert_eq!(engine.take_device_request(), None, "no module request for a composite");
}

#[test]
fn a_pointer_head_field_observation_tracks_the_target_box_and_the_repoint() {
    // The Zeitgeist shape: the device observes `[10, 10]` / `[10, 11]`, where key 10 on its own box is
    // the `groove` POINTER to a GrooveShuffleBox carrying `amount` (10) and `duration` (11). The engine
    // must deliver the TARGET box's values (catch-up + edits) and re-resolve on a repoint / clear.
    const ZDEV: Uuid = [40u8; 16];
    const GROOVE_A: Uuid = [41u8; 16];
    const GROOVE_B: Uuid = [42u8; 16];
    let mut engine = Engine::new(48_000.0);
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(ZDEV, "ZeitgeistDeviceBox", &[(10, FieldValue::Pointer(Some(Address::box_of(GROOVE_A))))]),
        graph_box(GROOVE_A, "GrooveShuffleBox", &[(10, FieldValue::Float32(0.6)), (11, FieldValue::Int32(480))]),
        graph_box(GROOVE_B, "GrooveShuffleBox", &[(10, FieldValue::Float32(0.25)), (11, FieldValue::Int32(960))])
    ]);
    let reg = crate::DeviceReg {field_changed_index: 7, ..stub_device(abi::DEVICE_KIND_MIDI_EFFECT)};
    let paths = vec![
        crate::FieldObs {path: vec![10, 10], target_key: 0},
        crate::FieldObs {path: vec![10, 11], target_key: 0}
    ];
    let deliveries = || core::mem::take(unsafe { crate::FIELD_DELIVERIES.get() });
    deliveries();
    let base = engine.graph.subscription_count();
    let (subs, pointer_subs) = engine.observe_fields(ZDEV, reg, 0, &paths);
    assert_eq!(deliveries(), vec![
        (0, abi::FIELD_KIND_FLOAT, 0.6f32.to_bits(), 0),
        (1, abi::FIELD_KIND_INT, 480, 0)
    ], "catch-up delivers the CONNECTED groove box's values across the pointer");
    let edit = |engine: &mut Engine, uuid: Uuid, key: u16, old: FieldValue, new: FieldValue|
        engine.graph.transaction(&[Update::Primitive {address: Address::of(uuid, vec![key]), old, new}],
            &engine.registry).expect("edit");
    edit(&mut engine, GROOVE_A, 10, FieldValue::Float32(0.6), FieldValue::Float32(0.9));
    assert_eq!(deliveries(), vec![(0, abi::FIELD_KIND_FLOAT, 0.9f32.to_bits(), 0)],
        "a target field edit is delivered live");
    let repoint = |engine: &mut Engine, old: Option<Address>, new: Option<Address>|
        engine.graph.transaction(&[Update::Pointer {address: Address::of(ZDEV, vec![10]), old, new}],
            &engine.registry).expect("repoint");
    repoint(&mut engine, Some(Address::box_of(GROOVE_A)), Some(Address::box_of(GROOVE_B)));
    assert_eq!(deliveries(), vec![
        (0, abi::FIELD_KIND_FLOAT, 0.25f32.to_bits(), 0),
        (1, abi::FIELD_KIND_INT, 960, 0)
    ], "a repoint delivers the NEW target's values");
    edit(&mut engine, GROOVE_A, 10, FieldValue::Float32(0.9), FieldValue::Float32(0.1));
    assert_eq!(deliveries(), vec![], "the old target is no longer observed");
    edit(&mut engine, GROOVE_B, 11, FieldValue::Int32(960), FieldValue::Int32(1920));
    assert_eq!(deliveries(), vec![(1, abi::FIELD_KIND_INT, 1920, 0)], "the new target's edits are delivered");
    repoint(&mut engine, Some(Address::box_of(GROOVE_B)), None);
    assert_eq!(deliveries(), vec![], "an unbound pointer delivers nothing (the device keeps its last values)");
    edit(&mut engine, GROOVE_B, 11, FieldValue::Int32(1920), FieldValue::Int32(480));
    assert_eq!(deliveries(), vec![], "no target, no delivery");
    for sub in subs {
        engine.graph.unsubscribe(sub);
    }
    for cell in pointer_subs {
        if let Some(sub) = cell.take() {
            engine.graph.unsubscribe(sub);
        }
    }
    assert_eq!(engine.graph.subscription_count(), base, "teardown releases every observation (no leak)");
}

#[test]
fn an_unwired_send_goes_silent_instead_of_looping_the_stale_buffer() {
    // The send's source chain tears down (tap = None): the send must CLEAR its input, not keep summing
    // the last frozen buffer into the target bus forever (an audible stuck loop).
    use engine_env::audio_buffer::shared_audio_buffer;
    use engine_env::process_info::ProcessInfo;
    use engine_env::processor::Processor;
    const SEND: Uuid = [30u8; 16];
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(SEND, "AuxSendBox", &[
            (super::SEND_TARGET_KEY, FieldValue::Pointer(None)),
            (super::SEND_GAIN_KEY, FieldValue::Float32(0.0)),
            (super::SEND_PAN_KEY, FieldValue::Float32(0.0))
        ])
    ]);
    use engine_env::audio_generator::AudioGenerator;
    let mark = super::DirtyMark {units: Rc::new(RefCell::new(Vec::new())), unit: SEND};
    let invalidate: Rc<dyn Fn()> = Rc::new(|| {});
    let mut send = engine.build_send(SEND, &mark, &invalidate);
    let tap_buffer = shared_audio_buffer();
    {
        let mut buffer = tap_buffer.borrow_mut();
        for index in 0..engine_env::RENDER_QUANTUM {
            buffer.left[index] = 1.0;
            buffer.right[index] = 1.0;
        }
    }
    engine.resolve_one_send(&mut send, &Some((engine.master_id, tap_buffer)));
    send.proc.borrow_mut().process(&ProcessInfo {blocks: &[]});
    let wired = send.proc.borrow().audio_output().borrow().left[0];
    assert!(wired.abs() > 0.5, "the wired send passes the tap (got {wired})");
    // The chain is torn down: the tap vanishes. The send must output SILENCE now.
    engine.resolve_one_send(&mut send, &None);
    send.proc.borrow_mut().process(&ProcessInfo {blocks: &[]});
    let after = send.proc.borrow().audio_output().borrow().left[0];
    assert_eq!(after, 0.0, "an unwired send is silent, not a stale-buffer loop");
    engine.teardown_send(send);
}

#[test]
fn a_send_reads_its_routing_and_marks_the_unit_on_change() {
    // routing (4) decides the tap: Pre = the unit's pre-strip buffer, Post = its strip output. The binding
    // catches the stored value up on build and an edit re-enqueues the owning unit so `resolve_sends` rewires.
    const SEND_PRE: Uuid = [31u8; 16];
    const SEND_POST: Uuid = [32u8; 16];
    const SEND_DEFAULT: Uuid = [33u8; 16];
    let mut engine = engine_with_devices();
    let send_box = |uuid: Uuid, routing: Option<i32>| {
        let mut fields = vec![
            (super::SEND_TARGET_KEY, FieldValue::Pointer(None)),
            (super::SEND_GAIN_KEY, FieldValue::Float32(0.0)),
            (super::SEND_PAN_KEY, FieldValue::Float32(0.0))
        ];
        if let Some(routing) = routing {
            fields.push((super::SEND_ROUTING_KEY, FieldValue::Int32(routing)));
        }
        graph_box(uuid, "AuxSendBox", &fields)
    };
    engine.graph = BoxGraph::from_boxes(vec![send_box(SEND_PRE, Some(0)), send_box(SEND_POST, Some(1)), send_box(SEND_DEFAULT, None)]);
    let units = Rc::new(RefCell::new(Vec::new()));
    let mark = super::DirtyMark {units: units.clone(), unit: UNIT};
    let invalidate: Rc<dyn Fn()> = Rc::new(|| {});
    let pre = engine.build_send(SEND_PRE, &mark, &invalidate);
    let post = engine.build_send(SEND_POST, &mark, &invalidate);
    let default = engine.build_send(SEND_DEFAULT, &mark, &invalidate);
    assert_eq!(pre.routing.get(), 0, "a stored Pre is caught up");
    assert_eq!(post.routing.get(), super::SEND_ROUTING_POST, "a stored Post is caught up");
    assert_eq!(default.routing.get(), super::SEND_ROUTING_POST, "a missing field defaults to Post (the schema default)");
    assert!(units.borrow().is_empty(), "the build itself enqueues nothing");
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(SEND_PRE, vec![super::SEND_ROUTING_KEY]),
        old: FieldValue::Int32(0), new: FieldValue::Int32(1)
    }], &engine.registry).expect("edit routing");
    assert_eq!(pre.routing.get(), super::SEND_ROUTING_POST, "an edit updates the binding");
    assert_eq!(*units.borrow(), vec![UNIT], "an edit enqueues the owning unit for a rewire");
    engine.teardown_send(pre);
    engine.teardown_send(post);
    engine.teardown_send(default);
}

#[test]
fn rebinding_strip_automation_does_not_leak_subscriptions() {
    // A Value track automates the UNIT's volume (key 12). `bind_strip_automation` re-runs on every real
    // automation change; each pass must terminate the previous pass's ValueCollections, else their hub /
    // event / curve observers accumulate in the graph for the session.
    const VTRACK: Uuid = [20u8; 16];
    const VREGION: Uuid = [21u8; 16];
    const VCOLL: Uuid = [22u8; 16];
    const VEVENT: Uuid = [23u8; 16];
    let mut engine = engine_with_devices();
    let mut boxes = vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook), (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))
        ])
    ];
    boxes.extend(vec![
        graph_box(VTRACK, "TrackBox", &[
            (2, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_VOLUME_KEY])))),
            (3, FieldValue::Hook)
        ]),
        graph_box(VREGION, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VTRACK, vec![3])))),
            (2, FieldValue::Pointer(Some(Address::of(VCOLL, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)), (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        graph_box(VCOLL, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(VEVENT, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VCOLL, vec![1])))), (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.5))
        ])
    ]);
    engine.graph = BoxGraph::from_boxes(boxes);
    let mut unit = engine.build_unit(UNIT);
    engine.bind_strip_automation(&mut unit);
    let baseline = engine.graph.subscription_count();
    for _ in 0..3 {
        engine.bind_strip_automation(&mut unit);
    }
    assert_eq!(engine.graph.subscription_count(), baseline,
        "repeated strip-automation rebinds must not grow the graph's observer count");
    let with_unit = baseline;
    engine.teardown_unit(unit);
    assert!(engine.graph.subscription_count() < with_unit,
        "teardown released the strip observers (count must drop below the bound state)");
}

#[test]
fn a_value_track_on_the_mute_field_installs_the_strip_mute_automation() {
    // #305: a Value track targeting the UNIT's mute (key 14) must install the strip's mute automation source, so an
    // automated mute is applied (and broadcast to the UI). Before the fix `bind_strip_automation` only observed
    // volume/panning, so the mute curve was never bound and the automation did nothing.
    const VTRACK: Uuid = [30u8; 16];
    const VREGION: Uuid = [31u8; 16];
    const VCOLL: Uuid = [32u8; 16];
    const VEVENT: Uuid = [33u8; 16];
    let mut engine = engine_with_devices();
    let mut boxes = vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook), (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))
        ])
    ];
    boxes.extend(vec![
        graph_box(VTRACK, "TrackBox", &[
            (2, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_MUTE_KEY])))),
            (3, FieldValue::Hook)
        ]),
        graph_box(VREGION, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VTRACK, vec![3])))),
            (2, FieldValue::Pointer(Some(Address::of(VCOLL, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)), (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        graph_box(VCOLL, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(VEVENT, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VCOLL, vec![1])))), (10, FieldValue::Int32(0)), (13, FieldValue::Float32(1.0))
        ])
    ]);
    engine.graph = BoxGraph::from_boxes(boxes);
    let mut unit = engine.build_unit(UNIT);
    engine.bind_strip_automation(&mut unit);
    let muted_at_zero = {
        let mute_source = unit.strip_automation.mute.borrow();
        let mute_source = mute_source.as_ref().expect("a mute value track installs the strip mute automation source");
        mute_source(0.0, true, 0) >= 0.5
    };
    assert!(muted_at_zero, "the mute curve (event 1.0) resolves to muted at position 0");
    engine.teardown_unit(unit);
}

#[test]
fn update_positions_gate_on_transporting_blocks() {
    // TS `UpdateClock.process` skips a block without `BlockFlag.transporting`: a PAUSED quantum (the
    // free-running block whose pulse range keeps advancing at a non-song position) must yield NO update
    // positions, so automated parameters HOLD their last value and the UI broadcast stays still (BUG:
    // paused automation kept executing and animating the knobs).
    let paused = [engine_env::block::Block {index: 0, flags: engine_env::block_flags::BlockFlags::create(false, false, false, false),
        p0: 500.0, p1: 505.12, anchor: 500.0, anchor_frame: 0, s0: 0, s1: 128, bpm: 120.0}];
    let playing = [engine_env::block::Block {index: 0, flags: engine_env::block_flags::BlockFlags::create(true, false, true, false),
        p0: 500.0, p1: 505.12, anchor: 500.0, anchor_frame: 0, s0: 0, s1: 128, bpm: 120.0}];
    {
        let pull = unsafe { crate::PULL.get() };
        pull.clock_armed = true;
        pull.blocks = paused.as_ptr();
        pull.block_count = 1;
    }
    assert!(crate::host_first_update_position(500.0).is_infinite(), "a paused quantum yields no update positions");
    assert!(crate::host_next_update_position(500.0).is_infinite(), "a paused quantum never advances the update loop");
    {
        let pull = unsafe { crate::PULL.get() };
        pull.blocks = playing.as_ptr();
    }
    assert_eq!(crate::host_first_update_position(500.0), 500.0, "a transporting quantum keeps the inclusive grid seed");
    assert_eq!(crate::host_next_update_position(500.0), 510.0, "a transporting quantum advances strictly on the grid");
    {
        let pull = unsafe { crate::PULL.get() };
        pull.clock_armed = false;
        pull.blocks = core::ptr::null();
        pull.block_count = 0;
    }
}

// #393: a locate while the transport stands still opens the update clock for exactly ONE quantum, so an
// automated device parameter follows the playhead instead of holding the value it had when playback paused.
#[test]
fn a_paused_locate_opens_the_update_clock_for_one_quantum() {
    let paused = [engine_env::block::Block {index: 0, flags: engine_env::block_flags::BlockFlags::create(false, false, false, false),
        p0: 503.0, p1: 508.12, anchor: 503.0, anchor_frame: 0, s0: 0, s1: 128, bpm: 120.0}];
    {
        let pull = unsafe { crate::PULL.get() };
        pull.clock_armed = true;
        pull.blocks = paused.as_ptr();
        pull.block_count = 1;
    }
    let mut engine = engine_with_devices();
    assert!(!engine.begin_quantum_position(), "nothing was located");
    assert!(crate::host_first_update_position(503.0).is_infinite(), "a paused quantum without a locate holds");
    engine.set_position(1920.0);
    assert!(engine.begin_quantum_position(), "a locate on a standing transport arms the next quantum");
    // The seed is the block start itself: the 10-pulse grid would miss a free-running block that holds no grid point.
    assert_eq!(crate::host_first_update_position(503.0), 503.0, "the located quantum fires at its block start");
    assert!(crate::host_next_update_position(503.0).is_infinite(), "and fires only once");
    assert!(!engine.begin_quantum_position(), "the following quantum holds again");
    assert!(crate::host_first_update_position(503.0).is_infinite(), "one quantum only");
    {
        let pull = unsafe { crate::PULL.get() };
        pull.clock_armed = false;
        pull.blocks = core::ptr::null();
        pull.block_count = 0;
    }
}

#[test]
fn a_locate_while_playing_does_not_arm_the_paused_update() {
    let mut engine = engine_with_devices();
    engine.play();
    engine.set_position(1920.0);
    assert!(!engine.begin_quantum_position(), "a running transport already ticks the update clock");
    engine.pause();
    engine.set_position(960.0);
    engine.play();
    assert!(!engine.begin_quantum_position(), "a locate overtaken by PLAY is dropped");
    engine.pause();
}

#[test]
fn a_paused_locate_delivers_the_automated_value_at_the_new_song_position() {
    const DEV: Uuid = [190u8; 16];
    const VTRACK: Uuid = [191u8; 16];
    const VREGION: Uuid = [192u8; 16];
    const VCOLL: Uuid = [193u8; 16];
    const VEVENT: Uuid = [194u8; 16];
    const VEVENT2: Uuid = [195u8; 16];
    const PATH: u16 = 11;
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(DEV, "RevampDeviceBox", &[]),
        graph_box(VTRACK, "TrackBox", &[
            (2, FieldValue::Pointer(Some(Address::of(DEV, vec![PATH])))),
            (TRACK_TYPE_KEY, FieldValue::Int32(2)),
            (TRACK_REGIONS_KEY, FieldValue::Hook),
            (super::TRACK_CLIPS_KEY, FieldValue::Hook),
            (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(VREGION, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VTRACK, vec![TRACK_REGIONS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::of(VCOLL, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
            (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        graph_box(VCOLL, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(VEVENT, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VCOLL, vec![1])))),
            (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.25))
        ]),
        graph_box(VEVENT2, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VCOLL, vec![1])))),
            (10, FieldValue::Int32(1920)), (13, FieldValue::Float32(0.75))
        ])
    ]);
    let invalidate: Rc<dyn Fn()> = Rc::new(|| {});
    let (handles, ..) = engine.observe_params(DEV, &[alloc::vec![PATH]], &invalidate);
    let paused = [engine_env::block::Block {index: 0, flags: engine_env::block_flags::BlockFlags::create(false, false, false, false),
        p0: 503.0, p1: 508.12, anchor: 503.0, anchor_frame: 0, s0: 0, s1: 128, bpm: 120.0}];
    {
        let pull = unsafe { crate::PULL.get() };
        pull.params = handles;
        pull.clock_armed = true;
        pull.blocks = paused.as_ptr();
        pull.block_count = 1;
    }
    let mut changes = [crate::ParamChange {id: 0, kind: 0, value: 0.0, modulation: 0.0}; 4];
    // What a device's fragment loop does with the quantum: pull the changes at every update position it is given.
    let mut quantum = |engine: &mut Engine| -> Option<f32> {
        engine.begin_quantum_position();
        let position = crate::host_first_update_position(503.0);
        if position.is_infinite() {
            return None;
        }
        let count = crate::update_parameters(position, &mut changes);
        (count > 0).then(|| changes[0].value)
    };
    engine.set_position(960.0);
    let before = quantum(&mut engine).expect("the first locate delivers the curve's value");
    assert!((before - 0.5).abs() < 1.0e-6, "halfway up the ramp the lane reads 0.5, got {before}");
    assert!(quantum(&mut engine).is_none(), "a standing playhead delivers nothing more");
    engine.set_position(2880.0);
    let after = quantum(&mut engine).expect("locating past the ramp delivers the new value");
    assert!((after - 0.75).abs() < 1.0e-6, "past the ramp the lane reads 0.75, got {after}");
    {
        let pull = unsafe { crate::PULL.get() };
        pull.params = Vec::new();
        pull.clock_armed = false;
        pull.blocks = core::ptr::null();
        pull.block_count = 0;
    }
}

// ─────────────────────────────────────────────────────────────────────────────
// EFFECT COMPOSITES: a parallel FX stack as ONE member of an audio chain.
// ─────────────────────────────────────────────────────────────────────────────

const COMP: Uuid = [20u8; 16];
const ENTRY_A: Uuid = [21u8; 16];
const ENTRY_B: Uuid = [22u8; 16];
const ENTRY_C: Uuid = [23u8; 16];
const ENTRY_D: Uuid = [24u8; 16];
const NESTED_A: Uuid = [23u8; 16];
const NESTED_B: Uuid = [24u8; 16];

// The registered field keys, mirroring EFFECT_COMPOSITES in core-wasm/src/engine-modules.ts.
const ENTRIES_FIELD: u16 = 10;
const INPUT_TAP_FIELD: u16 = 11;
const DRY_KEY: u16 = 12;
const WET_KEY: u16 = 13;
const CROSSOVER1_KEY: u16 = 14;
const CROSSOVER2_KEY: u16 = 15;
const CROSSOVER3_KEY: u16 = 16;
const ENTRY_INDEX_KEY: u16 = 3;
const ENTRY_CHAIN_FIELD: u16 = 2;
const ENTRY_LABEL_KEY: u16 = 4;
const ENTRY_GAIN_KEY: u16 = 40;
const ENTRY_PAN_KEY: u16 = 43;
const ENTRY_MUTE_KEY: u16 = 41;
const ENTRY_SOLO_KEY: u16 = 42;
const ENTRY_COMPOSITE_KEY: u16 = 1; // the entry's mandatory `composite` pointer

fn engine_with_composite() -> Engine {
    let mut engine = engine_with_devices();
    engine.register_effect_composite("TestComposite".to_string(), DEVICE_KIND_AUDIO_EFFECT as u8,
        crate::Distributor::Broadcast, ENTRIES_FIELD, ENTRY_INDEX_KEY, ENTRY_CHAIN_FIELD, ENTRY_LABEL_KEY,
        ENTRY_GAIN_KEY, ENTRY_PAN_KEY, ENTRY_MUTE_KEY, ENTRY_SOLO_KEY, 0, DRY_KEY, WET_KEY, INPUT_TAP_FIELD,
        [0, 0, 0]);
    engine
}

fn entry_box(uuid: Uuid, index: i32, label: &str) -> GraphBox {
    graph_box(uuid, "TestCompositeCell", &[
        (ENTRY_COMPOSITE_KEY, FieldValue::Pointer(Some(Address::of(COMP, vec![ENTRIES_FIELD])))),
        (ENTRY_CHAIN_FIELD, FieldValue::Hook),
        (ENTRY_INDEX_KEY, FieldValue::Int32(index)),
        (ENTRY_LABEL_KEY, FieldValue::String(label.to_string())),
        (ENTRY_GAIN_KEY, FieldValue::Float32(0.0)),
        (ENTRY_PAN_KEY, FieldValue::Float32(0.0)),
        (ENTRY_MUTE_KEY, FieldValue::Boolean(false)),
        (ENTRY_SOLO_KEY, FieldValue::Boolean(false))
    ])
}

// A unit whose audio chain holds ONE composite (index 0) with two entries; entry A holds one nested
// effect, entry B is empty (an identity branch). NESTED_B exists but is unattached, so it can join later.
fn fx_composite_graph() -> BoxGraph {
    BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))
        ]),
        graph_box(COMP, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])))),
            (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
            (DEVICE_ENABLED_KEY, FieldValue::Boolean(true)),
            (ENTRIES_FIELD, FieldValue::Hook),
            (INPUT_TAP_FIELD, FieldValue::Hook),
            (DRY_KEY, FieldValue::Float32(f32::NEG_INFINITY)),
            (WET_KEY, FieldValue::Float32(0.0))
        ]),
        entry_box(ENTRY_A, 0, "A"),
        entry_box(ENTRY_B, 1, "B"),
        graph_box(NESTED_A, "TestEffect", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(ENTRY_A, vec![ENTRY_CHAIN_FIELD])))),
            (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
            (DEVICE_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(NESTED_B, "TestEffect", &[
            (HOST_KEY, FieldValue::Pointer(None)),
            (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
            (DEVICE_ENABLED_KEY, FieldValue::Boolean(true))
        ])
    ])
}

// The composite binding of the unit's first audio member.
fn composite_of(unit: &AudioUnitBinding) -> &crate::effect_composite::EffectCompositeBinding {
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Leaf(chain) => match &chain.audio.first().expect("a composite member").proc {
            ProcHandle::EffectComposite(binding) => binding,
            _ => panic!("expected the audio member to be an effect composite")
        },
        _ => panic!("expected a leaf chain")
    }
}

#[test]
fn a_composite_joins_an_audio_chain_as_one_member_wired_distributor_in_mix_out() {
    let mut engine = engine_with_composite();
    engine.graph = fx_composite_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let (instr_node, audio) = leaf_nodes(&unit);
    assert_eq!(audio.len(), 1, "the whole stack is ONE member of the unit chain");
    let (distributor, mix) = {
        let binding = composite_of(&unit);
        assert_eq!(binding.entry_count(), 2, "both entries built");
        (binding.distributor_id, binding.mix_id)
    };
    assert_eq!(audio[0], mix, "the chain continues from the composite's MIX");
    // The upstream must feed the DISTRIBUTOR, not the mix: that is what `input_node` expresses.
    let edges = leaf_edges(&unit);
    assert!(edges.contains(&(instr_node, distributor)),
        "the instrument feeds the composite's distributor");
    assert!(!edges.contains(&(instr_node, mix)), "and NOT its mix");
}

#[test]
fn an_entry_join_keeps_every_surviving_processor_and_the_composite_s_own_nodes() {
    let mut engine = engine_with_composite();
    engine.graph = fx_composite_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let (distributor_before, mix_before, chain_a_before) = {
        let binding = composite_of(&unit);
        (binding.distributor_id, binding.mix_id, binding.entry_chain_len(ENTRY_A).expect("entry A"))
    };
    assert_eq!(chain_a_before, 1, "entry A holds one nested effect");
    assert_eq!(composite_of(&unit).entry_chain_len(ENTRY_B), Some(0), "entry B is an identity branch");
    // Attach NESTED_B into entry B's chain through a real transaction.
    let connect = Update::Pointer {
        address: Address::of(NESTED_B, vec![HOST_KEY]),
        old: None,
        new: Some(Address::of(ENTRY_B, vec![ENTRY_CHAIN_FIELD]))
    };
    engine.graph.transaction(&[connect], &engine.registry).expect("connect NESTED_B");
    engine.reconcile_one(&mut unit);
    let binding = composite_of(&unit);
    assert_eq!(binding.entry_chain_len(ENTRY_B), Some(1), "entry B took the joiner");
    assert_eq!(binding.entry_chain_len(ENTRY_A), Some(1), "entry A is untouched");
    // The composite's OWN nodes persist, so the unit chain around it is never re-wired.
    assert_eq!(binding.distributor_id, distributor_before, "the distributor persists across an entry edit");
    assert_eq!(binding.mix_id, mix_before, "and so does the mix");
}

#[test]
fn muting_an_entry_silences_only_that_entry() {
    let mut engine = engine_with_composite();
    engine.graph = fx_composite_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert_eq!(composite_of(&unit).entry_silent(ENTRY_A), Some(false), "nothing is silent initially");
    let mute = Update::Primitive {
        address: Address::of(ENTRY_A, vec![ENTRY_MUTE_KEY]),
        old: FieldValue::Boolean(false),
        new: FieldValue::Boolean(true)
    };
    engine.graph.transaction(&[mute], &engine.registry).expect("mute entry A");
    engine.reconcile_one(&mut unit);
    let binding = composite_of(&unit);
    assert_eq!(binding.entry_silent(ENTRY_A), Some(true), "the muted entry is silent");
    assert_eq!(binding.entry_silent(ENTRY_B), Some(false), "its sibling is untouched");
}

// A pure REORDER (swap two entries' index fields, no chain change) must re-point each survivor onto its new
// distributor branch. Broadcast makes this audibly a no-op, but a positional distributor (a stereo split) reads
// the branch by position, so a survivor left on its old branch would silently swap the channels.
#[test]
fn reordering_entries_rewires_each_to_its_new_branch() {
    let mut engine = engine_with_composite();
    engine.graph = fx_composite_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert_eq!(composite_of(&unit).entry_branch(ENTRY_A), Some(0), "A starts on branch 0");
    assert_eq!(composite_of(&unit).entry_branch(ENTRY_B), Some(1), "B starts on branch 1");
    let swap = [
        Update::Primitive {
            address: Address::of(ENTRY_A, vec![ENTRY_INDEX_KEY]),
            old: FieldValue::Int32(0), new: FieldValue::Int32(1)
        },
        Update::Primitive {
            address: Address::of(ENTRY_B, vec![ENTRY_INDEX_KEY]),
            old: FieldValue::Int32(1), new: FieldValue::Int32(0)
        }
    ];
    engine.graph.transaction(&swap, &engine.registry).expect("swap entry order");
    engine.reconcile_one(&mut unit);
    let binding = composite_of(&unit);
    assert_eq!(binding.entry_branch(ENTRY_A), Some(1), "A moved to branch 1");
    assert_eq!(binding.entry_branch(ENTRY_B), Some(0), "B moved to branch 0");
    assert_eq!(binding.entry_count(), 2, "both entries survived the reorder");
}

#[test]
fn soloing_one_entry_silences_every_sibling() {
    let mut engine = engine_with_composite();
    engine.graph = fx_composite_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let solo = Update::Primitive {
        address: Address::of(ENTRY_B, vec![ENTRY_SOLO_KEY]),
        old: FieldValue::Boolean(false),
        new: FieldValue::Boolean(true)
    };
    engine.graph.transaction(&[solo], &engine.registry).expect("solo entry B");
    engine.reconcile_one(&mut unit);
    {
        let binding = composite_of(&unit);
        // Solo is a CROSS-entry fact, exactly like the mixer's: it silences the OTHERS.
        assert_eq!(binding.entry_silent(ENTRY_B), Some(false), "the soloed entry plays");
        assert_eq!(binding.entry_silent(ENTRY_A), Some(true), "its non-soloed sibling is silenced");
    }
    // Un-soloing restores every sibling.
    let unsolo = Update::Primitive {
        address: Address::of(ENTRY_B, vec![ENTRY_SOLO_KEY]),
        old: FieldValue::Boolean(true),
        new: FieldValue::Boolean(false)
    };
    engine.graph.transaction(&[unsolo], &engine.registry).expect("un-solo entry B");
    engine.reconcile_one(&mut unit);
    assert_eq!(composite_of(&unit).entry_silent(ENTRY_A), Some(false), "un-solo restores the sibling");
}

// A composite with two EMPTY entries (identity branches) whose gains differ, so the two are separable in the
// rendered mix. Dry is off and wet at unity, so the output is exactly the entry strips' sum.
fn entry_box_gain(uuid: Uuid, index: i32, label: &str, gain_db: f32) -> GraphBox {
    graph_box(uuid, "TestCompositeCell", &[
        (ENTRY_COMPOSITE_KEY, FieldValue::Pointer(Some(Address::of(COMP, vec![ENTRIES_FIELD])))),
        (ENTRY_CHAIN_FIELD, FieldValue::Hook),
        (ENTRY_INDEX_KEY, FieldValue::Int32(index)),
        (ENTRY_LABEL_KEY, FieldValue::String(label.to_string())),
        (ENTRY_GAIN_KEY, FieldValue::Float32(gain_db)),
        (ENTRY_PAN_KEY, FieldValue::Float32(0.0)),
        (ENTRY_MUTE_KEY, FieldValue::Boolean(false)),
        (ENTRY_SOLO_KEY, FieldValue::Boolean(false))
    ])
}

fn fx_render_graph(gain_a_db: f32, gain_b_db: f32) -> BoxGraph {
    BoxGraph::from_boxes(fx_render_boxes(gain_a_db, gain_b_db))
}

fn fx_render_boxes(gain_a_db: f32, gain_b_db: f32) -> Vec<GraphBox> {
    vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))
        ]),
        graph_box(COMP, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])))),
            (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
            (DEVICE_ENABLED_KEY, FieldValue::Boolean(true)),
            (ENTRIES_FIELD, FieldValue::Hook),
            (INPUT_TAP_FIELD, FieldValue::Hook),
            (DRY_KEY, FieldValue::Float32(f32::NEG_INFINITY)),
            (WET_KEY, FieldValue::Float32(0.0))
        ]),
        entry_box_gain(ENTRY_A, 0, "A", gain_a_db),
        entry_box_gain(ENTRY_B, 1, "B", gain_b_db)
    ]
}

// Feed a DC of 1.0 straight into the distributor (reconcile re-points it at the silent stub instrument, so
// this is re-applied every call) and render enough quanta for the strip de-click ramps to settle; return the
// composite's steady-state mix output.
fn render_mix(engine: &mut Engine, unit: &AudioUnitBinding) -> (f32, f32) {
    let dc = shared_audio_buffer();
    {
        let mut buffer = dc.borrow_mut();
        for index in 0..engine_env::RENDER_QUANTUM {
            buffer.left[index] = 1.0;
            buffer.right[index] = 1.0;
        }
    }
    composite_of(unit).set_audio_source(dc);
    let block = abi::Block {index: 0, flags: abi::BlockFlags::create(true, false, false, false),
        p0: 0.0, p1: 1.0, anchor: 0.0, anchor_frame: 0, s0: 0, s1: engine_env::RENDER_QUANTUM as u32, bpm: 120.0};
    for _ in 0..16 {
        engine.context.process(&engine_env::process_info::ProcessInfo {blocks: &[block]});
    }
    let out = composite_of(unit).mix_output.borrow();
    (out.left[0], out.right[0])
}

fn set_bool(engine: &mut Engine, uuid: Uuid, key: u16, from: bool, to: bool) {
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(uuid, vec![key]),
        old: FieldValue::Boolean(from), new: FieldValue::Boolean(to)
    }], &engine.registry).expect("toggle bool field");
}

// Render through the PRODUCTION reconcile loop: the unit lives in `engine.audio_units` and a field edit must
// enqueue it into `dirty_units` for `reconcile_units` to pick up — exactly the live path (a manual
// `reconcile_one` bypasses that enqueue). Returns the composite's steady-state mix output.
fn render_mix_live(engine: &mut Engine, unit_uuid: Uuid) -> (f32, f32) {
    let dc = shared_audio_buffer();
    {
        let mut buffer = dc.borrow_mut();
        for index in 0..engine_env::RENDER_QUANTUM {
            buffer.left[index] = 1.0;
            buffer.right[index] = 1.0;
        }
    }
    let mix_output = {
        let unit = engine.audio_units.iter().find(|binding| binding.unit == unit_uuid).expect("unit");
        let composite = composite_of(unit);
        composite.set_audio_source(dc);
        composite.mix_output.clone()
    };
    let block = abi::Block {index: 0, flags: abi::BlockFlags::create(true, false, false, false),
        p0: 0.0, p1: 1.0, anchor: 0.0, anchor_frame: 0, s0: 0, s1: engine_env::RENDER_QUANTUM as u32, bpm: 120.0};
    for _ in 0..16 {
        engine.context.process(&engine_env::process_info::ProcessInfo {blocks: &[block]});
    }
    let out = mix_output.borrow();
    (out.left[0], out.right[0])
}

#[test]
fn muting_an_entry_through_the_production_loop_removes_it_from_the_mix() {
    let mut engine = engine_with_composite();
    engine.graph = fx_render_graph(0.0, -12.0);
    engine.unit_changes.borrow_mut().added.push(UNIT);
    engine.reconcile_units();
    let (base_left, _) = render_mix_live(&mut engine, UNIT);
    assert!((base_left - 1.251).abs() < 0.02, "both entries sum into the mix (got {base_left})");
    set_bool(&mut engine, ENTRY_A, ENTRY_MUTE_KEY, false, true);
    engine.reconcile_units(); // the edit must enqueue the unit; a drain that no-ops here IS the live bug
    let (muted_left, _) = render_mix_live(&mut engine, UNIT);
    assert!((muted_left - 0.251).abs() < 0.02, "muting A leaves only B (got {muted_left})");
}

const ENTRY_SEND_KEY: u16 = 44;

fn engine_with_send_composite() -> Engine {
    let mut engine = engine_with_devices();
    engine.register_effect_composite("TestComposite".to_string(), DEVICE_KIND_AUDIO_EFFECT as u8,
        crate::Distributor::Broadcast, ENTRIES_FIELD, ENTRY_INDEX_KEY, ENTRY_CHAIN_FIELD, ENTRY_LABEL_KEY,
        ENTRY_GAIN_KEY, ENTRY_PAN_KEY, ENTRY_MUTE_KEY, ENTRY_SOLO_KEY, ENTRY_SEND_KEY, DRY_KEY, WET_KEY,
        INPUT_TAP_FIELD, [0, 0, 0]);
    engine
}

// `fx_render_graph` with a `send` field on both entries.
fn fx_send_boxes(send_a: bool, send_b: bool) -> Vec<GraphBox> {
    let mut boxes = fx_render_boxes(0.0, -12.0);
    for (uuid, send) in [(ENTRY_A, send_a), (ENTRY_B, send_b)] {
        boxes.iter_mut().find(|graph_box| graph_box.uuid == uuid).expect("entry")
            .fields.insert(ENTRY_SEND_KEY, FieldValue::Boolean(send));
    }
    boxes
}

fn fx_send_graph(send_a: bool, send_b: bool) -> BoxGraph {
    BoxGraph::from_boxes(fx_send_boxes(send_a, send_b))
}

fn live_composite(engine: &Engine) -> &crate::effect_composite::EffectCompositeBinding {
    composite_of(engine.audio_units.iter().find(|binding| binding.unit == UNIT).expect("unit"))
}

#[test]
fn an_open_send_renders_bit_identical_to_a_composite_without_send() {
    let mut plain = engine_with_composite();
    plain.graph = fx_render_graph(0.0, -12.0);
    plain.unit_changes.borrow_mut().added.push(UNIT);
    plain.reconcile_units();
    let mut gated = engine_with_send_composite();
    gated.graph = fx_send_graph(true, true);
    gated.unit_changes.borrow_mut().added.push(UNIT);
    gated.reconcile_units();
    assert_eq!(render_mix_live(&mut gated, UNIT), render_mix_live(&mut plain, UNIT));
}

#[test]
fn closing_a_send_silences_that_entry_s_input_and_keeps_its_output_strip_open() {
    let mut engine = engine_with_send_composite();
    engine.graph = fx_send_graph(true, true);
    engine.unit_changes.borrow_mut().added.push(UNIT);
    engine.reconcile_units();
    let (open_left, _) = render_mix_live(&mut engine, UNIT);
    assert!((open_left - 1.251).abs() < 0.02, "both entries sum (got {open_left})");
    set_bool(&mut engine, ENTRY_A, ENTRY_SEND_KEY, true, false);
    engine.reconcile_units();
    let (closed_left, _) = render_mix_live(&mut engine, UNIT);
    assert!((closed_left - 0.251).abs() < 0.02, "A receives silence, only B remains (got {closed_left})");
    let composite = live_composite(&engine);
    assert_eq!(composite.entry_send_open_at(ENTRY_A, 0.0, true), Some(false));
    assert_eq!(composite.entry_send_open_at(ENTRY_B, 0.0, true), Some(true), "the sibling stays open");
    assert_eq!(composite.entry_silent(ENTRY_A), Some(false), "the send never touches the output strip");
    set_bool(&mut engine, ENTRY_A, ENTRY_SEND_KEY, false, true);
    engine.reconcile_units();
    let (reopened_left, _) = render_mix_live(&mut engine, UNIT);
    assert!((reopened_left - 1.251).abs() < 0.02, "reopening restores A (got {reopened_left})");
}

#[test]
fn a_composite_without_send_key_builds_no_gate() {
    let mut engine = engine_with_composite();
    engine.graph = fx_send_graph(false, false);
    engine.unit_changes.borrow_mut().added.push(UNIT);
    engine.reconcile_units();
    assert_eq!(live_composite(&engine).entry_send_open_at(ENTRY_A, 0.0, true), None);
    let (left, _) = render_mix_live(&mut engine, UNIT);
    assert!((left - 1.251).abs() < 0.02, "a send field is ignored when the spec declares none (got {left})");
}

#[test]
fn an_automated_send_follows_its_curve_and_detaching_restores_the_field() {
    const VALUE_TRACK: Uuid = [90u8; 16];
    const VALUE_REGION: Uuid = [91u8; 16];
    const VALUE_COLLECTION: Uuid = [92u8; 16];
    const VALUE_EVENT: Uuid = [93u8; 16];
    let mut engine = engine_with_send_composite();
    let mut boxes = fx_send_boxes(true, true);
    boxes.push(graph_box(VALUE_TRACK, "TrackBox", &[
        (1, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_TRACKS_KEY])))),
        (2, FieldValue::Pointer(None)),
        (TRACK_TYPE_KEY, FieldValue::Int32(2)),
        (TRACK_REGIONS_KEY, FieldValue::Hook),
        (super::TRACK_CLIPS_KEY, FieldValue::Hook),
        (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
    ]));
    boxes.push(graph_box(VALUE_REGION, "ValueRegionBox", &[
        (1, FieldValue::Pointer(Some(Address::of(VALUE_TRACK, vec![TRACK_REGIONS_KEY])))),
        (2, FieldValue::Pointer(Some(Address::of(VALUE_COLLECTION, vec![2])))),
        (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
        (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
    ]));
    boxes.push(graph_box(VALUE_COLLECTION, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]));
    boxes.push(graph_box(VALUE_EVENT, "ValueEventBox", &[
        (1, FieldValue::Pointer(Some(Address::of(VALUE_COLLECTION, vec![1])))),
        (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.0))
    ]));
    engine.graph = BoxGraph::from_boxes(boxes);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert_eq!(composite_of(&unit).entry_send_open_at(ENTRY_A, 0.0, true), Some(true), "static field: open");
    let baseline = engine.graph.subscription_count();
    for _cycle in 0..2 {
        engine.graph.transaction(&[Update::Pointer {
            address: Address::of(VALUE_TRACK, vec![2]), old: None, new: Some(Address::of(ENTRY_A, vec![ENTRY_SEND_KEY]))
        }], &engine.registry).expect("aim the track at the send field");
        engine.reconcile_one(&mut unit);
        assert_eq!(composite_of(&unit).entry_send_open_at(ENTRY_A, 0.0, true), Some(false),
            "a curve at 0 closes the send");
        assert_eq!(composite_of(&unit).entry_send_open_at(ENTRY_B, 0.0, true), Some(true), "the sibling stays static");
        engine.graph.transaction(&[Update::Pointer {
            address: Address::of(VALUE_TRACK, vec![2]), old: Some(Address::of(ENTRY_A, vec![ENTRY_SEND_KEY])), new: None
        }], &engine.registry).expect("detach the track");
        engine.reconcile_one(&mut unit);
        assert_eq!(composite_of(&unit).entry_send_open_at(ENTRY_A, 0.0, true), Some(true), "detaching reopens");
    }
    assert_eq!(engine.graph.subscription_count(), baseline, "attach / detach cycles leave no observers behind");
}

#[test]
fn removing_a_composite_with_send_gates_leaks_nothing() {
    let residue = |mut engine: Engine, graph: BoxGraph| {
        engine.graph = graph;
        let mut unit = engine.build_unit(UNIT);
        engine.reconcile_one(&mut unit);
        engine.graph.transaction(&[Update::Pointer {
            address: Address::of(COMP, vec![HOST_KEY]), old: Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])), new: None
        }], &engine.registry).expect("detach the composite");
        engine.reconcile_one(&mut unit);
        (engine.graph.subscription_count(), engine.context.debug_counts()[0])
    };
    assert_eq!(residue(engine_with_send_composite(), fx_send_graph(true, false)),
        residue(engine_with_composite(), fx_send_graph(true, false)));
}

#[test]
fn soloing_an_entry_through_the_production_loop_keeps_only_that_entry() {
    let mut engine = engine_with_composite();
    engine.graph = fx_render_graph(0.0, -12.0);
    engine.unit_changes.borrow_mut().added.push(UNIT);
    engine.reconcile_units();
    set_bool(&mut engine, ENTRY_A, ENTRY_SOLO_KEY, false, true);
    engine.reconcile_units();
    let (solo_left, _) = render_mix_live(&mut engine, UNIT);
    assert!((solo_left - 1.0).abs() < 0.02, "soloing A keeps A (~1.0), not B's ~0.25 (got {solo_left})");
}

#[test]
fn panning_an_entry_through_the_production_loop_removes_its_right_channel() {
    let mut engine = engine_with_composite();
    engine.graph = fx_render_graph(0.0, -12.0);
    engine.unit_changes.borrow_mut().added.push(UNIT);
    engine.reconcile_units();
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(ENTRY_A, vec![ENTRY_PAN_KEY]),
        old: FieldValue::Float32(0.0), new: FieldValue::Float32(-1.0)
    }], &engine.registry).expect("pan A hard left");
    engine.reconcile_units();
    let (_, pan_right) = render_mix_live(&mut engine, UNIT);
    assert!((pan_right - 0.251).abs() < 0.02, "A drops off the right, leaving only B (got {pan_right})");
}

fn engine_with_frequency_composite() -> Engine {
    let mut engine = engine_with_devices();
    engine.register_effect_composite("TestComposite".to_string(), DEVICE_KIND_AUDIO_EFFECT as u8,
        crate::Distributor::Frequency, ENTRIES_FIELD, ENTRY_INDEX_KEY, ENTRY_CHAIN_FIELD, ENTRY_LABEL_KEY,
        ENTRY_GAIN_KEY, ENTRY_PAN_KEY, ENTRY_MUTE_KEY, ENTRY_SOLO_KEY, 0, DRY_KEY, WET_KEY, INPUT_TAP_FIELD,
        [CROSSOVER1_KEY, 0, 0]);
    engine
}

fn frequency_render_graph() -> BoxGraph {
    BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))
        ]),
        graph_box(COMP, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])))),
            (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
            (DEVICE_ENABLED_KEY, FieldValue::Boolean(true)),
            (ENTRIES_FIELD, FieldValue::Hook),
            (INPUT_TAP_FIELD, FieldValue::Hook),
            (DRY_KEY, FieldValue::Float32(f32::NEG_INFINITY)),
            (WET_KEY, FieldValue::Float32(0.0)),
            (CROSSOVER1_KEY, FieldValue::Float32(1_000.0))
        ]),
        entry_box_gain(ENTRY_A, 0, "Low", 0.0),
        entry_box_gain(ENTRY_B, 1, "High", 0.0)
    ])
}

fn engine_with_frequency_composite_bands() -> Engine {
    let mut engine = engine_with_devices();
    engine.register_effect_composite("TestComposite".to_string(), DEVICE_KIND_AUDIO_EFFECT as u8,
        crate::Distributor::Frequency, ENTRIES_FIELD, ENTRY_INDEX_KEY, ENTRY_CHAIN_FIELD, ENTRY_LABEL_KEY,
        ENTRY_GAIN_KEY, ENTRY_PAN_KEY, ENTRY_MUTE_KEY, ENTRY_SOLO_KEY, 0, DRY_KEY, WET_KEY, INPUT_TAP_FIELD,
        [CROSSOVER1_KEY, CROSSOVER2_KEY, CROSSOVER3_KEY]);
    engine
}

fn frequency_render_graph_4() -> BoxGraph {
    BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))
        ]),
        graph_box(COMP, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])))),
            (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
            (DEVICE_ENABLED_KEY, FieldValue::Boolean(true)),
            (ENTRIES_FIELD, FieldValue::Hook),
            (INPUT_TAP_FIELD, FieldValue::Hook),
            (DRY_KEY, FieldValue::Float32(f32::NEG_INFINITY)),
            (WET_KEY, FieldValue::Float32(0.0)),
            (CROSSOVER1_KEY, FieldValue::Float32(200.0)),
            (CROSSOVER2_KEY, FieldValue::Float32(1_000.0)),
            (CROSSOVER3_KEY, FieldValue::Float32(5_000.0))
        ]),
        entry_box_gain(ENTRY_A, 0, "Low", 0.0),
        entry_box_gain(ENTRY_B, 1, "LowMid", 0.0),
        entry_box_gain(ENTRY_C, 2, "HighMid", 0.0),
        entry_box_gain(ENTRY_D, 3, "High", 0.0)
    ])
}

// Feed a steady sine into the distributor and return the mix output's RMS relative to the input's, over the
// settled tail. An allpass reconstruction preserves magnitude, so a band that actually carries the tone gives ~1.
fn frequency_sine_rms_ratio(engine: &mut Engine, unit: &AudioUnitBinding, freq: f32) -> f64 {
    let src = shared_audio_buffer();
    composite_of(unit).set_audio_source(src.clone());
    let block = abi::Block {index: 0, flags: abi::BlockFlags::create(true, false, false, false),
        p0: 0.0, p1: 1.0, anchor: 0.0, anchor_frame: 0, s0: 0, s1: engine_env::RENDER_QUANTUM as u32, bpm: 120.0};
    let step = 2.0 * core::f32::consts::PI * freq / 48_000.0;
    let mut phase = 0.0f32;
    let (mut energy_in, mut energy_out) = (0.0f64, 0.0f64);
    for round in 0..24 {
        {
            let mut buffer = src.borrow_mut();
            for index in 0..engine_env::RENDER_QUANTUM {
                let value = math::sin(phase);
                buffer.left[index] = value;
                buffer.right[index] = value;
                phase += step;
            }
        }
        engine.context.process(&engine_env::process_info::ProcessInfo {blocks: &[block]});
        if round >= 12 {
            let out = composite_of(unit).mix_output.borrow();
            let input = src.borrow();
            for index in 0..engine_env::RENDER_QUANTUM {
                energy_in += (input.left[index] as f64).powi(2);
                energy_out += (out.left[index] as f64).powi(2);
            }
        }
    }
    (energy_out / energy_in).sqrt()
}

#[test]
fn dragging_a_low_crossover_through_the_engine_stays_bounded() {
    let mut engine = engine_with_frequency_composite_bands();
    engine.graph = frequency_render_graph_4();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let src = shared_audio_buffer();
    composite_of(&unit).set_audio_source(src.clone());
    let block = abi::Block {index: 0, flags: abi::BlockFlags::create(true, false, false, false),
        p0: 0.0, p1: 1.0, anchor: 0.0, anchor_frame: 0, s0: 0, s1: engine_env::RENDER_QUANTUM as u32, bpm: 120.0};
    let mut seed = 0x9e37_79b9u32;
    let mut current = 200.0f32;
    let mut peak = 0.0f32;
    for round in 0..300 {
        {
            let mut buffer = src.borrow_mut();
            for index in 0..engine_env::RENDER_QUANTUM {
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let value = (seed >> 8) as f32 / 8_388_608.0 - 1.0; // broadband noise (the case that blew up)
                buffer.left[index] = value;
                buffer.right[index] = value;
            }
        }
        // Simulate a live drag of the lowest crossover down to 25 Hz by editing its field through the real graph
        // path (the subscription applies it to the distributor exactly as the studio does).
        let target = 200.0 - (200.0 - 25.0) * (round as f32 / 150.0).min(1.0);
        if (target - current).abs() > 0.01 {
            engine.graph.transaction(&[Update::Primitive {
                address: Address::of(COMP, vec![CROSSOVER1_KEY]),
                old: FieldValue::Float32(current), new: FieldValue::Float32(target)
            }], &engine.registry).expect("edit crossover");
            current = target;
        }
        engine.context.process(&engine_env::process_info::ProcessInfo {blocks: &[block]});
        let out = composite_of(&unit).mix_output.borrow();
        for index in 0..engine_env::RENDER_QUANTUM {
            assert!(out.left[index].is_finite(), "engine produced a non-finite sample");
            peak = peak.max(out.left[index].abs());
        }
    }
    assert!(peak < 4.0, "dragging the low crossover through the engine must stay bounded (peak {peak})");
}

#[test]
fn a_four_band_split_keeps_the_two_highest_bands_audible() {
    for &(freq, band) in &[(8_000.0f32, "top"), (2_500.0f32, "high-mid")] {
        let mut engine = engine_with_frequency_composite_bands();
        engine.graph = frequency_render_graph_4();
        let mut unit = engine.build_unit(UNIT);
        engine.reconcile_one(&mut unit);
        let ratio = frequency_sine_rms_ratio(&mut engine, &unit, freq);
        assert!(ratio > 0.9, "the {band} band must pass a {freq}Hz tone (out/in RMS {ratio})");
    }
}

#[test]
fn a_frequency_composite_routes_dc_to_the_low_band_only() {
    let mut engine = engine_with_frequency_composite();
    engine.graph = frequency_render_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let (left, right) = render_mix(&mut engine, &unit);
    // DC (0 Hz) passes the lowpass band at unity and is blocked by the highpass band, so the two empty bands sum
    // back to the input (1.0), NOT to 2.0 as a broadcast to both entries would. This is the whole point of the
    // Linkwitz-Riley split, and it proves the Frequency distributor is wired end to end.
    assert!((left - 1.0).abs() < 0.02, "DC reaches only the low band, summing to 1.0 (got {left})");
    assert!((right - 1.0).abs() < 0.02, "and the same on the right (got {right})");
}

fn engine_with_mid_side_composite() -> Engine {
    let mut engine = engine_with_devices();
    engine.register_effect_composite("TestComposite".to_string(), DEVICE_KIND_AUDIO_EFFECT as u8,
        crate::Distributor::MidSide, ENTRIES_FIELD, ENTRY_INDEX_KEY, ENTRY_CHAIN_FIELD, ENTRY_LABEL_KEY,
        ENTRY_GAIN_KEY, ENTRY_PAN_KEY, ENTRY_MUTE_KEY, ENTRY_SOLO_KEY, 0, DRY_KEY, WET_KEY, INPUT_TAP_FIELD,
        [0, 0, 0]);
    engine
}

fn mid_side_render_graph() -> BoxGraph {
    BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))
        ]),
        graph_box(COMP, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])))),
            (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
            (DEVICE_ENABLED_KEY, FieldValue::Boolean(true)),
            (ENTRIES_FIELD, FieldValue::Hook),
            (INPUT_TAP_FIELD, FieldValue::Hook),
            (DRY_KEY, FieldValue::Float32(f32::NEG_INFINITY)),
            (WET_KEY, FieldValue::Float32(0.0))
        ]),
        entry_box_gain(ENTRY_A, 0, "Mid", 0.0),
        entry_box_gain(ENTRY_B, 1, "Side", 0.0)
    ])
}

fn render_mix_stereo(engine: &mut Engine, unit: &AudioUnitBinding, left: f32, right: f32) -> (f32, f32) {
    let source = shared_audio_buffer();
    {
        let mut buffer = source.borrow_mut();
        for index in 0..engine_env::RENDER_QUANTUM {
            buffer.left[index] = left;
            buffer.right[index] = right;
        }
    }
    composite_of(unit).set_audio_source(source);
    let block = abi::Block {index: 0, flags: abi::BlockFlags::create(true, false, false, false),
        p0: 0.0, p1: 1.0, anchor: 0.0, anchor_frame: 0, s0: 0, s1: engine_env::RENDER_QUANTUM as u32, bpm: 120.0};
    for _ in 0..16 {
        engine.context.process(&engine_env::process_info::ProcessInfo {blocks: &[block]});
    }
    let out = composite_of(unit).mix_output.borrow();
    (out.left[0], out.right[0])
}

#[test]
fn an_untouched_mid_side_composite_passes_the_input() {
    let mut engine = engine_with_mid_side_composite();
    engine.graph = mid_side_render_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let (left, right) = render_mix_stereo(&mut engine, &unit, 0.8, -0.3);
    assert!((left - 0.8).abs() < 1e-6, "mid + side give back the left channel (got {left})");
    assert!((right + 0.3).abs() < 1e-6, "mid - side give back the right channel (got {right})");
}

#[test]
fn muting_the_side_entry_leaves_the_mid_on_both_channels() {
    let mut engine = engine_with_mid_side_composite();
    engine.graph = mid_side_render_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    set_bool(&mut engine, ENTRY_B, ENTRY_MUTE_KEY, false, true);
    engine.reconcile_one(&mut unit);
    let (left, right) = render_mix_stereo(&mut engine, &unit, 0.8, -0.3);
    assert!((left - 0.25).abs() < 1e-6, "only the mid (0.25) remains on the left (got {left})");
    assert!((right - 0.25).abs() < 1e-6, "and on the right (got {right})");
}

#[test]
fn soloing_the_side_entry_plays_the_side_in_anti_phase() {
    let mut engine = engine_with_mid_side_composite();
    engine.graph = mid_side_render_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    set_bool(&mut engine, ENTRY_B, ENTRY_SOLO_KEY, false, true);
    engine.reconcile_one(&mut unit);
    let (left, right) = render_mix_stereo(&mut engine, &unit, 0.8, -0.3);
    assert!((left - 0.55).abs() < 1e-6, "only the side (0.55) remains on the left (got {left})");
    assert!((right + 0.55).abs() < 1e-6, "and inverted on the right (got {right})");
}

#[test]
fn muting_an_entry_removes_it_from_the_rendered_mix() {
    let mut engine = engine_with_composite();
    engine.graph = fx_render_graph(0.0, -12.0); // A at 0 dB (~1.0), B at -12 dB (~0.25)
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let (base_left, _) = render_mix(&mut engine, &unit);
    assert!((base_left - 1.251).abs() < 0.02, "both entries sum into the mix (got {base_left})");
    set_bool(&mut engine, ENTRY_A, ENTRY_MUTE_KEY, false, true);
    engine.reconcile_one(&mut unit);
    let (muted_left, _) = render_mix(&mut engine, &unit);
    assert!((muted_left - 0.251).abs() < 0.02, "muting A leaves only B in the mix (got {muted_left})");
}

#[test]
fn soloing_an_entry_keeps_only_that_entry_in_the_rendered_mix() {
    let mut engine = engine_with_composite();
    engine.graph = fx_render_graph(0.0, -12.0); // A at 0 dB (~1.0), B at -12 dB (~0.25)
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    set_bool(&mut engine, ENTRY_A, ENTRY_SOLO_KEY, false, true);
    engine.reconcile_one(&mut unit);
    let (solo_left, _) = render_mix(&mut engine, &unit);
    assert!((solo_left - 1.0).abs() < 0.02,
        "soloing A keeps A (~1.0) and silences B; a wrong-chain solo would read B's ~0.25 (got {solo_left})");
}

#[test]
fn panning_an_entry_hard_left_removes_its_right_channel_from_the_mix() {
    let mut engine = engine_with_composite();
    engine.graph = fx_render_graph(0.0, -12.0);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let (_, base_right) = render_mix(&mut engine, &unit);
    assert!((base_right - 1.251).abs() < 0.02, "both entries feed the right channel (got {base_right})");
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(ENTRY_A, vec![ENTRY_PAN_KEY]),
        old: FieldValue::Float32(0.0), new: FieldValue::Float32(-1.0)
    }], &engine.registry).expect("pan A hard left");
    engine.reconcile_one(&mut unit);
    let (pan_left, pan_right) = render_mix(&mut engine, &unit);
    assert!((pan_left - 1.251).abs() < 0.02, "A stays full on the left (got {pan_left})");
    assert!((pan_right - 0.251).abs() < 0.02, "A drops off the right, leaving only B (got {pan_right})");
}

#[test]
fn disabling_a_nested_effect_bypasses_it_edge_only_keeping_its_processor() {
    let mut engine = engine_with_composite();
    engine.graph = fx_composite_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let wired_before = composite_of(&unit).entry_wired_count(ENTRY_A).expect("entry A");
    let disable = Update::Primitive {
        address: Address::of(NESTED_A, vec![DEVICE_ENABLED_KEY]),
        old: FieldValue::Boolean(true),
        new: FieldValue::Boolean(false)
    };
    engine.graph.transaction(&[disable], &engine.registry).expect("disable NESTED_A");
    engine.reconcile_one(&mut unit);
    let binding = composite_of(&unit);
    assert_eq!(binding.entry_chain_len(ENTRY_A), Some(1),
        "the disabled effect is still OWNED (its processor + DSP state survive)");
    assert!(binding.entry_wired_count(ENTRY_A).expect("entry A") < wired_before,
        "but it is no longer WIRED: the bypass is edge-only");
}

#[test]
fn removing_the_composite_tears_down_its_whole_subtree() {
    let mut engine = engine_with_composite();
    engine.graph = fx_composite_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let nodes_before = engine.context.debug_counts()[0];
    let subs_before = engine.graph.subscription_count();
    // Detach the composite from the unit's audio chain: every entry, nested effect, node and
    // subscription it owns must go with it — a leak here is what a stale sub / node would be.
    let detach = Update::Pointer {
        address: Address::of(COMP, vec![HOST_KEY]),
        old: Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])),
        new: None
    };
    engine.graph.transaction(&[detach], &engine.registry).expect("detach the composite");
    engine.reconcile_one(&mut unit);
    match unit.wired.as_ref().expect("wired") {
        Wired::Leaf(chain) => assert!(chain.audio.is_empty(), "the composite left the chain"),
        _ => panic!("expected a leaf chain")
    }
    assert!(engine.context.debug_counts()[0] < nodes_before, "its nodes are gone");
    assert!(engine.graph.subscription_count() <= subs_before,
        "and it leaked no graph subscriptions");
}

const NESTED_COMP: Uuid = [25u8; 16];
const NESTED_ENTRY: Uuid = [26u8; 16];

// Entry A's chain holds a SECOND composite instead of a plain effect, so a stack contains a stack.
fn nested_composite_graph() -> BoxGraph {
    BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))
        ]),
        graph_box(COMP, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])))),
            (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
            (DEVICE_ENABLED_KEY, FieldValue::Boolean(true)),
            (ENTRIES_FIELD, FieldValue::Hook), (INPUT_TAP_FIELD, FieldValue::Hook),
            (DRY_KEY, FieldValue::Float32(f32::NEG_INFINITY)), (WET_KEY, FieldValue::Float32(0.0))
        ]),
        entry_box(ENTRY_A, 0, "A"),
        // The INNER composite lives in entry A's chain, exactly where a plain effect would.
        graph_box(NESTED_COMP, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(ENTRY_A, vec![ENTRY_CHAIN_FIELD])))),
            (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
            (DEVICE_ENABLED_KEY, FieldValue::Boolean(true)),
            (ENTRIES_FIELD, FieldValue::Hook), (INPUT_TAP_FIELD, FieldValue::Hook),
            (DRY_KEY, FieldValue::Float32(f32::NEG_INFINITY)), (WET_KEY, FieldValue::Float32(0.0))
        ]),
        graph_box(NESTED_ENTRY, "TestCompositeCell", &[
            (ENTRY_COMPOSITE_KEY, FieldValue::Pointer(Some(Address::of(NESTED_COMP, vec![ENTRIES_FIELD])))),
            (ENTRY_CHAIN_FIELD, FieldValue::Hook),
            (ENTRY_INDEX_KEY, FieldValue::Int32(0)),
            (ENTRY_LABEL_KEY, FieldValue::String("inner".to_string())),
            (ENTRY_GAIN_KEY, FieldValue::Float32(0.0)),
            (ENTRY_MUTE_KEY, FieldValue::Boolean(false)),
            (ENTRY_SOLO_KEY, FieldValue::Boolean(false))
        ]),
        graph_box(NESTED_A, "TestEffect", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(NESTED_ENTRY, vec![ENTRY_CHAIN_FIELD])))),
            (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
            (DEVICE_ENABLED_KEY, FieldValue::Boolean(true))
        ])
    ])
}

#[test]
fn a_composite_nests_inside_an_entry_of_another_composite() {
    let mut engine = engine_with_composite();
    engine.graph = nested_composite_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    // "In theory, stacks can be nested indefinitely": an entry's chain is built by the SAME member machinery
    // as any chain, so the inner stack is just a member of the outer entry — no special case anywhere.
    let outer = composite_of(&unit);
    assert_eq!(outer.entry_count(), 1, "the outer stack has one entry");
    assert_eq!(outer.entry_chain_len(ENTRY_A), Some(1), "whose chain holds exactly one member");
    let inner = outer.nested_composite(ENTRY_A, NESTED_COMP).expect("the entry's member IS a composite");
    assert_eq!(inner.entry_count(), 1, "and the inner stack built its own entry");
    assert_eq!(inner.entry_chain_len(NESTED_ENTRY), Some(1), "holding the leaf effect");
    // The inner stack's own nodes are distinct from the outer's: it is a full composite, not a shortcut.
    assert_ne!(inner.distributor_id, outer.distributor_id);
    assert_ne!(inner.mix_id, outer.mix_id);
}

#[test]
fn tearing_down_an_outer_composite_takes_the_nested_one_with_it() {
    let mut engine = engine_with_composite();
    engine.graph = nested_composite_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let nodes_before = engine.context.debug_counts()[0];
    let subs_before = engine.graph.subscription_count();
    let detach = Update::Pointer {
        address: Address::of(COMP, vec![HOST_KEY]),
        old: Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])),
        new: None
    };
    engine.graph.transaction(&[detach], &engine.registry).expect("detach the outer composite");
    engine.reconcile_one(&mut unit);
    // The whole cascade goes: outer nodes, its entry, the INNER composite's nodes + entry + leaf effect.
    assert!(engine.context.debug_counts()[0] < nodes_before, "every nested node is gone");
    assert!(engine.graph.subscription_count() <= subs_before, "and nothing in the cascade leaked a subscription");
    // Neither composite's output nor either input tap may outlive the teardown.
    for uuid in [COMP, NESTED_COMP] {
        assert!(engine.output_registry.resolve(&Address::of(uuid, vec![])).is_none(), "output unregistered");
        assert!(engine.output_registry.resolve(&Address::of(uuid, vec![INPUT_TAP_FIELD])).is_none(),
            "input tap unregistered");
    }
}

#[test]
fn the_composite_input_tap_is_a_distinct_address_from_its_output() {
    let mut engine = engine_with_composite();
    engine.graph = fx_composite_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let (distributor, mix) = {
        let binding = composite_of(&unit);
        (binding.distributor_id, binding.mix_id)
    };
    // The user's requirement: "a nested plugin with sidechain [can] pick the input of the container". The tap
    // lives at the composite's `input` VERTEX, which is why `resolve_one_sidechain` tries the FULL target
    // address first — a pointer at the box itself still resolves to the composite's mixed OUTPUT.
    let tap = engine.output_registry.resolve(&Address::of(COMP, vec![INPUT_TAP_FIELD]))
        .expect("the input tap is registered at the composite's `input` field");
    assert_eq!(tap.processor, distributor, "the tap is produced by the DISTRIBUTOR");
    let output = engine.output_registry.resolve(&Address::of(COMP, vec![]))
        .expect("the composite's output is registered at its box address");
    assert_eq!(output.processor, mix, "while the box address is the composite's mixed output");
    assert!(!Rc::ptr_eq(&tap.buffer, &output.buffer), "input and output are different signals");
}

// Turning `dry` / `wet` / an entry's `gain` must reach the DSP cells LIVE. Reading the fields once at build
// left every knob dead until a reload (which rebuilt the composite and re-read them) — the classic symptom.
// The strip's own rule: sync the field into the shared Cell, which the node reads each block.
#[test]
fn dry_wet_and_entry_gain_reach_the_dsp_live_without_a_reload() {
    let mut engine = engine_with_composite();
    engine.graph = fx_composite_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert_eq!(composite_of(&unit).dry_db(), f32::NEG_INFINITY, "the box default: dry silent");
    assert_eq!(composite_of(&unit).wet_db(), 0.0, "and wet at unity");
    // Turn dry fully up and wet fully out — the user's report.
    engine.graph.transaction(&[
        Update::Primitive {
            address: Address::of(COMP, vec![DRY_KEY]),
            old: FieldValue::Float32(f32::NEG_INFINITY), new: FieldValue::Float32(0.0)
        },
        Update::Primitive {
            address: Address::of(COMP, vec![WET_KEY]),
            old: FieldValue::Float32(0.0), new: FieldValue::Float32(f32::NEG_INFINITY)
        }
    ], &engine.registry).expect("turn the dry / wet knobs");
    // NO reconcile, NO reload: the cells must already carry it (the node reads them every block).
    assert_eq!(composite_of(&unit).dry_db(), 0.0, "dry reached the DSP live");
    assert_eq!(composite_of(&unit).wet_db(), f32::NEG_INFINITY, "and so did wet");
    // An entry's gain is a DRAG: it must land in the strip's cell without re-wiring the chain per tick.
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(ENTRY_A, vec![ENTRY_GAIN_KEY]),
        old: FieldValue::Float32(0.0), new: FieldValue::Float32(-6.0)
    }], &engine.registry).expect("drag the entry gain");
    assert_eq!(composite_of(&unit).entry_gain_db(ENTRY_A), Some(-6.0), "the entry gain reached the DSP live");
}

const WET_TRACK: Uuid = [30u8; 16];
const WET_REGION: Uuid = [31u8; 16];
const WET_COLLECTION: Uuid = [32u8; 16];
const WET_EVENT: Uuid = [33u8; 16];

// A composite whose `wet` is targeted by a Value track — what automating the Wet knob produces.
fn wet_automation_graph() -> BoxGraph {
    BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))
        ]),
        graph_box(COMP, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])))),
            (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
            (DEVICE_ENABLED_KEY, FieldValue::Boolean(true)),
            (ENTRIES_FIELD, FieldValue::Hook), (INPUT_TAP_FIELD, FieldValue::Hook),
            (DRY_KEY, FieldValue::Float32(f32::NEG_INFINITY)), (WET_KEY, FieldValue::Float32(0.0))
        ]),
        entry_box(ENTRY_A, 0, "A"),
        // The Value track targeting the composite's `wet` (key 2 is the track's `target`).
        graph_box(WET_TRACK, "TrackBox", &[
            (1, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_TRACKS_KEY])))),
            (2, FieldValue::Pointer(None)), // target: attached LIVE by the test
            (TRACK_TYPE_KEY, FieldValue::Int32(2)), // Value
            (TRACK_REGIONS_KEY, FieldValue::Hook),
            (super::TRACK_CLIPS_KEY, FieldValue::Hook),
            (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(WET_REGION, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(WET_TRACK, vec![TRACK_REGIONS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::of(WET_COLLECTION, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
            (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        graph_box(WET_COLLECTION, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(WET_EVENT, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(WET_COLLECTION, vec![1])))),
            (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.25))
        ])
    ])
}

// The automation ATTACHED but with no events drawn yet — what "create automation" leaves you with. The track
// aims at `wet` and owns a region, but its curve is empty.
fn wet_automation_graph_without_events() -> BoxGraph {
    BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))
        ]),
        graph_box(COMP, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])))),
            (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
            (DEVICE_ENABLED_KEY, FieldValue::Boolean(true)),
            (ENTRIES_FIELD, FieldValue::Hook), (INPUT_TAP_FIELD, FieldValue::Hook),
            (DRY_KEY, FieldValue::Float32(f32::NEG_INFINITY)), (WET_KEY, FieldValue::Float32(0.0))
        ]),
        entry_box(ENTRY_A, 0, "A"),
        graph_box(WET_TRACK, "TrackBox", &[
            (1, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_TRACKS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::of(COMP, vec![WET_KEY])))),
            (TRACK_TYPE_KEY, FieldValue::Int32(2)), // Value
            (TRACK_REGIONS_KEY, FieldValue::Hook),
            (super::TRACK_CLIPS_KEY, FieldValue::Hook),
            (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(WET_REGION, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(WET_TRACK, vec![TRACK_REGIONS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::of(WET_COLLECTION, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
            (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        // The curve exists but is EMPTY: no ValueEventBox points at it.
        graph_box(WET_COLLECTION, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)])
    ])
}

// Attaching automation must NOT move the control. The UI slot carries a UNIT value, so seeding it with 0.0
// when the curve yields nothing pinned EVERY knob in openDAW to its minimum the moment automation was created
// (`resolve` only writes the slot while the curve covers the position, so the seed was never corrected).
// Publishing NaN says "I have no value": the UI then keeps showing the parameter's own STORAGE value, which is
// the only side that knows the parameter's ValueMapping and can map it.
#[test]
fn attaching_automation_with_no_events_does_not_move_the_control() {
    let mut engine = engine_with_composite();
    engine.graph = wet_automation_graph_without_events();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let published = engine.broadcasts.live_slot(COMP, &[WET_KEY], crate::broadcast::PACKAGE_FLOAT_ARRAY)
        .expect("an automated parameter registers its UI slot, so a later curve value can animate the knob");
    let value = published.borrow()[0];
    assert!(value.is_nan(), "no curve value -> publish NaN ('keep your storage value'), NOT 0.0 (= knob min)");
}

// Automating `wet` must install the curve the MIX NODE reads. A composite is not a plugin, so it has no
// DeviceParams — `rebind_automation`'s device visitor never reaches dry / wet, and binding them only at BUILD
// left an attached curve driving nothing: the UI indicated the automation while the DSP ignored it.
#[test]
fn automating_wet_installs_the_curve_the_mix_reads() {
    let mut engine = engine_with_composite();
    engine.graph = wet_automation_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert!(!composite_of(&unit).wet_automated(), "nothing is automated before the track is aimed");
    // ATTACH the automation live, exactly as the user does by automating the Wet knob. This is the case that
    // broke: a RELOAD worked (build re-read the graph with the track already there), a live attach did not.
    let attach = Update::Pointer {
        address: Address::of(WET_TRACK, vec![2]),
        old: None,
        new: Some(Address::of(COMP, vec![WET_KEY]))
    };
    engine.graph.transaction(&[attach], &engine.registry).expect("aim the track at `wet`");
    engine.reconcile_one(&mut unit);
    assert!(composite_of(&unit).wet_automated(), "the curve now drives `wet` — with no reload");
    assert!(!composite_of(&unit).dry_automated(), "and only `wet`: `dry` has no track");
}

// The entry PAN reaches the strip live (a drag), like the gain — the strip is a real ChannelStripProcessor,
// so panning is a genuine per-entry control, not pinned to centre.
#[test]
fn entry_pan_reaches_the_strip_live() {
    let mut engine = engine_with_composite();
    engine.graph = fx_composite_graph();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert_eq!(composite_of(&unit).entry_pan(ENTRY_A), Some(0.0), "centred by default");
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(ENTRY_A, vec![ENTRY_PAN_KEY]),
        old: FieldValue::Float32(0.0), new: FieldValue::Float32(-1.0)
    }], &engine.registry).expect("pan hard left");
    assert_eq!(composite_of(&unit).entry_pan(ENTRY_A), Some(-1.0), "the pan reached the strip live");
}

const MOD_ROOT: Uuid = [40u8; 16];
const MOD_MACRO: Uuid = [41u8; 16];
const MOD_ASSIGN: Uuid = [42u8; 16];

// A composite whose entry A gain is MODULATED by a macro at depth 0.5 — what assigning a modulator to a
// stereo-split channel's gain produces. No automation track anywhere; `assigned` false leaves the
// assignment's target dangling, for the LIVE attach.
fn modulated_entry_gain_graph(assigned: bool) -> BoxGraph {
    BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))
        ]),
        graph_box(COMP, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])))),
            (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
            (DEVICE_ENABLED_KEY, FieldValue::Boolean(true)),
            (ENTRIES_FIELD, FieldValue::Hook), (INPUT_TAP_FIELD, FieldValue::Hook),
            (DRY_KEY, FieldValue::Float32(f32::NEG_INFINITY)), (WET_KEY, FieldValue::Float32(0.0))
        ]),
        entry_box(ENTRY_A, 0, "L"),
        entry_box(ENTRY_B, 1, "R"),
        graph_box(MOD_ROOT, "RootBox", &[(11, FieldValue::Hook)]),
        // A macro at the BOTTOM of its travel: bipolar, so it emits -1 at every position.
        graph_box(MOD_MACRO, "MacroModulatorBox", &[
            (1, FieldValue::Pointer(Some(Address::of(MOD_ROOT, vec![11])))),
            (2, FieldValue::Hook), (4, FieldValue::Boolean(true)), (7, FieldValue::Boolean(true)),
            (8, FieldValue::Float32(1.0)), (10, FieldValue::Float32(0.0))
        ]),
        graph_box(MOD_ASSIGN, "ModulationBox", &[
            (1, FieldValue::Pointer(Some(Address::of(MOD_MACRO, vec![2])))),
            (2, FieldValue::Pointer(assigned.then(|| Address::of(ENTRY_A, vec![ENTRY_GAIN_KEY])))),
            (3, FieldValue::Float32(0.5)), (4, FieldValue::Boolean(true))
        ])
    ])
}

// An entry's gain is bound OUTSIDE the device ABI (a composite is not a plugin), and its strip override was
// installed only when an automation TRACK existed — so a modulator assigned to it drove nothing: the DSP kept
// the static gain and the UI slot kept the sum it was seeded with. The strip's own resolve must carry the
// modulation exactly as the device path does.
#[test]
fn a_modulated_entry_gain_reaches_the_strip_and_the_ui() {
    let mut engine = engine_with_composite();
    engine.graph = modulated_entry_gain_graph(true);
    engine.observe_modulators();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert_eq!(composite_of(&unit).entry_gain_db(ENTRY_A), Some(0.0), "the stored gain stays at unity");
    // 0 dB is the TOP of the mapping, so a macro at the bottom pulls the entry down by half the travel.
    let gain = composite_of(&unit).entry_gain_at(ENTRY_A, 0.0, true).expect("entry A");
    assert!((gain + 12.0).abs() < 1.0e-3, "depth 0.5 below unity is the mapping's mid, got {gain}");
    assert_eq!(composite_of(&unit).entry_gain_at(ENTRY_B, 0.0, true), Some(0.0),
        "and only the assigned entry moves");
    // Moving the macro must move the gain AND the sum the knob's ring reads.
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(MOD_MACRO, vec![10]), old: FieldValue::Float32(0.0), new: FieldValue::Float32(0.25)
    }], &engine.registry).expect("raise the macro");
    engine.sync_modulators();
    let gain = composite_of(&unit).entry_gain_at(ENTRY_A, 0.0, true).expect("entry A");
    assert!((gain + 4.5).abs() < 1.0e-3, "a quarter of the travel below unity, got {gain}");
    let published = engine.broadcasts.live_slot(ENTRY_A, &[ENTRY_GAIN_KEY], crate::broadcast::PACKAGE_FLOAT_ARRAY)
        .expect("a modulated parameter registers its UI slot");
    let sum = published.borrow()[1];
    assert!((sum + 0.25).abs() < 1.0e-6, "the UI reads the CURRENT sum, not the one it was seeded with, got {sum}");
}

// Assigning the modulator is a LIVE edit, not a reload: the assignment's target lands on the entry's gain
// field, whose pointer hub re-observes the entry's parameters.
#[test]
fn assigning_a_modulator_to_an_entry_gain_needs_no_reload() {
    let mut engine = engine_with_composite();
    engine.graph = modulated_entry_gain_graph(false);
    engine.observe_modulators();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert_eq!(composite_of(&unit).entry_gain_at(ENTRY_A, 0.0, true), Some(0.0),
        "the strip reads the stored gain while nothing is assigned");
    engine.graph.transaction(&[Update::Pointer {
        address: Address::of(MOD_ASSIGN, vec![2]),
        old: None,
        new: Some(Address::of(ENTRY_A, vec![ENTRY_GAIN_KEY]))
    }], &engine.registry).expect("assign the modulator to the entry gain");
    engine.reconcile_one(&mut unit);
    let gain = composite_of(&unit).entry_gain_at(ENTRY_A, 0.0, true).expect("entry A");
    assert!((gain + 12.0).abs() < 1.0e-3, "the assignment reached the strip with no reload, got {gain}");
}

// Issue #337: COPYING a clip in the launcher clones it MIRRORED (both share one collection) and then
// CONSOLIDATES the moved clip — repointing its `events` at a fresh copy. The engine resolved that pointer
// once at build, so the copy kept playing the ORIGINAL clip's notes until a reload.
#[test]
fn consolidating_a_copied_clip_rebinds_its_note_collection() {
    const CLIP_A: Uuid = [50u8; 16];
    const COLL_A: Uuid = [51u8; 16];
    const NOTE_A: Uuid = [52u8; 16];
    const CLIP_B: Uuid = [53u8; 16];
    const COLL_B: Uuid = [54u8; 16];
    const NOTE_B: Uuid = [55u8; 16];
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))]),
        graph_box(TRACK, "TrackBox", &[
            (1, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_TRACKS_KEY])))),
            (TRACK_TYPE_KEY, FieldValue::Int32(1)),
            (TRACK_REGIONS_KEY, FieldValue::Hook),
            (super::TRACK_CLIPS_KEY, FieldValue::Hook),
            (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(CLIP_A, "NoteClipBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TRACK, vec![super::TRACK_CLIPS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::of(COLL_A, vec![2])))),
            (3, FieldValue::Int32(0)), (10, FieldValue::Int32(3840))
        ]),
        graph_box(COLL_A, "NoteEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(NOTE_A, "NoteEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(COLL_A, vec![1])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(240)),
            (20, FieldValue::Int32(55)), (21, FieldValue::Float32(0.9)), (24, FieldValue::Float32(0.0))
        ]),
        // The copy: still MIRRORED (points at COLL_A), exactly what `clone(false)` produces.
        graph_box(CLIP_B, "NoteClipBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TRACK, vec![super::TRACK_CLIPS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::of(COLL_A, vec![2])))),
            (3, FieldValue::Int32(1)), (10, FieldValue::Int32(3840))
        ]),
        // The consolidated collection (transposed), not yet referenced by any clip.
        graph_box(COLL_B, "NoteEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(NOTE_B, "NoteEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(COLL_B, vec![1])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(240)),
            (20, FieldValue::Int32(31)), (21, FieldValue::Float32(0.9)), (24, FieldValue::Float32(0.0))
        ])
    ]);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let sequencer = leaf_sequencer(&unit);
    let flags = engine_env::block_flags::BlockFlags::create(true, false, true, false);
    let mut events: Vec<engine_env::event::Event> = Vec::new();
    // The copy is launched WHILE still mirrored: it plays the shared collection.
    engine.schedule_clip_play(CLIP_B);
    sequencer.borrow_mut().process_notes(3800.0, 3900.0, flags, &mut |event| events.push(event));
    assert!(events.iter().any(|event| matches!(event, engine_env::event::Event::NoteStart {pitch: 55, ..})),
        "the mirrored copy plays the shared notes: {events:?}");
    engine.clip_sequencer.borrow_mut().take_changes(&mut |_uuid, _change| {});
    // CONSOLIDATE (the second half of a clip copy): the clip repoints at its own collection.
    engine.graph.transaction(&[
        Update::Pointer {address: Address::of(CLIP_B, vec![EVENTS_POINTER_KEY]),
            old: Some(Address::of(COLL_A, vec![2])), new: Some(Address::of(COLL_B, vec![2]))}
    ], &engine.registry).expect("consolidate");
    engine.reconcile_one(&mut unit);
    events.clear();
    sequencer.borrow_mut().process_notes(7660.0, 7700.0, flags, &mut |event| events.push(event));
    assert!(events.iter().any(|event| matches!(event, engine_env::event::Event::NoteStart {pitch: 31, ..})),
        "the consolidated clip plays ITS OWN notes: {events:?}");
    assert!(!events.iter().any(|event| matches!(event, engine_env::event::Event::NoteStart {pitch: 55, ..})),
        "the original collection is gone from this clip: {events:?}");
    // The rebind keeps the launch state: consolidating a PLAYING clip swaps its notes, it does not stop it.
    let mut stopped = 0;
    engine.clip_sequencer.borrow_mut().take_changes(&mut |uuid, change| {
        if uuid == &CLIP_B && change == engine_env::clip_sequencer::Change::Stopped {
            stopped += 1;
        }
    });
    assert_eq!(stopped, 0, "the playing clip was not stopped by its rebind");
    // The old collection stays observed for CLIP_A, and the new one is observed once.
    assert_eq!(unit.collections.entries.len(), 2, "one cache entry per referenced collection");
}

// The same repoint on a note REGION (TS `NoteRegionBoxAdapter.consolidate`, the region context menu).
#[test]
fn consolidating_a_mirrored_region_rebinds_its_note_collection() {
    const REGION_A: Uuid = [60u8; 16];
    const COLL_A: Uuid = [61u8; 16];
    const NOTE_A: Uuid = [62u8; 16];
    const COLL_B: Uuid = [63u8; 16];
    const NOTE_B: Uuid = [64u8; 16];
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))]),
        graph_box(TRACK, "TrackBox", &[
            (1, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_TRACKS_KEY])))),
            (TRACK_TYPE_KEY, FieldValue::Int32(1)),
            (TRACK_REGIONS_KEY, FieldValue::Hook),
            (super::TRACK_CLIPS_KEY, FieldValue::Hook),
            (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(REGION_A, "NoteRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TRACK, vec![TRACK_REGIONS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::of(COLL_A, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
            (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        graph_box(COLL_A, "NoteEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(NOTE_A, "NoteEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(COLL_A, vec![1])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(240)),
            (20, FieldValue::Int32(55)), (21, FieldValue::Float32(0.9)), (24, FieldValue::Float32(0.0))
        ]),
        graph_box(COLL_B, "NoteEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(NOTE_B, "NoteEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(COLL_B, vec![1])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(240)),
            (20, FieldValue::Int32(31)), (21, FieldValue::Float32(0.9)), (24, FieldValue::Float32(0.0))
        ])
    ]);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    engine.graph.transaction(&[
        Update::Pointer {address: Address::of(REGION_A, vec![EVENTS_POINTER_KEY]),
            old: Some(Address::of(COLL_A, vec![2])), new: Some(Address::of(COLL_B, vec![2]))}
    ], &engine.registry).expect("consolidate");
    engine.reconcile_one(&mut unit);
    let sequencer = leaf_sequencer(&unit);
    let flags = engine_env::block_flags::BlockFlags::create(true, false, true, false);
    let mut events: Vec<engine_env::event::Event> = Vec::new();
    sequencer.borrow_mut().process_notes(0.0, 40.0, flags, &mut |event| events.push(event));
    assert!(events.iter().any(|event| matches!(event, engine_env::event::Event::NoteStart {pitch: 31, ..})),
        "the consolidated region plays ITS OWN notes: {events:?}");
    assert_eq!(unit.collections.entries.len(), 1, "the old collection observation was released");
}

// A project-global LFO drives a device parameter: the engine sums the assignment in NORMALIZED space and
// hands the device the sum beside the base, since only the device knows the parameter's mapping.
#[test]
fn a_modulated_parameter_carries_its_sum_and_follows_the_lfo() {
    const DEV: Uuid = [90u8; 16];
    const ROOT: Uuid = [91u8; 16];
    const LFO: Uuid = [92u8; 16];
    const ASSIGN: Uuid = [93u8; 16];
    const PATH: u16 = 11;
    const BAR: f64 = 3840.0;
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(ROOT, "RootBox", &[(11, FieldValue::Hook)]),
        graph_box(DEV, "RevampDeviceBox", &[]),
        // A square LFO at one bar: +1 over the first half of the cycle, -1 over the second, so the expected
        // sum is exact rather than an approximation of a curve.
        graph_box(LFO, "LfoModulatorBox", &[
            (1, FieldValue::Pointer(Some(Address::of(ROOT, vec![11])))),
            (2, FieldValue::Hook), (4, FieldValue::Boolean(true)), (7, FieldValue::Boolean(true)),
            (10, FieldValue::Int32(crate::modulation::SHAPE_SQUARE)), (11, FieldValue::Int32(4)),
            (12, FieldValue::Float32(0.0)), (13, FieldValue::Float32(0.0)), (8, FieldValue::Float32(1.0))
        ]),
        graph_box(ASSIGN, "ModulationBox", &[
            (1, FieldValue::Pointer(Some(Address::of(LFO, vec![2])))),
            (2, FieldValue::Pointer(Some(Address::of(DEV, vec![PATH])))),
            (3, FieldValue::Float32(0.25)), (4, FieldValue::Boolean(true))
        ])
    ]);
    engine.observe_modulators();
    let invalidate: Rc<dyn Fn()> = Rc::new(|| {});
    let (handles, _subs, _collections, armed) = engine.observe_params(DEV, &[alloc::vec![PATH]], &invalidate);
    assert!(armed, "a modulated parameter arms the update clock exactly like an automated one");
    let handle = &handles[0];
    // No automation track, so the base stays the field's STORED value with its own kind: the device folds
    // the sum on with its own mapping, the host never normalizes anything.
    let modulators = engine.modulators.clone();
    modulators.borrow().anchor(0.0, 0.0);
    let (value, kind, sum) = handle.resolve(0.0);
    assert_eq!(kind, abi::PARAM_KIND_FLOAT, "the base is still the stored value, untouched");
    assert_eq!(value, 0.0);
    assert!((sum - 0.25).abs() < 1.0e-6, "depth 0.25 over the square's high half, got {sum}");
    modulators.borrow().anchor(0.0, BAR * 0.75);
    let (_, _, sum) = handle.resolve(BAR * 0.75);
    assert!((sum + 0.25).abs() < 1.0e-6, "and -0.25 over its low half, got {sum}");
    // Disabling the assignment must restore the EXACT un-modulated path, not a zero sum: a zero would still
    // round-trip through the device's mapping and could shift the value by a float epsilon.
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(ASSIGN, vec![4]), old: FieldValue::Boolean(true), new: FieldValue::Boolean(false)
    }], &engine.registry).expect("disable the assignment");
    modulators.borrow().anchor(0.0, 0.0);
    assert!(handle.resolve(0.0).2.is_nan(), "a disabled assignment reads as NO modulation");
}

// The steps modulator reaches a parameter the same way the LFO does, including its 64-slot step array.
#[test]
fn a_steps_modulator_walks_its_sequence_into_the_parameter() {
    const DEV: Uuid = [110u8; 16];
    const ROOT: Uuid = [111u8; 16];
    const STEPS: Uuid = [112u8; 16];
    const ASSIGN: Uuid = [113u8; 16];
    const PATH: u16 = 11;
    const STEP: f64 = 240.0; // one sixteenth, the default rate
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(ROOT, "RootBox", &[(11, FieldValue::Hook)]),
        graph_box(DEV, "RevampDeviceBox", &[]),
        // Four steps emitting +1, -1, 0, +0.5, hard-stepped (no smoothing) so every expectation is exact.
        // The array holds the unipolar DRAW space, so an emitted value `v` is stored as `v * 0.5 + 0.5`.
        graph_box(STEPS, "StepsModulatorBox", &[
            (1, FieldValue::Pointer(Some(Address::of(ROOT, vec![11])))),
            (2, FieldValue::Hook), (4, FieldValue::Boolean(true)), (7, FieldValue::Boolean(true)),
            (10, FieldValue::Int32(4)), (11, FieldValue::Int32(10)),
            (12, FieldValue::Float32(0.0)), (13, FieldValue::Float32(0.0)), (8, FieldValue::Float32(1.0)),
            (15, FieldValue::Float32(0.0)), (16, FieldValue::Int32(0)),
            (20, FieldValue::Array(alloc::vec![
                FieldValue::Float32(1.0), FieldValue::Float32(0.0),
                FieldValue::Float32(0.5), FieldValue::Float32(0.75)
            ]))
        ]),
        graph_box(ASSIGN, "ModulationBox", &[
            (1, FieldValue::Pointer(Some(Address::of(STEPS, vec![2])))),
            (2, FieldValue::Pointer(Some(Address::of(DEV, vec![PATH])))),
            (3, FieldValue::Float32(0.5)), (4, FieldValue::Boolean(true))
        ])
    ]);
    engine.observe_modulators();
    let invalidate: Rc<dyn Fn()> = Rc::new(|| {});
    let (handles, ..) = engine.observe_params(DEV, &[alloc::vec![PATH]], &invalidate);
    let handle = &handles[0];
    let modulators = engine.modulators.clone();
    let sum_at = |position: f64| {modulators.borrow().anchor(0.0, position); handle.resolve(position).2};
    assert!((sum_at(0.0) - 0.5).abs() < 1.0e-6, "step 0 at depth 0.5, got {}", sum_at(0.0));
    assert!((sum_at(STEP) + 0.5).abs() < 1.0e-6, "step 1 is the low one, got {}", sum_at(STEP));
    assert!(sum_at(STEP * 2.0).abs() < 1.0e-6, "step 2 is silent");
    assert!((sum_at(STEP * 3.0) - 0.25).abs() < 1.0e-6, "step 3 is half of the depth");
    assert!((sum_at(STEP * 4.0) - 0.5).abs() < 1.0e-6, "and the sequence wraps");
    // An edited step reaches the engine through its array slot.
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(STEPS, vec![20, 2]), old: FieldValue::Float32(0.5), new: FieldValue::Float32(0.25)
    }], &engine.registry).expect("edit step 2");
    engine.sync_modulators();
    assert!((sum_at(STEP * 2.0) + 0.25).abs() < 1.0e-6, "the edited step, got {}", sum_at(STEP * 2.0));
}

// A modulator's own parameter is bound like a device's, so a Value track targeting it drives the shape.
// Here the LFO's amount (key 14, unipolar) is automated: the curve scales what reaches the parameter.
#[test]
fn an_automated_modulator_parameter_follows_its_curve() {
    const DEV: Uuid = [130u8; 16];
    const ROOT: Uuid = [131u8; 16];
    const LFO: Uuid = [132u8; 16];
    const ASSIGN: Uuid = [133u8; 16];
    const VTRACK: Uuid = [134u8; 16];
    const VREGION: Uuid = [135u8; 16];
    const VCOLL: Uuid = [136u8; 16];
    const VEVENT: Uuid = [137u8; 16];
    const PATH: u16 = 11;
    const AMOUNT_KEY: u16 = 8;
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(ROOT, "RootBox", &[(11, FieldValue::Hook)]),
        graph_box(DEV, "RevampDeviceBox", &[]),
        graph_box(LFO, "LfoModulatorBox", &[
            (1, FieldValue::Pointer(Some(Address::of(ROOT, vec![11])))),
            (2, FieldValue::Hook), (4, FieldValue::Boolean(true)), (7, FieldValue::Boolean(true)), (6, FieldValue::Hook),
            (10, FieldValue::Int32(crate::modulation::SHAPE_SQUARE)), (11, FieldValue::Int32(4)),
            (12, FieldValue::Float32(0.0)), (13, FieldValue::Float32(0.0)), (8, FieldValue::Float32(1.0)),
            (15, FieldValue::Float32(0.0))
        ]),
        graph_box(ASSIGN, "ModulationBox", &[
            (1, FieldValue::Pointer(Some(Address::of(LFO, vec![2])))),
            (2, FieldValue::Pointer(Some(Address::of(DEV, vec![PATH])))),
            (3, FieldValue::Float32(1.0)), (4, FieldValue::Boolean(true))
        ]),
        // The lane hangs off the MODULATOR's own tracks field (key 6), and targets its amount.
        graph_box(VTRACK, "TrackBox", &[
            (1, FieldValue::Pointer(Some(Address::of(LFO, vec![6])))),
            (2, FieldValue::Pointer(Some(Address::of(LFO, vec![AMOUNT_KEY])))),
            (TRACK_TYPE_KEY, FieldValue::Int32(2)),
            (TRACK_REGIONS_KEY, FieldValue::Hook),
            (super::TRACK_CLIPS_KEY, FieldValue::Hook),
            (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(VREGION, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VTRACK, vec![TRACK_REGIONS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::of(VCOLL, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
            (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        graph_box(VCOLL, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(VEVENT, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VCOLL, vec![1])))),
            (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.25))
        ])
    ]);
    engine.transport.play();
    engine.observe_modulators();
    let invalidate: Rc<dyn Fn()> = Rc::new(|| {});
    let (handles, ..) = engine.observe_params(DEV, &[alloc::vec![PATH]], &invalidate);
    let modulators = engine.modulators.clone();
    let sum_at = |position: f64| {modulators.borrow().anchor(0.0, position); handles[0].resolve(position).2};
    // The square's high half at depth 1.0 would be +1.0; the curve holds the amount at 0.25.
    assert!((sum_at(0.0) - 0.25).abs() < 1.0e-6, "the automated amount scales the shape, got {}", sum_at(0.0));
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(VEVENT, vec![13]), old: FieldValue::Float32(0.25), new: FieldValue::Float32(0.75)
    }], &engine.registry).expect("edit the curve");
    engine.sync_modulators();
    assert!((sum_at(0.0) - 0.75).abs() < 1.0e-6, "and an edited curve reaches it, got {}", sum_at(0.0));
    // Paused, the automation HOLDS while the shape keeps running (the two clocks stay apart).
    engine.transport.stop(false);
    engine.sync_modulators();
    assert!((sum_at(0.0) - 0.75).abs() < 1.0e-6, "a paused transport holds the automated amount");
}

// #415: binding a modulator fires its own subscriptions' catch-ups, which run the invalidate closure. Those
// must NOT queue the modulator for another rebind, or every following transaction rebinds it, flags the
// modulation dirty and re-reconciles every unit (the ~10 ms per transaction that starved the render thread).
// A REAL edit on a bound region still queues exactly one rebind, and that rebind clears itself the same way.
#[test]
fn binding_a_modulator_does_not_queue_its_own_rebind() {
    const DEV: Uuid = [140u8; 16];
    const ROOT: Uuid = [141u8; 16];
    const LFO: Uuid = [142u8; 16];
    const ASSIGN: Uuid = [143u8; 16];
    const VTRACK: Uuid = [144u8; 16];
    const VREGION: Uuid = [145u8; 16];
    const VCOLL: Uuid = [146u8; 16];
    const VEVENT: Uuid = [147u8; 16];
    const PATH: u16 = 11;
    const AMOUNT_KEY: u16 = 8;
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(ROOT, "RootBox", &[(11, FieldValue::Hook)]),
        graph_box(DEV, "RevampDeviceBox", &[]),
        graph_box(LFO, "LfoModulatorBox", &[
            (1, FieldValue::Pointer(Some(Address::of(ROOT, vec![11])))),
            (2, FieldValue::Hook), (4, FieldValue::Boolean(true)), (7, FieldValue::Boolean(true)), (6, FieldValue::Hook),
            (10, FieldValue::Int32(crate::modulation::SHAPE_SQUARE)), (11, FieldValue::Int32(4)),
            (12, FieldValue::Float32(0.0)), (13, FieldValue::Float32(0.0)), (8, FieldValue::Float32(1.0)),
            (15, FieldValue::Float32(0.0))
        ]),
        graph_box(ASSIGN, "ModulationBox", &[
            (1, FieldValue::Pointer(Some(Address::of(LFO, vec![2])))),
            (2, FieldValue::Pointer(Some(Address::of(DEV, vec![PATH])))),
            (3, FieldValue::Float32(1.0)), (4, FieldValue::Boolean(true))
        ]),
        // Automation on the modulator's OWN amount: the worst case, its bind also subscribes the track's hubs.
        graph_box(VTRACK, "TrackBox", &[
            (1, FieldValue::Pointer(Some(Address::of(LFO, vec![6])))),
            (2, FieldValue::Pointer(Some(Address::of(LFO, vec![AMOUNT_KEY])))),
            (TRACK_TYPE_KEY, FieldValue::Int32(2)),
            (TRACK_REGIONS_KEY, FieldValue::Hook),
            (super::TRACK_CLIPS_KEY, FieldValue::Hook),
            (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(VREGION, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VTRACK, vec![TRACK_REGIONS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::of(VCOLL, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
            (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        graph_box(VCOLL, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(VEVENT, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VCOLL, vec![1])))),
            (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.25))
        ])
    ]);
    engine.transport.play();
    engine.observe_modulators();
    assert_eq!(engine.modulators.borrow().pending_rebind_count(), 0, "the initial bind queued its own rebind");
    engine.modulation_dirty.set(false);
    // An empty transaction (a selection, a knob at its limit) must leave the modulators untouched.
    let subscriptions = engine.graph.subscription_count();
    engine.graph.transaction(&[], &engine.registry).expect("empty transaction");
    engine.sync_modulators();
    assert_eq!(engine.modulators.borrow().pending_rebind_count(), 0, "an empty transaction queued a rebind");
    assert!(!engine.modulation_dirty.get(), "an empty transaction flagged the modulation dirty");
    assert_eq!(engine.graph.subscription_count(), subscriptions, "an empty transaction re-subscribed");
    // A real edit on the bound region queues ONE rebind, which binds once and clears itself.
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(VREGION, vec![10]), old: FieldValue::Int32(0), new: FieldValue::Int32(960)
    }], &engine.registry).expect("move the region");
    assert_eq!(engine.modulators.borrow().pending_rebind_count(), 1, "a region edit must queue a rebind");
    engine.sync_modulators();
    assert!(engine.modulation_dirty.get(), "a rebind refreshes the units once");
    assert_eq!(engine.modulators.borrow().pending_rebind_count(), 0, "the rebind queued itself again");
    engine.modulation_dirty.set(false);
    engine.graph.transaction(&[], &engine.registry).expect("empty transaction");
    engine.sync_modulators();
    assert_eq!(engine.modulators.borrow().pending_rebind_count(), 0, "the rebind kept the loop alive");
    assert!(!engine.modulation_dirty.get(), "the rebind kept flagging the modulation dirty");
}

// An assignment's DEPTH is a parameter like any other: a Value track on it drives how much of the
// modulator reaches the target.
#[test]
fn an_automated_assignment_depth_scales_the_modulation() {
    const DEV: Uuid = [150u8; 16];
    const ROOT: Uuid = [151u8; 16];
    const LFO: Uuid = [152u8; 16];
    const ASSIGN: Uuid = [153u8; 16];
    const VTRACK: Uuid = [154u8; 16];
    const VREGION: Uuid = [155u8; 16];
    const VCOLL: Uuid = [156u8; 16];
    const VEVENT: Uuid = [157u8; 16];
    const PATH: u16 = 11;
    const DEPTH_KEY: u16 = 3;
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(ROOT, "RootBox", &[(11, FieldValue::Hook)]),
        graph_box(DEV, "RevampDeviceBox", &[]),
        graph_box(LFO, "LfoModulatorBox", &[
            (1, FieldValue::Pointer(Some(Address::of(ROOT, vec![11])))),
            (2, FieldValue::Hook), (4, FieldValue::Boolean(true)), (7, FieldValue::Boolean(true)), (6, FieldValue::Hook),
            (10, FieldValue::Int32(crate::modulation::SHAPE_SQUARE)), (11, FieldValue::Int32(4)),
            (12, FieldValue::Float32(0.0)), (13, FieldValue::Float32(0.0)), (8, FieldValue::Float32(1.0)),
            (15, FieldValue::Float32(0.0))
        ]),
        graph_box(ASSIGN, "ModulationBox", &[
            (1, FieldValue::Pointer(Some(Address::of(LFO, vec![2])))),
            (2, FieldValue::Pointer(Some(Address::of(DEV, vec![PATH])))),
            (3, FieldValue::Float32(1.0)), (4, FieldValue::Boolean(true))
        ]),
        // The lane targets the ASSIGNMENT's depth, and its curve holds 0.25 (bipolar: -0.5).
        graph_box(VTRACK, "TrackBox", &[
            (1, FieldValue::Pointer(Some(Address::of(LFO, vec![6])))),
            (2, FieldValue::Pointer(Some(Address::of(ASSIGN, vec![DEPTH_KEY])))),
            (TRACK_TYPE_KEY, FieldValue::Int32(2)),
            (TRACK_REGIONS_KEY, FieldValue::Hook),
            (super::TRACK_CLIPS_KEY, FieldValue::Hook),
            (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(VREGION, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VTRACK, vec![TRACK_REGIONS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::of(VCOLL, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
            (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        graph_box(VCOLL, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(VEVENT, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VCOLL, vec![1])))),
            (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.25))
        ])
    ]);
    engine.transport.play();
    engine.observe_modulators();
    let invalidate: Rc<dyn Fn()> = Rc::new(|| {});
    let (handles, ..) = engine.observe_params(DEV, &[alloc::vec![PATH]], &invalidate);
    let modulators = engine.modulators.clone();
    let sum_at = |position: f64| {modulators.borrow().anchor(0.0, position); handles[0].resolve(position).2};
    // The square's high half at an automated depth of -0.5 (unit 0.25 through the bipolar mapping).
    assert!((sum_at(0.0) + 0.5).abs() < 1.0e-6, "the curve sets the depth, got {}", sum_at(0.0));
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(VEVENT, vec![13]), old: FieldValue::Float32(0.25), new: FieldValue::Float32(1.0)
    }], &engine.registry).expect("edit the curve");
    engine.sync_modulators();
    assert!((sum_at(0.0) - 1.0).abs() < 1.0e-6, "and an edited curve reaches it, got {}", sum_at(0.0));
}

// The host-side path (strip, sends, composite gains, MIDI CC) resolves per BLOCK, and while paused a block
// carries the FREE-RUNNING pulse. Both curves here, the parameter's own and the assignment's depth, must
// read the song position instead, so they hold while paused and follow a locate. The macro is constant at
#[test]
fn a_modulator_can_drive_an_assignment_depth() {
    const DEV: Uuid = [180u8; 16];
    const ROOT: Uuid = [181u8; 16];
    const CARRIER: Uuid = [182u8; 16];
    const DEPTH_SOURCE: Uuid = [183u8; 16];
    const ASSIGN: Uuid = [184u8; 16];
    const DEPTH_ASSIGN: Uuid = [185u8; 16];
    const PATH: u16 = 11;
    const DEPTH_KEY: u16 = 3;
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(ROOT, "RootBox", &[(11, FieldValue::Hook)]),
        graph_box(DEV, "RevampDeviceBox", &[]),
        // The carrier is a macro at full swing, so the sum IS the depth the chain resolves.
        graph_box(CARRIER, "MacroModulatorBox", &[
            (1, FieldValue::Pointer(Some(Address::of(ROOT, vec![11])))),
            (2, FieldValue::Hook), (4, FieldValue::Boolean(true)), (7, FieldValue::Boolean(true)),
            (6, FieldValue::Hook), (8, FieldValue::Float32(1.0)), (10, FieldValue::Float32(1.0))
        ]),
        graph_box(DEPTH_SOURCE, "MacroModulatorBox", &[
            (1, FieldValue::Pointer(Some(Address::of(ROOT, vec![11])))),
            (2, FieldValue::Hook), (4, FieldValue::Boolean(true)), (7, FieldValue::Boolean(true)),
            (6, FieldValue::Hook), (8, FieldValue::Float32(1.0)), (10, FieldValue::Float32(1.0))
        ]),
        graph_box(ASSIGN, "ModulationBox", &[
            (1, FieldValue::Pointer(Some(Address::of(CARRIER, vec![2])))),
            (2, FieldValue::Pointer(Some(Address::of(DEV, vec![PATH])))),
            (3, FieldValue::Float32(0.0)), (4, FieldValue::Boolean(true))
        ]),
        // Its depth sits at 0, which is unit 0.5 on a bipolar field, so +0.25 lands the depth on 0.5.
        graph_box(DEPTH_ASSIGN, "ModulationBox", &[
            (1, FieldValue::Pointer(Some(Address::of(DEPTH_SOURCE, vec![2])))),
            (2, FieldValue::Pointer(Some(Address::of(ASSIGN, vec![DEPTH_KEY])))),
            (3, FieldValue::Float32(0.25)), (4, FieldValue::Boolean(true))
        ])
    ]);
    engine.observe_modulators();
    let invalidate: Rc<dyn Fn()> = Rc::new(|| {});
    let (handles, ..) = engine.observe_params(DEV, &[alloc::vec![PATH]], &invalidate);
    let sum = handles[0].resolve(0.0).2;
    assert!((sum - 0.5).abs() < 1.0e-6, "the depth is driven to 0.5 and the carrier passes it, got {sum}");
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(DEPTH_ASSIGN, vec![3]), old: FieldValue::Float32(0.25), new: FieldValue::Float32(0.0)
    }], &engine.registry).expect("close the depth modulation");
    engine.sync_modulators();
    let (handles, ..) = engine.observe_params(DEV, &[alloc::vec![PATH]], &invalidate);
    assert!(handles[0].resolve(0.0).2.abs() < 1.0e-6, "and closing it takes the reach back to nothing");
}

// every position, so the modulation contributes nothing that moves.
#[test]
fn a_paused_host_parameter_reads_every_curve_at_the_song_position() {
    const DEV: Uuid = [160u8; 16];
    const ROOT: Uuid = [161u8; 16];
    const MACRO: Uuid = [162u8; 16];
    const ASSIGN: Uuid = [163u8; 16];
    const VTRACK: Uuid = [164u8; 16];
    const VREGION: Uuid = [165u8; 16];
    const VCOLL: Uuid = [166u8; 16];
    const VEVENT: Uuid = [167u8; 16];
    const VEVENT2: Uuid = [168u8; 16];
    const BTRACK: Uuid = [169u8; 16];
    const BREGION: Uuid = [170u8; 16];
    const BCOLL: Uuid = [171u8; 16];
    const BEVENT: Uuid = [172u8; 16];
    const BEVENT2: Uuid = [173u8; 16];
    const PATH: u16 = 11;
    const DEPTH_KEY: u16 = 3;
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(ROOT, "RootBox", &[(11, FieldValue::Hook)]),
        graph_box(DEV, "RevampDeviceBox", &[]),
        graph_box(MACRO, "MacroModulatorBox", &[
            (1, FieldValue::Pointer(Some(Address::of(ROOT, vec![11])))),
            (2, FieldValue::Hook), (4, FieldValue::Boolean(true)), (7, FieldValue::Boolean(true)),
            (6, FieldValue::Hook), (8, FieldValue::Float32(1.0)), (10, FieldValue::Float32(1.0))
        ]),
        graph_box(ASSIGN, "ModulationBox", &[
            (1, FieldValue::Pointer(Some(Address::of(MACRO, vec![2])))),
            (2, FieldValue::Pointer(Some(Address::of(DEV, vec![PATH])))),
            (3, FieldValue::Float32(1.0)), (4, FieldValue::Boolean(true))
        ]),
        // The depth's lane steps from 0.75 (bipolar 0.5) to 1.0 (bipolar 1.0) half a bar in.
        graph_box(VTRACK, "TrackBox", &[
            (1, FieldValue::Pointer(Some(Address::of(MACRO, vec![6])))),
            (2, FieldValue::Pointer(Some(Address::of(ASSIGN, vec![DEPTH_KEY])))),
            (TRACK_TYPE_KEY, FieldValue::Int32(2)),
            (TRACK_REGIONS_KEY, FieldValue::Hook),
            (super::TRACK_CLIPS_KEY, FieldValue::Hook),
            (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(VREGION, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VTRACK, vec![TRACK_REGIONS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::of(VCOLL, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
            (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        graph_box(VCOLL, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(VEVENT, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VCOLL, vec![1])))),
            (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.75))
        ]),
        graph_box(VEVENT2, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(VCOLL, vec![1])))),
            (10, FieldValue::Int32(1920)), (13, FieldValue::Float32(1.0))
        ]),
        // The parameter's OWN lane, stepping 0.25 -> 0.75 at the same half bar.
        graph_box(BTRACK, "TrackBox", &[
            (1, FieldValue::Pointer(Some(Address::of(MACRO, vec![6])))),
            (2, FieldValue::Pointer(Some(Address::of(DEV, vec![PATH])))),
            (TRACK_TYPE_KEY, FieldValue::Int32(2)),
            (TRACK_REGIONS_KEY, FieldValue::Hook),
            (super::TRACK_CLIPS_KEY, FieldValue::Hook),
            (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
        ]),
        graph_box(BREGION, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(BTRACK, vec![TRACK_REGIONS_KEY])))),
            (2, FieldValue::Pointer(Some(Address::of(BCOLL, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
            (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        graph_box(BCOLL, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(BEVENT, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(BCOLL, vec![1])))),
            (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.25))
        ]),
        graph_box(BEVENT2, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(BCOLL, vec![1])))),
            (10, FieldValue::Int32(1920)), (13, FieldValue::Float32(0.75))
        ])
    ]);
    engine.observe_modulators();
    let invalidate: Rc<dyn Fn()> = Rc::new(|| {});
    let (handles, ..) = engine.observe_params(DEV, &[alloc::vec![PATH]], &invalidate);
    let handle = &handles[0];
    unsafe { *crate::SONG_POSITION.get() = 960.0; }
    let (base_before, _, depth_before) = handle.resolve_held(960.0, false);
    let (base_after, _, depth_after) = handle.resolve_held(2880.0, false);
    assert!((base_before - base_after).abs() < 1.0e-6,
        "the free-running block must not advance the parameter's curve, got {base_before} then {base_after}");
    assert!((depth_before - depth_after).abs() < 1.0e-6,
        "nor the depth curve, got {depth_before} then {depth_after}");
    // And it is the SONG position that is read, so a locate while paused reaches both.
    unsafe { *crate::SONG_POSITION.get() = 2880.0; }
    let (base_moved, _, depth_moved) = handle.resolve_held(960.0, false);
    assert!((depth_moved - depth_before).abs() > 1.0e-6, "locating re-reads the depth, got {depth_moved}");
    assert!((base_moved - base_before).abs() > 1.0e-6, "and the parameter's own curve, got {base_moved}");
}

// A modulator driving ANOTHER modulator's parameter: the same binding carries the assignment, and the
// per-quantum refresh is what keeps it from recursing.
#[test]
fn a_modulator_can_drive_another_modulators_parameter() {
    const DEV: Uuid = [140u8; 16];
    const ROOT: Uuid = [141u8; 16];
    const SHAPER: Uuid = [142u8; 16]; // the macro that drives the LFO's amount
    const LFO: Uuid = [143u8; 16];
    const TO_LFO: Uuid = [144u8; 16];
    const TO_DEVICE: Uuid = [145u8; 16];
    const PATH: u16 = 11;
    const AMOUNT_KEY: u16 = 8;
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(ROOT, "RootBox", &[(11, FieldValue::Hook)]),
        graph_box(DEV, "RevampDeviceBox", &[]),
        graph_box(SHAPER, "MacroModulatorBox", &[
            (1, FieldValue::Pointer(Some(Address::of(ROOT, vec![11])))),
            (2, FieldValue::Hook), (4, FieldValue::Boolean(true)), (7, FieldValue::Boolean(true)), (6, FieldValue::Hook),
            (8, FieldValue::Float32(1.0)), (10, FieldValue::Float32(0.25))
        ]),
        graph_box(LFO, "LfoModulatorBox", &[
            (1, FieldValue::Pointer(Some(Address::of(ROOT, vec![11])))),
            (2, FieldValue::Hook), (4, FieldValue::Boolean(true)), (7, FieldValue::Boolean(true)), (6, FieldValue::Hook),
            (10, FieldValue::Int32(crate::modulation::SHAPE_SQUARE)), (11, FieldValue::Int32(4)),
            (12, FieldValue::Float32(0.0)), (13, FieldValue::Float32(0.0)), (8, FieldValue::Float32(1.0)),
            (15, FieldValue::Float32(0.0))
        ]),
        // macro -> LFO.amount at depth 1.0: emitting -0.5 (the fader a quarter up) pulls the amount to 0.5.
        graph_box(TO_LFO, "ModulationBox", &[
            (1, FieldValue::Pointer(Some(Address::of(SHAPER, vec![2])))),
            (2, FieldValue::Pointer(Some(Address::of(LFO, vec![AMOUNT_KEY])))),
            (3, FieldValue::Float32(1.0)), (4, FieldValue::Boolean(true))
        ]),
        graph_box(TO_DEVICE, "ModulationBox", &[
            (1, FieldValue::Pointer(Some(Address::of(LFO, vec![2])))),
            (2, FieldValue::Pointer(Some(Address::of(DEV, vec![PATH])))),
            (3, FieldValue::Float32(1.0)), (4, FieldValue::Boolean(true))
        ])
    ]);
    engine.observe_modulators();
    let invalidate: Rc<dyn Fn()> = Rc::new(|| {});
    let (handles, ..) = engine.observe_params(DEV, &[alloc::vec![PATH]], &invalidate);
    let modulators = engine.modulators.clone();
    let sum_at = |position: f64| {modulators.borrow().anchor(0.0, position); handles[0].resolve(position).2};
    assert!((sum_at(0.0) - 0.5).abs() < 1.0e-6, "the macro scales the LFO's amount, got {}", sum_at(0.0));
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(SHAPER, vec![10]), old: FieldValue::Float32(0.25), new: FieldValue::Float32(0.5)
    }], &engine.registry).expect("centre the macro");
    engine.sync_modulators();
    assert!((sum_at(0.0) - 1.0).abs() < 1.0e-6, "and letting it go restores the full amount, got {}", sum_at(0.0));
}

// The macro is a modulator without a clock: one stored value, the same sum at every position.
#[test]
fn a_macro_modulator_holds_its_value_at_every_position() {
    const DEV: Uuid = [120u8; 16];
    const ROOT: Uuid = [121u8; 16];
    const MACRO: Uuid = [122u8; 16];
    const ASSIGN: Uuid = [123u8; 16];
    const PATH: u16 = 11;
    const BAR: f64 = 3840.0;
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(ROOT, "RootBox", &[(11, FieldValue::Hook)]),
        graph_box(DEV, "RevampDeviceBox", &[]),
        graph_box(MACRO, "MacroModulatorBox", &[
            (1, FieldValue::Pointer(Some(Address::of(ROOT, vec![11])))),
            (2, FieldValue::Hook), (4, FieldValue::Boolean(true)), (7, FieldValue::Boolean(true)),
            (8, FieldValue::Float32(1.0)), (10, FieldValue::Float32(0.75))
        ]),
        graph_box(ASSIGN, "ModulationBox", &[
            (1, FieldValue::Pointer(Some(Address::of(MACRO, vec![2])))),
            (2, FieldValue::Pointer(Some(Address::of(DEV, vec![PATH])))),
            (3, FieldValue::Float32(0.5)), (4, FieldValue::Boolean(true))
        ])
    ]);
    engine.observe_modulators();
    let invalidate: Rc<dyn Fn()> = Rc::new(|| {});
    let (handles, ..) = engine.observe_params(DEV, &[alloc::vec![PATH]], &invalidate);
    let handle = &handles[0];
    let modulators = engine.modulators.clone();
    let sum_at = |position: f64| {modulators.borrow().anchor(0.0, position); handle.resolve(position).2};
    assert!((sum_at(0.0) - 0.25).abs() < 1.0e-6, "emitting 0.5 at depth 0.5, got {}", sum_at(0.0));
    assert!((sum_at(BAR * 0.37) - 0.25).abs() < 1.0e-6, "and it never moves with the position");
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(MACRO, vec![10]), old: FieldValue::Float32(0.75), new: FieldValue::Float32(0.0)
    }], &engine.registry).expect("turn the macro down");
    engine.sync_modulators();
    assert!((sum_at(0.0) + 0.5).abs() < 1.0e-6, "it reaches the negative half too, got {}", sum_at(0.0));
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(MACRO, vec![10]), old: FieldValue::Float32(0.0), new: FieldValue::Float32(0.5)
    }], &engine.registry).expect("centre the macro");
    engine.sync_modulators();
    assert!(sum_at(0.0).abs() < 1.0e-6, "a macro at rest adds nothing, got {}", sum_at(0.0));
}

// The shared flags survive a rebind. A value edit re-binds the modulator, and a rebind drops every
// subscription the entry holds, so a flag observed anywhere but inside `bind_modulator` went deaf after the
// first edit: the polarity switch and the enable toggle both stopped reaching the engine.
#[test]
fn the_shared_flags_keep_reaching_the_engine_after_a_rebind() {
    const DEV: Uuid = [150u8; 16];
    const ROOT: Uuid = [151u8; 16];
    const MACRO: Uuid = [152u8; 16];
    const ASSIGN: Uuid = [153u8; 16];
    const PATH: u16 = 11;
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(ROOT, "RootBox", &[(11, FieldValue::Hook)]),
        graph_box(DEV, "RevampDeviceBox", &[]),
        graph_box(MACRO, "MacroModulatorBox", &[
            (1, FieldValue::Pointer(Some(Address::of(ROOT, vec![11])))),
            (2, FieldValue::Hook), (4, FieldValue::Boolean(true)), (7, FieldValue::Boolean(true)),
            (8, FieldValue::Float32(1.0)), (10, FieldValue::Float32(1.0))
        ]),
        graph_box(ASSIGN, "ModulationBox", &[
            (1, FieldValue::Pointer(Some(Address::of(MACRO, vec![2])))),
            (2, FieldValue::Pointer(Some(Address::of(DEV, vec![PATH])))),
            (3, FieldValue::Float32(1.0)), (4, FieldValue::Boolean(true))
        ])
    ]);
    engine.observe_modulators();
    let invalidate: Rc<dyn Fn()> = Rc::new(|| {});
    let (handles, ..) = engine.observe_params(DEV, &[alloc::vec![PATH]], &invalidate);
    let sum_at = || handles[0].resolve(0.0).2;
    assert!((sum_at() - 1.0).abs() < 1.0e-6, "the fader at the top emits its maximum, got {}", sum_at());
    // A value edit, which is what re-binds the modulator.
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(MACRO, vec![10]), old: FieldValue::Float32(1.0), new: FieldValue::Float32(0.0)
    }], &engine.registry).expect("pull the fader down");
    engine.sync_modulators();
    assert!((sum_at() + 1.0).abs() < 1.0e-6, "the bottom is the negative maximum while bipolar");
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(MACRO, vec![7]), old: FieldValue::Boolean(true), new: FieldValue::Boolean(false)
    }], &engine.registry).expect("go unipolar");
    engine.sync_modulators();
    assert!(sum_at().abs() < 1.0e-6, "unipolar reads the same fader off the bottom, got {}", sum_at());
    engine.graph.transaction(&[Update::Primitive {
        address: Address::of(MACRO, vec![4]), old: FieldValue::Boolean(true), new: FieldValue::Boolean(false)
    }], &engine.registry).expect("disable the modulator");
    engine.sync_modulators();
    assert!(sum_at().is_nan(), "and disabling it still reads as NO modulation, got {}", sum_at());
}

// The paused split: while the transport stands still the blocks carry a FREE-RUNNING position, which the
// modulation follows while the automation stays frozen at the song position.
#[test]
fn a_paused_transport_moves_the_modulation_but_not_the_automation() {
    const DEV: Uuid = [94u8; 16];
    const ROOT: Uuid = [95u8; 16];
    const LFO: Uuid = [96u8; 16];
    const ASSIGN: Uuid = [97u8; 16];
    const TRACK: Uuid = [98u8; 16];
    const REGION: Uuid = [99u8; 16];
    const COL: Uuid = [100u8; 16];
    const EVENT_A: Uuid = [101u8; 16];
    const EVENT_B: Uuid = [102u8; 16];
    const PATH: u16 = 11;
    const BAR: f64 = 3840.0;
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(ROOT, "RootBox", &[(11, FieldValue::Hook)]),
        graph_box(DEV, "RevampDeviceBox", &[]),
        graph_box(LFO, "LfoModulatorBox", &[
            (1, FieldValue::Pointer(Some(Address::of(ROOT, vec![11])))),
            (2, FieldValue::Hook), (4, FieldValue::Boolean(true)), (7, FieldValue::Boolean(true)),
            (10, FieldValue::Int32(crate::modulation::SHAPE_SQUARE)), (11, FieldValue::Int32(4)),
            (12, FieldValue::Float32(0.0)), (13, FieldValue::Float32(0.0)), (8, FieldValue::Float32(1.0))
        ]),
        graph_box(ASSIGN, "ModulationBox", &[
            (1, FieldValue::Pointer(Some(Address::of(LFO, vec![2])))),
            (2, FieldValue::Pointer(Some(Address::of(DEV, vec![PATH])))),
            (3, FieldValue::Float32(0.5)), (4, FieldValue::Boolean(true))
        ]),
        // A ramp over the bar, so reading it at a moving position would be obvious.
        graph_box(TRACK, "TrackBox", &[
            (2, FieldValue::Pointer(Some(Address::of(DEV, vec![PATH])))), (3, FieldValue::Hook)
        ]),
        graph_box(REGION, "ValueRegionBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TRACK, vec![3])))),
            (2, FieldValue::Pointer(Some(Address::of(COL, vec![2])))),
            (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
            (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
        ]),
        graph_box(COL, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(EVENT_A, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(COL, vec![1])))),
            (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.0))
        ]),
        graph_box(EVENT_B, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(COL, vec![1])))),
            (10, FieldValue::Int32(3840)), (13, FieldValue::Float32(1.0))
        ])
    ]);
    engine.observe_modulators();
    let invalidate: Rc<dyn Fn()> = Rc::new(|| {});
    let (handles, ..) = engine.observe_params(DEV, &[alloc::vec![PATH]], &invalidate);
    let handle = &handles[0];
    // Song frozen at the bar start, the modulator turning on into the square's LOW half.
    let modulators = engine.modulators.clone();
    modulators.borrow().anchor(0.0, 0.0);
    let (frozen, kind, first) = handle.resolve_split(0.0, 0.0);
    assert_eq!(kind, abi::PARAM_KIND_UNIT, "the automation covers the position");
    modulators.borrow().advance(0.0, BAR * 0.75);
    let (held, _, second) = handle.resolve_split(0.0, BAR * 0.75);
    assert_eq!(held, frozen, "the automation HOLDS at the frozen song position while paused");
    assert!((first - 0.5).abs() < 1.0e-6, "the modulation was high, got {first}");
    assert!((second + 0.5).abs() < 1.0e-6, "and keeps turning while paused, got {second}");
    // Playing, both positions advance together and the ramp moves with them.
    let (playing, ..) = handle.resolve_split(BAR * 0.5, BAR * 0.5);
    assert!(playing > frozen, "the automation ramp advances once the song position moves");
}

// ---- Audio sink -------------------------------------------------------------------------------------------
// An `AudioSinkDeviceBox` is an engine-owned chain member: its tap is summed into its target bus by
// `resolve_sinks` (registered bus + enabled device only, no master fallback), the chain continues from its
// own output. These tests cover the routing state machine; the audio itself is covered by the engine-env
// processor tests and the core-wasm e2e renders.
const SINK_UNIT: Uuid = [90u8; 16];
const SINK_INSTR: Uuid = [91u8; 16];
const SINK: Uuid = [92u8; 16];
const SINK_BUS_UNIT: Uuid = [93u8; 16];
const SINK_BUS_BOX: Uuid = [94u8; 16];
const SINK_OTHER_UNIT: Uuid = [95u8; 16];
const SINK_OTHER_INSTR: Uuid = [96u8; 16];
const BUS_INPUT_KEY: u16 = 3; // AudioBusBox.input (the sink's `targetBus` points at it)
const SLOT_AUDIO_FIELD: u16 = 40; // the test slot instrument's audio-fx hub (a Playfield slot mirror)

fn sink_unit_fields() -> Vec<(u16, FieldValue)> {
    alloc::vec![
        (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
        (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook),
        (UNIT_SOLO_KEY, FieldValue::Boolean(false))
    ]
}

fn sink_box(uuid: Uuid, host: Address, target: Option<Address>) -> GraphBox {
    graph_box(uuid, SINK_BOX_TYPE, &[
        (HOST_KEY, FieldValue::Pointer(Some(host))),
        (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
        (DEVICE_ENABLED_KEY, FieldValue::Boolean(true)),
        (SINK_PASS_KEY, FieldValue::Float32(f32::NEG_INFINITY)),
        (SINK_TARGET_KEY, FieldValue::Pointer(target))
    ])
}

fn sink_bus_boxes() -> Vec<GraphBox> {
    alloc::vec![
        graph_box(SINK_BUS_UNIT, "AudioUnitBox", &sink_unit_fields()),
        graph_box(SINK_BUS_BOX, "AudioBusBox", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(SINK_BUS_UNIT, vec![UNIT_INPUT_KEY])))),
            (BUS_INPUT_KEY, FieldValue::Hook),
            (BUS_ENABLED_KEY, FieldValue::Boolean(true))
        ])
    ]
}

fn bus_input() -> Address {
    Address::of(SINK_BUS_BOX, vec![BUS_INPUT_KEY])
}

// A leaf unit (instrument + one sink at chain index 0) next to a bus unit, the bus built first so it is
// registered when the sink resolves.
fn sink_leaf_engine(target: Option<Address>) -> Engine {
    sink_leaf_engine_with(target, Vec::new(), &[])
}

fn sink_leaf_engine_with(target: Option<Address>, extra_boxes: Vec<GraphBox>, extra_units: &[Uuid]) -> Engine {
    let mut engine = engine_with_devices();
    let mut boxes = sink_bus_boxes();
    boxes.extend(alloc::vec![
        graph_box(SINK_UNIT, "AudioUnitBox", &sink_unit_fields()),
        graph_box(SINK_INSTR, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(SINK_UNIT, vec![UNIT_INPUT_KEY]))))]),
        sink_box(SINK, Address::of(SINK_UNIT, vec![UNIT_AUDIO_KEY]), target)
    ]);
    boxes.extend(extra_boxes);
    engine.graph = BoxGraph::from_boxes(boxes);
    for uuid in [SINK_BUS_UNIT, SINK_UNIT].iter().chain(extra_units.iter()).copied() {
        let mut unit = engine.build_unit(uuid);
        engine.reconcile_one(&mut unit);
        engine.audio_units.push(unit);
    }
    engine.resolve_outputs();
    engine.resolve_sinks();
    engine
}

// Every sink a unit holds: (node, resolved target bus).
fn sinks_of(engine: &mut Engine, unit: Uuid) -> Vec<(NodeId, Option<Uuid>)> {
    let binding = engine.audio_units.iter_mut().find(|binding| binding.unit == unit).expect("unit");
    let mut found = Vec::new();
    for_each_sink_in_wired(&mut binding.wired, &mut |sink| found.push((sink.node_id, sink.target.map(|(bus, _)| bus))));
    found
}

// Whether every sink of the unit got its chain input wired (a wire loop that skips the Sink variant leaves it a
// silent identity: the e2e stack-entry case caught exactly that).
fn sinks_have_sources(engine: &mut Engine, unit: Uuid) -> bool {
    let binding = engine.audio_units.iter_mut().find(|binding| binding.unit == unit).expect("unit");
    let mut all = true;
    for_each_sink_in_wired(&mut binding.wired, &mut |sink| all &= sink.proc.borrow().has_audio_source());
    all
}

fn bus_sources(engine: &Engine, bus: Uuid) -> usize {
    engine.bus_registry.get(&bus).map_or(0, |(sum, _)| sum.borrow().audio_source_count())
}

fn edges_of(engine: &Engine, unit: Uuid) -> Vec<(NodeId, NodeId)> {
    let binding = engine.audio_units.iter().find(|binding| binding.unit == unit).expect("unit");
    leaf_edges(binding)
}

fn edit(engine: &mut Engine, update: Update) {
    engine.graph.transaction(&[update], &engine.registry).expect("edit");
    engine.reconcile_units();
}

#[test]
fn a_sink_in_a_leaf_chain_taps_into_its_target_bus() {
    let mut engine = sink_leaf_engine(Some(bus_input()));
    let sinks = sinks_of(&mut engine, SINK_UNIT);
    assert_eq!(sinks.len(), 1, "the sink is ONE chain member");
    let (sink_node, target) = sinks[0];
    assert_eq!(target, Some(SINK_BUS_BOX), "resolved to the registered bus");
    assert_eq!(bus_sources(&engine, SINK_BUS_BOX), 1, "the bus sums the sink's tap");
    assert!(node_in_path(&edges_of(&engine, SINK_UNIT), sink_node), "the sink sits in the unit chain");
    assert!(sinks_have_sources(&mut engine, SINK_UNIT), "the leaf wire loop feeds the sink its input");
    let (_, audio) = leaf_nodes(engine.audio_units.iter().find(|binding| binding.unit == SINK_UNIT).unwrap());
    assert_eq!(audio, alloc::vec![sink_node], "the chain continues from the sink's own node");
}

#[test]
fn a_sink_without_a_target_or_with_an_unregistered_one_stays_unwired() {
    let mut engine = sink_leaf_engine(None);
    assert_eq!(sinks_of(&mut engine, SINK_UNIT)[0].1, None, "no target: no route (and no master fallback)");
    assert_eq!(bus_sources(&engine, SINK_BUS_BOX), 0);
    // Point it at a uuid that is not a registered bus (the primary bus is never registered): still unwired.
    let stray = Address::of([99u8; 16], vec![BUS_INPUT_KEY]);
    edit(&mut engine, Update::Pointer {address: Address::of(SINK, vec![SINK_TARGET_KEY]), old: None, new: Some(stray.clone())});
    assert_eq!(sinks_of(&mut engine, SINK_UNIT)[0].1, None, "an unregistered target is silence, not the master");
    // Now the real bus: the pointer monitor enqueues the unit, the pass wires it.
    edit(&mut engine, Update::Pointer {address: Address::of(SINK, vec![SINK_TARGET_KEY]), old: Some(stray), new: Some(bus_input())});
    assert_eq!(sinks_of(&mut engine, SINK_UNIT)[0].1, Some(SINK_BUS_BOX));
    assert_eq!(bus_sources(&engine, SINK_BUS_BOX), 1);
    // And back to none: detached, the bus sums nothing again.
    edit(&mut engine, Update::Pointer {address: Address::of(SINK, vec![SINK_TARGET_KEY]), old: Some(bus_input()), new: None});
    assert_eq!(sinks_of(&mut engine, SINK_UNIT)[0].1, None);
    assert_eq!(bus_sources(&engine, SINK_BUS_BOX), 0, "a re-point away removes the tap from the old sum");
}

#[test]
fn a_disabled_sink_is_bypassed_and_detached_and_re_enabling_restores_both() {
    let mut engine = sink_leaf_engine(Some(bus_input()));
    let (sink_node, _) = sinks_of(&mut engine, SINK_UNIT)[0];
    edit(&mut engine, Update::Primitive {address: Address::of(SINK, vec![DEVICE_ENABLED_KEY]), old: FieldValue::Boolean(true), new: FieldValue::Boolean(false)});
    let (node_after, target_after) = sinks_of(&mut engine, SINK_UNIT)[0];
    assert_eq!(node_after, sink_node, "the processor persists across the toggle (edge-only)");
    assert_eq!(target_after, None, "disabled: the tap is detached (it is never processed, so never summed stale)");
    assert_eq!(bus_sources(&engine, SINK_BUS_BOX), 0);
    assert!(!node_in_path(&edges_of(&engine, SINK_UNIT), sink_node), "bypassed in the chain");
    edit(&mut engine, Update::Primitive {address: Address::of(SINK, vec![DEVICE_ENABLED_KEY]), old: FieldValue::Boolean(false), new: FieldValue::Boolean(true)});
    assert_eq!(sinks_of(&mut engine, SINK_UNIT)[0], (sink_node, Some(SINK_BUS_BOX)));
    assert_eq!(bus_sources(&engine, SINK_BUS_BOX), 1);
    assert!(node_in_path(&edges_of(&engine, SINK_UNIT), sink_node));
}

#[test]
fn the_pass_level_reaches_the_processor_live_without_a_rewire() {
    let mut engine = sink_leaf_engine(Some(bus_input()));
    let params_of = |engine: &mut Engine| {
        let binding = engine.audio_units.iter_mut().find(|binding| binding.unit == SINK_UNIT).unwrap();
        let mut found = None;
        for_each_sink_in_wired(&mut binding.wired, &mut |sink| found = Some(sink.params.clone()));
        found.expect("sink")
    };
    assert_eq!(params_of(&mut engine).gain_db.get(), f32::NEG_INFINITY, "the box default (-inf dB) was caught up");
    engine.dirty_units.borrow_mut().clear(); // the build itself enqueued; only the edit below is under test
    engine.graph.transaction(&[Update::Primitive {address: Address::of(SINK, vec![SINK_PASS_KEY]), old: FieldValue::Float32(f32::NEG_INFINITY), new: FieldValue::Float32(-6.0)}], &engine.registry).expect("edit");
    // The automation observer enqueues the unit for a params refresh (like any knob drag), but the value is
    // already live before any reconcile runs.
    assert_eq!(params_of(&mut engine).gain_db.get(), -6.0, "set by the field observer, no reconcile needed");
}

#[test]
fn removing_a_sink_detaches_it_and_releases_its_observations() {
    let mut engine = sink_leaf_engine(Some(bus_input()));
    let (sink_node, _) = sinks_of(&mut engine, SINK_UNIT)[0];
    let before = engine.graph.subscription_count();
    edit(&mut engine, Update::Pointer {address: Address::of(SINK, vec![HOST_KEY]), old: Some(Address::of(SINK_UNIT, vec![UNIT_AUDIO_KEY])), new: None});
    assert!(sinks_of(&mut engine, SINK_UNIT).is_empty(), "the member left the chain");
    assert_eq!(bus_sources(&engine, SINK_BUS_BOX), 0, "its tap left the bus sum");
    assert!(!engine.context.has_node(sink_node), "its node is gone");
    // 3 sink observations (targetBus monitor, pass observer, enabled monitor) + the pass automation observation
    // (2, see `observe_param`) + the chain collection's per-member index observer.
    assert_eq!(engine.graph.subscription_count(), before - 6, "every observation of the removed sink is released");
}

#[test]
fn removing_the_target_bus_detaches_the_sink() {
    let mut engine = sink_leaf_engine(Some(bus_input()));
    assert_eq!(bus_sources(&engine, SINK_BUS_BOX), 1);
    let index = engine.audio_units.iter().position(|binding| binding.unit == SINK_BUS_UNIT).unwrap();
    let bus_unit = engine.audio_units.remove(index);
    engine.teardown_unit(bus_unit);
    engine.resolve_sinks();
    assert!(!engine.bus_registry.contains_key(&SINK_BUS_BOX), "the bus left the registry");
    assert_eq!(sinks_of(&mut engine, SINK_UNIT)[0].1, None, "the sink no longer claims the vanished bus");
}

#[test]
fn a_sink_targeting_its_own_bus_is_left_unrouted() {
    // The sink sits in the BUS unit's own chain and points at that bus: sum -> ... -> sink -> sum is a cycle.
    let mut engine = engine_with_devices();
    let mut boxes = sink_bus_boxes();
    boxes.push(sink_box(SINK, Address::of(SINK_BUS_UNIT, vec![UNIT_AUDIO_KEY]), Some(bus_input())));
    engine.graph = BoxGraph::from_boxes(boxes);
    let mut unit = engine.build_unit(SINK_BUS_UNIT);
    engine.reconcile_one(&mut unit);
    engine.audio_units.push(unit);
    engine.resolve_outputs();
    engine.resolve_sinks();
    let sinks = sinks_of(&mut engine, SINK_BUS_UNIT);
    assert_eq!(sinks.len(), 1, "a bus unit's chain builds the sink like any other");
    assert_eq!(sinks[0].1, None, "a feedback loop is left unrouted");
    assert_eq!(bus_sources(&engine, SINK_BUS_BOX), 0);
}

#[test]
fn a_sink_counts_like_a_send_for_solo() {
    let mut engine = sink_leaf_engine_with(Some(bus_input()), alloc::vec![
        graph_box(SINK_OTHER_UNIT, "AudioUnitBox", &sink_unit_fields()),
        graph_box(SINK_OTHER_INSTR, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(SINK_OTHER_UNIT, vec![UNIT_INPUT_KEY]))))])
    ], &[SINK_OTHER_UNIT]);
    let params_of = |engine: &Engine, uuid: Uuid| engine.audio_units.iter().find(|unit| unit.unit == uuid).expect("unit").strip_params.clone();
    let set_solo = |engine: &mut Engine, uuid: Uuid, from: bool, to: bool| engine.graph.transaction(&[Update::Primitive {
        address: Address::of(uuid, vec![UNIT_SOLO_KEY]), old: FieldValue::Boolean(from), new: FieldValue::Boolean(to)
    }], &engine.registry).expect("toggle solo");
    // Soloing the sink's unit keeps the bus it feeds audible.
    set_solo(&mut engine, SINK_UNIT, false, true);
    engine.update_solo();
    assert!(!params_of(&engine, SINK_UNIT).forced_silent.get());
    assert!(!params_of(&engine, SINK_BUS_UNIT).forced_silent.get(), "the sink's target bus stays audible");
    assert!(params_of(&engine, SINK_OTHER_UNIT).forced_silent.get(), "an unrelated unit is forced silent");
    set_solo(&mut engine, SINK_UNIT, true, false);
    // Soloing the bus keeps its sink feeder audible.
    set_solo(&mut engine, SINK_BUS_UNIT, false, true);
    engine.update_solo();
    assert!(!params_of(&engine, SINK_BUS_UNIT).forced_silent.get());
    assert!(!params_of(&engine, SINK_UNIT).forced_silent.get(), "the sink feeder stays audible (virtual solo)");
    assert!(params_of(&engine, SINK_OTHER_UNIT).forced_silent.get());
    // #625: a unit silenced by solo feeds its sink no more, the sink taps before the strip
    let sink_silent = |engine: &mut Engine| {
        let binding = engine.audio_units.iter_mut().find(|binding| binding.unit == SINK_UNIT).expect("unit");
        let mut found = Vec::new();
        for_each_sink_in_wired(&mut binding.wired, &mut |sink| found.push(sink.params.silent.get()));
        found
    };
    assert_eq!(sink_silent(&mut engine), vec![false], "a kept feeder's sink feeds the bus");
    set_solo(&mut engine, SINK_BUS_UNIT, true, false);
    set_solo(&mut engine, SINK_OTHER_UNIT, false, true);
    engine.update_solo();
    assert!(params_of(&engine, SINK_UNIT).forced_silent.get());
    assert_eq!(sink_silent(&mut engine), vec![true], "a silenced unit's sink is silent");
    set_solo(&mut engine, SINK_OTHER_UNIT, true, false);
    engine.update_solo();
    assert_eq!(sink_silent(&mut engine), vec![false], "without a solo the sink feeds again");
}

#[test]
fn a_sink_inside_a_composite_slot_chain_taps_into_the_bus() {
    // The #350 case: a Playfield-style slot's own audio chain carries the sink.
    let mut engine = composite_engine();
    engine.devices[0].audio_effects_field = SLOT_AUDIO_FIELD;
    let mut boxes = sink_bus_boxes();
    boxes.extend(alloc::vec![
        graph_box(UNIT, "AudioUnitBox", &sink_unit_fields()),
        graph_box(COMPOSITE, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY])))),
            (CHILDREN_FIELD, FieldValue::Hook)
        ]),
        graph_box(CHILD_A, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD])))),
            (CHILD_ENABLED_KEY, FieldValue::Boolean(true)),
            (SLOT_AUDIO_FIELD, FieldValue::Hook)
        ]),
        sink_box(SINK, Address::of(CHILD_A, vec![SLOT_AUDIO_FIELD]), Some(bus_input()))
    ]);
    engine.graph = BoxGraph::from_boxes(boxes);
    for uuid in [SINK_BUS_UNIT, UNIT] {
        let mut unit = engine.build_unit(uuid);
        engine.reconcile_one(&mut unit);
        engine.audio_units.push(unit);
    }
    engine.resolve_outputs();
    engine.resolve_sinks();
    let sinks = sinks_of(&mut engine, UNIT);
    assert_eq!(sinks.len(), 1, "the slot chain's sink is reached through the composite cascade");
    assert_eq!(sinks[0].1, Some(SINK_BUS_BOX));
    assert_eq!(bus_sources(&engine, SINK_BUS_BOX), 1);
    let binding = engine.audio_units.iter().find(|binding| binding.unit == UNIT).unwrap();
    assert_eq!(child_audio_members(binding, CHILD_A), Some(1), "the sink is the slot's one audio member");
    assert_eq!(child_wired_audio(binding, CHILD_A), Some(1), "and it is wired into the slot chain");
    assert!(sinks_have_sources(&mut engine, UNIT), "the slot wire loop feeds the sink its input");
}

#[test]
fn a_sink_inside_an_effect_composite_entry_taps_into_the_bus() {
    let mut engine = engine_with_composite();
    let mut boxes = sink_bus_boxes();
    boxes.extend(alloc::vec![
        graph_box(UNIT, "AudioUnitBox", &sink_unit_fields()),
        graph_box(INSTR, "TestInstrument", &[(HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))]),
        graph_box(COMP, "TestComposite", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])))),
            (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
            (DEVICE_ENABLED_KEY, FieldValue::Boolean(true)),
            (ENTRIES_FIELD, FieldValue::Hook),
            (INPUT_TAP_FIELD, FieldValue::Hook),
            (DRY_KEY, FieldValue::Float32(f32::NEG_INFINITY)),
            (WET_KEY, FieldValue::Float32(0.0))
        ]),
        entry_box(ENTRY_A, 0, "A"),
        sink_box(SINK, Address::of(ENTRY_A, vec![ENTRY_CHAIN_FIELD]), Some(bus_input()))
    ]);
    engine.graph = BoxGraph::from_boxes(boxes);
    for uuid in [SINK_BUS_UNIT, UNIT] {
        let mut unit = engine.build_unit(uuid);
        engine.reconcile_one(&mut unit);
        engine.audio_units.push(unit);
    }
    engine.resolve_outputs();
    engine.resolve_sinks();
    let sinks = sinks_of(&mut engine, UNIT);
    assert_eq!(sinks.len(), 1, "the entry chain's sink is reached through the effect composite");
    assert_eq!(sinks[0].1, Some(SINK_BUS_BOX));
    assert_eq!(bus_sources(&engine, SINK_BUS_BOX), 1);
    assert!(sinks_have_sources(&mut engine, UNIT), "the entry wire loop feeds the sink its input");
    // Removing the whole composite tears the nested sink down with it.
    edit(&mut engine, Update::Pointer {address: Address::of(COMP, vec![HOST_KEY]), old: Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])), new: None});
    assert!(sinks_of(&mut engine, UNIT).is_empty());
    assert_eq!(bus_sources(&engine, SINK_BUS_BOX), 0, "no stale tap survives the composite teardown");
}

#[test]
fn script_records_deliver_one_sorted_snapshot_per_collection_and_follow_edits() {
    use crate::native_data_changed::{take, Delivery};
    use crate::script_device::DATA_RESET;
    use core::cell::Cell;
    const DEV: Uuid = [50u8; 16];
    const RECORD_A: Uuid = [51u8; 16];
    const RECORD_B: Uuid = [52u8; 16];
    const VALUE_A0: Uuid = [53u8; 16];
    const VALUE_B0: Uuid = [54u8; 16];
    const VALUE_B1: Uuid = [55u8; 16];
    const RECORD_C: Uuid = [56u8; 16];
    const VALUE_C0: Uuid = [57u8; 16];
    let record = |uuid: Uuid, owner: Option<Uuid>, collection: i32, order: i32| graph_box(uuid, "ScriptRecordBox", &[
        (1, FieldValue::Pointer(owner.map(|device| Address::of(device, vec![14])))),
        (3, FieldValue::Int32(collection)), (4, FieldValue::Int32(order)), (5, FieldValue::Hook)
    ]);
    let value = |uuid: Uuid, record: Option<Uuid>, field: i32, number: f32| graph_box(uuid, "ScriptValueBox", &[
        (1, FieldValue::Pointer(record.map(|owner| Address::of(owner, vec![5])))),
        (3, FieldValue::Int32(field)), (4, FieldValue::Float32(number))
    ]);
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(DEV, "WerkstattDeviceBox", &[(14, FieldValue::Hook)]),
        record(RECORD_A, Some(DEV), 0, 1), record(RECORD_B, Some(DEV), 0, 0),
        value(VALUE_A0, Some(RECORD_A), 0, 0.25),
        value(VALUE_B0, Some(RECORD_B), 0, 0.5), value(VALUE_B1, Some(RECORD_B), 1, 1.0),
        record(RECORD_C, None, 1, 0), value(VALUE_C0, None, 0, 7.0)
    ]);
    let mut reg = stub_device(DEVICE_KIND_AUDIO_EFFECT);
    reg.record_collection_field = 14;
    reg.data_changed_index = 1;
    let signals = Rc::new(Cell::new(0));
    let counter = signals.clone();
    let mut binding = engine.bind_script_records(DEV, reg, 64, Rc::new(move || counter.set(counter.get() + 1)));
    let delivery = |collection: u32, records: u32, fields: u32, values: Vec<f32>| Delivery {state_ptr: 64, collection, records, fields, values};
    let reset = delivery(DATA_RESET, 0, 0, Vec::new());
    let first = take();
    assert_eq!(first.len(), 2, "a reset, then the one present collection");
    assert_eq!(first[0], reset);
    assert_eq!((first[1].collection, first[1].records, first[1].fields), (0, 2, 2));
    assert_eq!(first[1].values[..3], [0.5, 1.0, 0.25], "sorted by order, record-major");
    assert!(first[1].values[3].is_nan(), "a record without a value box for a field delivers NaN");
    // a value edit: signal, then exactly one snapshot on flush, none on a second flush
    engine.graph.transaction(&[Update::Primitive {address: Address::of(VALUE_A0, vec![4]), old: FieldValue::Float32(0.25), new: FieldValue::Float32(0.75)}],
        &engine.registry).expect("value edit");
    assert_eq!(signals.get(), 1, "a value edit raises the signal");
    engine.flush_record_binding(DEV, reg, 64, &mut binding);
    let edited = take();
    assert_eq!(edited.len(), 2);
    assert_eq!(edited[1].values[2], 0.75);
    engine.flush_record_binding(DEV, reg, 64, &mut binding);
    assert!(take().is_empty(), "a clean binding delivers nothing");
    // a record joins (structural): delivered, and its own values are watched from then on
    engine.graph.transaction(&[
        Update::Pointer {address: Address::of(RECORD_C, vec![1]), old: None, new: Some(Address::of(DEV, vec![14]))},
        Update::Pointer {address: Address::of(VALUE_C0, vec![1]), old: None, new: Some(Address::of(RECORD_C, vec![5]))}
    ], &engine.registry).expect("record joins");
    engine.flush_record_binding(DEV, reg, 64, &mut binding);
    let joined = take();
    assert_eq!(joined.len(), 3, "reset + both collections");
    assert_eq!(joined[2], delivery(1, 1, 1, vec![7.0]));
    let before = signals.get();
    engine.graph.transaction(&[Update::Primitive {address: Address::of(VALUE_C0, vec![4]), old: FieldValue::Float32(7.0), new: FieldValue::Float32(8.0)}],
        &engine.registry).expect("new value edit");
    assert!(signals.get() > before, "the joined record's value is watched after the re-subscribe");
    engine.flush_record_binding(DEV, reg, 64, &mut binding);
    assert_eq!(take()[2].values, vec![8.0]);
    // teardown: no more signals
    engine.teardown_script_records(binding);
    let after_teardown = signals.get();
    engine.graph.transaction(&[Update::Primitive {address: Address::of(VALUE_C0, vec![4]), old: FieldValue::Float32(8.0), new: FieldValue::Float32(9.0)}],
        &engine.registry).expect("edit after teardown");
    assert_eq!(signals.get(), after_teardown, "a torn-down binding is silent");
}

#[test]
fn script_buffers_deliver_their_floats_with_the_buffer_flag_and_follow_edits() {
    use crate::native_data_changed::take;
    use crate::script_device::{BUFFER_FLAG, DATA_RESET};
    use core::cell::Cell;
    const DEV: Uuid = [60u8; 16];
    const BUFFER: Uuid = [61u8; 16];
    const CHUNK_A: Uuid = [62u8; 16];
    const CHUNK_B: Uuid = [63u8; 16];
    let bytes = |values: &[f32]| FieldValue::Bytes(values.iter().flat_map(|value| value.to_le_bytes()).collect());
    let chunk = |uuid: Uuid, index: i32, values: &[f32]| graph_box(uuid, "ScriptBufferChunkBox", &[
        (1, FieldValue::Pointer(Some(Address::of(BUFFER, vec![5])))), (2, FieldValue::Int32(index)), (3, bytes(values))
    ]);
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(DEV, "WerkstattDeviceBox", &[(14, FieldValue::Hook), (15, FieldValue::Hook)]),
        graph_box(BUFFER, "ScriptBufferBox", &[
            (1, FieldValue::Pointer(Some(Address::of(DEV, vec![15])))), (3, FieldValue::Int32(2)), (4, bytes(&[])), (5, FieldValue::Hook)
        ]),
        chunk(CHUNK_B, 1, &[0.75]),
        chunk(CHUNK_A, 0, &[0.5, -1.0])
    ]);
    let mut reg = stub_device(DEVICE_KIND_AUDIO_EFFECT);
    reg.record_collection_field = 14;
    reg.buffer_collection_field = 15;
    reg.data_changed_index = 1;
    let signals = Rc::new(Cell::new(0));
    let counter = signals.clone();
    let mut binding = engine.bind_script_records(DEV, reg, 64, Rc::new(move || counter.set(counter.get() + 1)));
    let first = take();
    assert_eq!(first.len(), 2, "a reset, then the buffer (no records)");
    assert_eq!(first[0].collection, DATA_RESET);
    assert_eq!((first[1].collection, first[1].records, first[1].fields), (BUFFER_FLAG | 2, 3, 1));
    assert_eq!(first[1].values, vec![0.5, -1.0, 0.75], "the chunks concatenated in index order");
    engine.graph.transaction(&[Update::Primitive {address: Address::of(CHUNK_B, vec![3]), old: bytes(&[0.75]), new: bytes(&[0.25])}],
        &engine.registry).expect("chunk edit");
    assert_eq!(signals.get(), 1, "a chunk edit raises the signal");
    engine.flush_record_binding(DEV, reg, 64, &mut binding);
    assert_eq!(take()[1].values, vec![0.5, -1.0, 0.25]);
    engine.teardown_script_records(binding);
}

#[test]
fn a_script_buffer_saved_as_one_blob_is_read_until_it_has_chunks() {
    use crate::native_data_changed::take;
    use crate::script_device::BUFFER_FLAG;
    const DEV: Uuid = [70u8; 16];
    const BUFFER: Uuid = [71u8; 16];
    let bytes = |values: &[f32]| FieldValue::Bytes(values.iter().flat_map(|value| value.to_le_bytes()).collect());
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(DEV, "WerkstattDeviceBox", &[(14, FieldValue::Hook), (15, FieldValue::Hook)]),
        graph_box(BUFFER, "ScriptBufferBox", &[
            (1, FieldValue::Pointer(Some(Address::of(DEV, vec![15])))), (3, FieldValue::Int32(0)),
            (4, bytes(&[0.5, 0.25, -0.75])), (5, FieldValue::Hook)
        ])
    ]);
    let mut reg = stub_device(DEVICE_KIND_AUDIO_EFFECT);
    reg.record_collection_field = 14;
    reg.buffer_collection_field = 15;
    reg.data_changed_index = 1;
    let binding = engine.bind_script_records(DEV, reg, 64, Rc::new(|| {}));
    let delivered = take();
    assert_eq!(delivered[1].collection, BUFFER_FLAG);
    assert_eq!(delivered[1].values, vec![0.5, 0.25, -0.75], "the legacy blob is delivered");
    engine.teardown_script_records(binding);
}


#[test]
fn a_bytes_field_is_delivered_as_bytes_with_its_length() {
    let deliveries = || core::mem::take(unsafe { crate::FIELD_DELIVERIES.get() });
    deliveries();
    let bytes = FieldValue::Bytes(vec![0, 1, 127, 128, 255]);
    params::deliver_field_value(&bytes, 7, 0, 3);
    let FieldValue::Bytes(inner) = &bytes else {unreachable!()};
    assert_eq!(deliveries(), vec![(3, abi::FIELD_KIND_BYTES, inner.as_ptr() as u32, 5)]);
    params::deliver_field_value(&FieldValue::Bytes(vec![]), 7, 0, 4);
    let delivered = deliveries();
    assert_eq!(delivered.len(), 1);
    assert_eq!((delivered[0].0, delivered[0].1, delivered[0].3), (4, abi::FIELD_KIND_BYTES, 0), "an empty field is an empty slice");
}

// ---- Playfield pads: cells with a note route (pad key = cell index, played as the cell key) ----
const PAD_INSTRUMENT_FIELD: u16 = 2;
const PAD_INDEX_KEY: u16 = 5;
const PAD_MUTE_KEY: u16 = 41;
const PAD_SOLO_KEY: u16 = 42;
const PAD_EXCLUDE_KEY: u16 = 44;
const PAD_KEY_KEY: u16 = 45;
const PAD_A: Uuid = [70u8; 16];
const PAD_B: Uuid = [71u8; 16];
const PAD_MIDI_A: Uuid = [72u8; 16];
const PAD_MIDI_B: Uuid = [73u8; 16];

fn pad_engine(pads: &[(Uuid, Uuid, i32, i32, i32, bool)]) -> (Engine, AudioUnitBinding) {
    let mut engine = engine_with_devices();
    engine.composites = vec![CompositeSpec {
        box_type: "TestPlayfield".to_string(), children_field: CHILDREN_FIELD, index_key: PAD_INDEX_KEY, exclude_key: PAD_EXCLUDE_KEY,
        cell_instrument_field: PAD_INSTRUMENT_FIELD, cell_midi_field: 0, cell_audio_field: 0,
        child_enabled_key: 0, child_mute_key: PAD_MUTE_KEY, child_solo_key: PAD_SOLO_KEY, child_volume_key: 0, child_pan_key: 0,
        cell_key_key: PAD_KEY_KEY
    }];
    let mut boxes = vec![
        graph_box(MIDI_ROOT, "RootBox", &[(35, FieldValue::Hook)]),
        graph_box(MIDI_TARGET, "MIDIOutputBox", &[
            (1, FieldValue::Pointer(Some(Address::of(MIDI_ROOT, vec![35])))), (2, FieldValue::Hook),
            (3, FieldValue::String("pads".to_string())), (5, FieldValue::Int32(0)), (6, FieldValue::Boolean(true))
        ]),
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(COMPOSITE, "TestPlayfield", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY])))), (CHILDREN_FIELD, FieldValue::Hook)
        ])
    ];
    for &(cell, device, channel, index, key, exclude) in pads {
        boxes.push(graph_box(cell, "InstrumentCompositeCellBox", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(COMPOSITE, vec![CHILDREN_FIELD])))), (PAD_INSTRUMENT_FIELD, FieldValue::Hook),
            (PAD_INDEX_KEY, FieldValue::Int32(index)), (PAD_KEY_KEY, FieldValue::Int32(key)),
            (PAD_EXCLUDE_KEY, FieldValue::Boolean(exclude)), (PAD_MUTE_KEY, FieldValue::Boolean(false)), (PAD_SOLO_KEY, FieldValue::Boolean(false))
        ]));
        boxes.push(graph_box(device, "MIDIOutputDeviceBox", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(cell, vec![PAD_INSTRUMENT_FIELD])))),
            (super::MIDI_OUT_CHANNEL_KEY, FieldValue::Int32(channel)), (super::MIDI_OUT_PARAMETERS_KEY, FieldValue::Hook),
            (super::MIDI_OUT_DEVICE_KEY, FieldValue::Pointer(Some(Address::of(MIDI_TARGET, vec![2]))))
        ]));
    }
    engine.graph = BoxGraph::from_boxes(boxes);
    engine.observe_midi_outputs();
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    engine.midi_out.borrow_mut().drain_queue(|_| {});
    (engine, unit)
}

fn pad_block(engine: &mut Engine, from: f64) -> Vec<(u8, u8)> {
    let stopped = abi::BlockFlags::create(false, false, false, false);
    let blocks = [abi::Block {index: 0, flags: stopped, p0: from, p1: from + 5.0, anchor: from, anchor_frame: 0, s0: 0, s1: 128, bpm: 120.0}];
    engine.context.process(&engine_env::process_info::ProcessInfo {blocks: &blocks});
    let mut messages: Vec<(u8, u8)> = Vec::new();
    engine.midi_out.borrow_mut().drain_queue(|message| messages.push((message.status, message.data1)));
    messages.sort();
    messages
}

fn set_pad_field(engine: &mut Engine, cell: Uuid, key: u16, old: FieldValue, new: FieldValue) {
    engine.graph.transaction(&[Update::Primitive {address: Address::of(cell, vec![key]), old, new}], &engine.registry).expect("edit pad field");
}

#[test]
fn a_pad_receives_only_its_key_and_plays_it_as_the_pad_key() {
    let (mut engine, unit) = pad_engine(&[(PAD_A, PAD_MIDI_A, 0, 36, 60, false), (PAD_B, PAD_MIDI_B, 1, 38, 62, false)]);
    super::note_signal_to_unit(&unit, super::NoteSignal::On {pitch: 36, velocity: 1.0});
    assert_eq!(pad_block(&mut engine, 0.0), [(0x90, 60)], "pad A plays its key, pad B stays silent");
    assert!(note_bit(&unit, 36) && !note_bit(&unit, 60), "the unit shows the played key, not the pad key");
    super::note_signal_to_unit(&unit, super::NoteSignal::Off {pitch: 36});
    assert_eq!(pad_block(&mut engine, 5.0), [(0x80, 60)]);
    assert!(!note_bit(&unit, 36));
    super::note_signal_to_unit(&unit, super::NoteSignal::On {pitch: 40, velocity: 1.0});
    assert!(pad_block(&mut engine, 10.0).is_empty(), "a key without a pad plays nothing");
    assert!(note_bit(&unit, 40), "one pad marks every note the unit receives");
    super::note_signal_to_unit(&unit, super::NoteSignal::On {pitch: 38, velocity: 1.0});
    assert_eq!(pad_block(&mut engine, 15.0), [(0x91, 62)]);
    assert!(note_bit(&unit, 38));
}

#[test]
fn a_pad_key_edit_during_a_sounding_note_releases_the_played_pitch() {
    let (mut engine, mut unit) = pad_engine(&[(PAD_A, PAD_MIDI_A, 0, 36, 60, false)]);
    super::note_signal_to_unit(&unit, super::NoteSignal::On {pitch: 36, velocity: 1.0});
    assert_eq!(pad_block(&mut engine, 0.0), [(0x90, 60)]);
    set_pad_field(&mut engine, PAD_A, PAD_KEY_KEY, FieldValue::Int32(60), FieldValue::Int32(67));
    set_pad_field(&mut engine, PAD_A, PAD_INDEX_KEY, FieldValue::Int32(36), FieldValue::Int32(37));
    engine.reconcile_one(&mut unit);
    super::note_signal_to_unit(&unit, super::NoteSignal::Off {pitch: 36});
    assert_eq!(pad_block(&mut engine, 5.0), [(0x80, 60)], "the note-off follows its note-on");
    super::note_signal_to_unit(&unit, super::NoteSignal::On {pitch: 37, velocity: 1.0});
    assert_eq!(pad_block(&mut engine, 10.0), [(0x90, 67)], "the moved pad plays its new key");
}

#[test]
fn exclude_pads_choke_each_other_by_their_pad_keys() {
    let (mut engine, mut unit) = pad_engine(&[(PAD_A, PAD_MIDI_A, 0, 36, 60, true), (PAD_B, PAD_MIDI_B, 1, 38, 60, true)]);
    super::note_signal_to_unit(&unit, super::NoteSignal::On {pitch: 36, velocity: 1.0});
    assert_eq!(pad_block(&mut engine, 0.0), [(0x90, 60)]);
    super::note_signal_to_unit(&unit, super::NoteSignal::On {pitch: 38, velocity: 1.0});
    // A MIDI Output ignores a choke; the router still turned pad A's copy of the 38 into one (not a note).
    assert_eq!(pad_block(&mut engine, 5.0), [(0x91, 60)], "only pad B plays the 38");
    engine.dirty_units.borrow_mut().clear();
    set_pad_field(&mut engine, PAD_B, PAD_EXCLUDE_KEY, FieldValue::Boolean(true), FieldValue::Boolean(false));
    assert!(!engine.dirty_units.borrow().is_empty(), "an exclude toggle re-chokes the siblings");
    engine.reconcile_one(&mut unit);
    super::note_signal_to_unit(&unit, super::NoteSignal::On {pitch: 36, velocity: 1.0});
    assert_eq!(pad_block(&mut engine, 10.0), [(0x90, 60)]);
}

#[test]
fn a_muted_pad_drops_note_starts_but_releases_its_sounding_note() {
    let (mut engine, mut unit) = pad_engine(&[(PAD_A, PAD_MIDI_A, 0, 36, 60, false), (PAD_B, PAD_MIDI_B, 1, 38, 62, false)]);
    super::note_signal_to_unit(&unit, super::NoteSignal::On {pitch: 36, velocity: 1.0});
    assert_eq!(pad_block(&mut engine, 0.0), [(0x90, 60)]);
    set_pad_field(&mut engine, PAD_A, PAD_MUTE_KEY, FieldValue::Boolean(false), FieldValue::Boolean(true));
    engine.reconcile_one(&mut unit);
    super::note_signal_to_unit(&unit, super::NoteSignal::Off {pitch: 36});
    assert_eq!(pad_block(&mut engine, 5.0), [(0x80, 60)], "the sounding note still ends");
    super::note_signal_to_unit(&unit, super::NoteSignal::On {pitch: 36, velocity: 1.0});
    assert!(pad_block(&mut engine, 10.0).is_empty(), "a muted pad starts nothing");
    set_pad_field(&mut engine, PAD_A, PAD_MUTE_KEY, FieldValue::Boolean(true), FieldValue::Boolean(false));
    set_pad_field(&mut engine, PAD_B, PAD_SOLO_KEY, FieldValue::Boolean(false), FieldValue::Boolean(true));
    engine.reconcile_one(&mut unit);
    super::note_signal_to_unit(&unit, super::NoteSignal::On {pitch: 36, velocity: 1.0});
    super::note_signal_to_unit(&unit, super::NoteSignal::On {pitch: 38, velocity: 1.0});
    assert_eq!(pad_block(&mut engine, 15.0), [(0x91, 62)], "a soloed sibling silences the other pads");
}

#[test]
fn two_pads_on_one_key_let_the_first_one_play() {
    let (mut engine, unit) = pad_engine(&[(PAD_A, PAD_MIDI_A, 0, 36, 60, false), (PAD_B, PAD_MIDI_B, 1, 36, 62, false)]);
    super::note_signal_to_unit(&unit, super::NoteSignal::On {pitch: 36, velocity: 1.0});
    assert_eq!(pad_block(&mut engine, 0.0), [(0x90, 60)], "one pad per key, as the slots");
}

// ---- FX Bundler ----

const BUNDLER: Uuid = [40u8; 16];
const BUNDLED_A: Uuid = [41u8; 16];
const BUNDLED_B: Uuid = [42u8; 16];
const BUNDLER_CHAIN_FIELD: u16 = 10;
const BUNDLER_INPUT_TAP_FIELD: u16 = 13;
const BUNDLER_DRY_KEY: u16 = 14;
const BUNDLER_WET_KEY: u16 = 15;
const BUNDLER_MACROS_FIELD: u16 = 12;

fn bundler_box(host: Option<Address>, dry_db: f32) -> GraphBox {
    graph_box(BUNDLER, crate::fx_bundler::AUDIO_FX_BUNDLER_BOX_TYPE, &[
        (HOST_KEY, FieldValue::Pointer(host)),
        (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
        (DEVICE_ENABLED_KEY, FieldValue::Boolean(true)),
        (BUNDLER_CHAIN_FIELD, FieldValue::Hook),
        (BUNDLER_INPUT_TAP_FIELD, FieldValue::Hook),
        (BUNDLER_DRY_KEY, FieldValue::Float32(dry_db)),
        (BUNDLER_WET_KEY, FieldValue::Float32(0.0)),
        (BUNDLER_MACROS_FIELD, FieldValue::Hook)
    ])
}

fn bundled_effect(uuid: Uuid, host: Option<Address>, index: i32) -> GraphBox {
    graph_box(uuid, "TestEffect", &[
        (HOST_KEY, FieldValue::Pointer(host)),
        (EFFECT_INDEX_KEY, FieldValue::Int32(index)),
        (DEVICE_ENABLED_KEY, FieldValue::Boolean(true))
    ])
}

fn bundler_unit_boxes() -> Vec<GraphBox> {
    vec![
        graph_box(UNIT, "AudioUnitBox", &[
            (UNIT_TRACKS_KEY, FieldValue::Hook), (UNIT_MIDI_KEY, FieldValue::Hook),
            (UNIT_INPUT_KEY, FieldValue::Hook), (UNIT_AUDIO_KEY, FieldValue::Hook)
        ]),
        graph_box(INSTR, "TestInstrument", &[
            (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_INPUT_KEY]))))
        ])
    ]
}

// A unit whose audio chain holds ONE bundler (index 0) with one effect inside. BUNDLED_B exists unattached.
fn bundler_graph(attached: bool, dry_db: f32) -> BoxGraph {
    let mut boxes = bundler_unit_boxes();
    boxes.push(bundler_box(attached.then(|| Address::of(UNIT, vec![UNIT_AUDIO_KEY])), dry_db));
    boxes.push(bundled_effect(BUNDLED_A, Some(Address::of(BUNDLER, vec![BUNDLER_CHAIN_FIELD])), 0));
    boxes.push(bundled_effect(BUNDLED_B, None, 1));
    BoxGraph::from_boxes(boxes)
}

fn bundler_of(unit: &AudioUnitBinding) -> &crate::fx_bundler::FxBundlerBinding {
    match unit.wired.as_ref().expect("wired after reconcile") {
        Wired::Leaf(chain) => match &chain.audio.first().expect("a bundler member").proc {
            ProcHandle::FxBundler(binding) => binding,
            _ => panic!("expected the audio member to be an fx-bundler")
        },
        _ => panic!("expected a leaf chain")
    }
}

#[test]
fn a_bundler_joins_an_audio_chain_as_one_member_wired_input_in_mix_out() {
    let mut engine = engine_with_devices();
    engine.graph = bundler_graph(true, f32::NEG_INFINITY);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let (instr_node, audio) = leaf_nodes(&unit);
    assert_eq!(audio.len(), 1, "the bundler is ONE member of the unit chain");
    let (distributor, mix) = {
        let binding = bundler_of(&unit);
        assert_eq!(binding.chain_len(), 1, "its effect is built");
        assert_eq!(binding.wired_count(), 2, "input -> effect -> chain sum");
        (binding.distributor_id, binding.mix_id)
    };
    assert_eq!(audio[0], mix, "the unit chain continues from the bundler's mix");
    let edges = leaf_edges(&unit);
    assert!(edges.contains(&(instr_node, distributor)), "the instrument feeds the bundler's input");
    assert!(!edges.contains(&(instr_node, mix)), "and not its mix");
}

#[test]
fn adding_an_effect_to_a_bundler_keeps_its_nodes_and_the_surviving_effect() {
    let mut engine = engine_with_devices();
    engine.graph = bundler_graph(true, f32::NEG_INFINITY);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let (distributor, mix) = {let binding = bundler_of(&unit); (binding.distributor_id, binding.mix_id)};
    let node_a = engine.context.debug_counts()[0];
    let connect = Update::Pointer {
        address: Address::of(BUNDLED_B, vec![HOST_KEY]),
        old: None,
        new: Some(Address::of(BUNDLER, vec![BUNDLER_CHAIN_FIELD]))
    };
    engine.graph.transaction(&[connect], &engine.registry).expect("connect BUNDLED_B");
    engine.reconcile_one(&mut unit);
    let binding = bundler_of(&unit);
    assert_eq!(binding.chain_len(), 2, "the joiner is built");
    assert_eq!(binding.wired_count(), 3, "input -> A -> B -> chain sum");
    assert_eq!((binding.distributor_id, binding.mix_id), (distributor, mix), "the bundler's own nodes persist");
    assert_eq!(engine.context.debug_counts()[0], node_a + 1, "only the joiner's node was added");
}

#[test]
fn disabling_an_effect_inside_a_bundler_bypasses_it_edge_only() {
    let mut engine = engine_with_devices();
    engine.graph = bundler_graph(true, f32::NEG_INFINITY);
    engine.unit_changes.borrow_mut().added.push(UNIT);
    engine.reconcile_units();
    let unit_of = |engine: &Engine| -> usize {
        let unit = engine.audio_units.iter().find(|binding| binding.unit == UNIT).expect("unit");
        bundler_of(unit).wired_count()
    };
    assert_eq!(unit_of(&engine), 2);
    set_bool(&mut engine, BUNDLED_A, DEVICE_ENABLED_KEY, true, false);
    engine.reconcile_units();
    assert_eq!(unit_of(&engine), 1, "the disabled effect is skipped: input -> chain sum");
    let unit = engine.audio_units.iter().find(|binding| binding.unit == UNIT).expect("unit");
    assert_eq!(bundler_of(unit).chain_len(), 1, "its processor stays");
    set_bool(&mut engine, BUNDLED_A, DEVICE_ENABLED_KEY, false, true);
    engine.reconcile_units();
    assert_eq!(unit_of(&engine), 2, "enabling wires it back");
}

#[test]
fn the_bundler_dry_and_wet_are_kept_live() {
    let mut engine = engine_with_devices();
    engine.graph = bundler_graph(true, f32::NEG_INFINITY);
    engine.unit_changes.borrow_mut().added.push(UNIT);
    engine.reconcile_units();
    let mix_of = |engine: &Engine| {
        let unit = engine.audio_units.iter().find(|binding| binding.unit == UNIT).expect("unit");
        bundler_of(unit).mix_db()
    };
    assert_eq!(mix_of(&engine), (f32::NEG_INFINITY, 0.0), "the default is the chain alone");
    engine.graph.transaction(&[
        Update::Primitive {address: Address::of(BUNDLER, vec![BUNDLER_DRY_KEY]),
            old: FieldValue::Float32(f32::NEG_INFINITY), new: FieldValue::Float32(-6.0)},
        Update::Primitive {address: Address::of(BUNDLER, vec![BUNDLER_WET_KEY]),
            old: FieldValue::Float32(0.0), new: FieldValue::Float32(-12.0)}
    ], &engine.registry).expect("set dry and wet");
    assert_eq!(mix_of(&engine), (-6.0, -12.0), "both reach the mix live");
    let unit = engine.audio_units.iter().find(|binding| binding.unit == UNIT).expect("unit");
    assert!(!bundler_of(unit).mix_automated(), "no track, no override");
}

fn render_bundler_live(engine: &mut Engine) -> (f32, f32) {
    let dc = shared_audio_buffer();
    {
        let mut buffer = dc.borrow_mut();
        for index in 0..engine_env::RENDER_QUANTUM {
            buffer.left[index] = 1.0;
            buffer.right[index] = -0.5;
        }
    }
    let output = {
        let unit = engine.audio_units.iter().find(|binding| binding.unit == UNIT).expect("unit");
        let bundler = bundler_of(unit);
        bundler.set_audio_source(dc);
        bundler.mix_output.clone()
    };
    let block = abi::Block {index: 0, flags: abi::BlockFlags::create(true, false, false, false),
        p0: 0.0, p1: 1.0, anchor: 0.0, anchor_frame: 0, s0: 0, s1: engine_env::RENDER_QUANTUM as u32, bpm: 120.0};
    for _ in 0..16 {
        engine.context.process(&engine_env::process_info::ProcessInfo {blocks: &[block]});
    }
    let out = output.borrow();
    (out.left[7], out.right[7])
}

#[test]
fn an_empty_bundler_passes_its_input_untouched() {
    let mut boxes = bundler_unit_boxes();
    boxes.push(bundler_box(Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])), f32::NEG_INFINITY));
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(boxes);
    engine.unit_changes.borrow_mut().added.push(UNIT);
    engine.reconcile_units();
    let (left, right) = render_bundler_live(&mut engine);
    assert!((left - 1.0).abs() < 1e-6 && (right + 0.5).abs() < 1e-6, "got {left} / {right}");
}

#[test]
fn removing_a_bundler_leaks_nothing() {
    let mut reference = engine_with_devices();
    reference.graph = bundler_graph(false, f32::NEG_INFINITY);
    let mut reference_unit = reference.build_unit(UNIT);
    reference.reconcile_one(&mut reference_unit);
    let mut engine = engine_with_devices();
    engine.graph = bundler_graph(true, f32::NEG_INFINITY);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    assert!(engine.context.debug_counts()[0] > reference.context.debug_counts()[0]);
    let detach = Update::Pointer {
        address: Address::of(BUNDLER, vec![HOST_KEY]),
        old: Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])),
        new: None
    };
    engine.graph.transaction(&[detach], &engine.registry).expect("detach the bundler");
    engine.reconcile_one(&mut unit);
    assert_eq!(engine.context.debug_counts()[0], reference.context.debug_counts()[0], "every node is gone");
    assert_eq!(engine.graph.subscription_count(), reference.graph.subscription_count(), "and every subscription");
}

#[test]
fn a_bundler_nests_inside_a_composite_entry() {
    let mut engine = engine_with_composite();
    // Entry A of the composite holds the bundler, the bundler holds BUNDLED_A.
    let mut boxes = bundler_unit_boxes();
    boxes.push(graph_box(COMP, "TestComposite", &[
        (HOST_KEY, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])))),
        (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
        (DEVICE_ENABLED_KEY, FieldValue::Boolean(true)),
        (ENTRIES_FIELD, FieldValue::Hook),
        (INPUT_TAP_FIELD, FieldValue::Hook),
        (DRY_KEY, FieldValue::Float32(f32::NEG_INFINITY)),
        (WET_KEY, FieldValue::Float32(0.0))
    ]));
    boxes.push(entry_box(ENTRY_A, 0, "A"));
    boxes.push(bundler_box(Some(Address::of(ENTRY_A, vec![ENTRY_CHAIN_FIELD])), f32::NEG_INFINITY));
    boxes.push(bundled_effect(BUNDLED_A, Some(Address::of(BUNDLER, vec![BUNDLER_CHAIN_FIELD])), 0));
    engine.graph = BoxGraph::from_boxes(boxes);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let mut visited = 0;
    match unit.wired.as_mut().expect("wired") {
        Wired::Leaf(chain) => for member in &mut chain.audio {
            visit_member_params(member, &mut |_| visited += 1);
        },
        _ => panic!("expected a leaf chain")
    }
    assert_eq!(visited, 1, "the param visit reaches the effect inside the bundler inside the composite");
    assert_eq!(composite_of(&unit).entry_chain_len(ENTRY_A), Some(1), "the bundler is one member of entry A");
}

// ---- MIDI FX Bundler ----

const MIDI_BUNDLER: Uuid = [50u8; 16];
const MIDI_BUNDLER_INNER: Uuid = [51u8; 16];
const MIDI_FX_FIRST: Uuid = [52u8; 16];
const MIDI_FX_SECOND: Uuid = [53u8; 16];
const MIDI_FX_AFTER: Uuid = [54u8; 16];
const MIDI_FX_JOINER: Uuid = [55u8; 16];
const MIDI_BUNDLER_CHAIN_FIELD: u16 = 10;

fn midi_effect(uuid: Uuid, host: Option<Address>, index: i32) -> GraphBox {
    graph_box(uuid, "TestMidiEffect", &[
        (HOST_KEY, FieldValue::Pointer(host)),
        (EFFECT_INDEX_KEY, FieldValue::Int32(index)),
        (DEVICE_ENABLED_KEY, FieldValue::Boolean(true))
    ])
}

fn midi_bundler(uuid: Uuid, host: Address, index: i32) -> GraphBox {
    graph_box(uuid, crate::fx_bundler::MIDI_FX_BUNDLER_BOX_TYPE, &[
        (HOST_KEY, FieldValue::Pointer(Some(host))),
        (EFFECT_INDEX_KEY, FieldValue::Int32(index)),
        (DEVICE_ENABLED_KEY, FieldValue::Boolean(true)),
        (MIDI_BUNDLER_CHAIN_FIELD, FieldValue::Hook)
    ])
}

// unit midi chain: [bundler(first, nested bundler(second)), after]; MIDI_FX_JOINER exists unattached
fn midi_bundler_engine() -> Engine {
    let mut engine = engine_with_devices();
    engine.devices.push(stub_device(abi::DEVICE_KIND_MIDI_EFFECT));
    engine.device_box_types.push(("TestMidiEffect".to_string(), 2));
    let chain = |uuid: Uuid| Address::of(uuid, vec![MIDI_BUNDLER_CHAIN_FIELD]);
    let mut boxes = bundler_unit_boxes();
    boxes.push(midi_bundler(MIDI_BUNDLER, Address::of(UNIT, vec![UNIT_MIDI_KEY]), 0));
    boxes.push(midi_effect(MIDI_FX_FIRST, Some(chain(MIDI_BUNDLER)), 0));
    boxes.push(midi_bundler(MIDI_BUNDLER_INNER, chain(MIDI_BUNDLER), 1));
    boxes.push(midi_effect(MIDI_FX_SECOND, Some(chain(MIDI_BUNDLER_INNER)), 0));
    boxes.push(midi_effect(MIDI_FX_AFTER, Some(Address::of(UNIT, vec![UNIT_MIDI_KEY])), 1));
    boxes.push(midi_effect(MIDI_FX_JOINER, None, 1));
    engine.graph = BoxGraph::from_boxes(boxes);
    engine.unit_changes.borrow_mut().added.push(UNIT);
    engine.reconcile_units();
    engine
}

fn pulled(engine: &Engine) -> Vec<Uuid> {
    let unit = engine.audio_units.iter().find(|binding| binding.unit == UNIT).expect("unit");
    match unit.wired.as_ref().expect("wired") {
        Wired::Leaf(chain) => match &chain.instrument.proc {
            ProcHandle::Instrument(instrument) => instrument.borrow().pulled_midi_effects(),
            _ => panic!("expected an instrument")
        },
        _ => panic!("expected a leaf chain")
    }
}

#[test]
fn a_midi_bundler_folds_its_effects_into_the_pull_chain_in_order() {
    let engine = midi_bundler_engine();
    assert_eq!(pulled(&engine), vec![MIDI_FX_FIRST, MIDI_FX_SECOND, MIDI_FX_AFTER],
        "bundled effects (nested included) pull at the bundler's position");
}

#[test]
fn disabling_a_midi_bundler_or_a_member_drops_them_from_the_pull_chain() {
    let mut engine = midi_bundler_engine();
    set_bool(&mut engine, MIDI_BUNDLER_INNER, DEVICE_ENABLED_KEY, true, false);
    engine.reconcile_units();
    assert_eq!(pulled(&engine), vec![MIDI_FX_FIRST, MIDI_FX_AFTER], "the disabled nested bundler is skipped");
    set_bool(&mut engine, MIDI_BUNDLER, DEVICE_ENABLED_KEY, true, false);
    engine.reconcile_units();
    assert_eq!(pulled(&engine), vec![MIDI_FX_AFTER], "the disabled bundler takes its whole chain out");
    set_bool(&mut engine, MIDI_BUNDLER, DEVICE_ENABLED_KEY, false, true);
    set_bool(&mut engine, MIDI_BUNDLER_INNER, DEVICE_ENABLED_KEY, false, true);
    engine.reconcile_units();
    assert_eq!(pulled(&engine), vec![MIDI_FX_FIRST, MIDI_FX_SECOND, MIDI_FX_AFTER]);
}

#[test]
fn an_effect_joining_a_nested_midi_bundler_reaches_the_pull_chain() {
    let mut engine = midi_bundler_engine();
    engine.graph.transaction(&[Update::Pointer {
        address: Address::of(MIDI_FX_JOINER, vec![HOST_KEY]),
        old: None,
        new: Some(Address::of(MIDI_BUNDLER_INNER, vec![MIDI_BUNDLER_CHAIN_FIELD]))
    }], &engine.registry).expect("connect the joiner");
    engine.reconcile_units();
    assert_eq!(pulled(&engine), vec![MIDI_FX_FIRST, MIDI_FX_SECOND, MIDI_FX_JOINER, MIDI_FX_AFTER]);
}

#[test]
fn removing_a_midi_bundler_leaks_no_subscription() {
    let mut engine = midi_bundler_engine();
    let mut reference = engine_with_devices();
    reference.devices.push(stub_device(abi::DEVICE_KIND_MIDI_EFFECT));
    reference.device_box_types.push(("TestMidiEffect".to_string(), 2));
    let mut boxes = bundler_unit_boxes();
    boxes.push(midi_effect(MIDI_FX_AFTER, Some(Address::of(UNIT, vec![UNIT_MIDI_KEY])), 1));
    reference.graph = BoxGraph::from_boxes(boxes);
    reference.unit_changes.borrow_mut().added.push(UNIT);
    reference.reconcile_units();
    engine.graph.transaction(&[Update::Pointer {
        address: Address::of(MIDI_BUNDLER, vec![HOST_KEY]),
        old: Some(Address::of(UNIT, vec![UNIT_MIDI_KEY])),
        new: None
    }], &engine.registry).expect("detach the bundler");
    engine.reconcile_units();
    assert_eq!(pulled(&engine), vec![MIDI_FX_AFTER]);
    assert_eq!(engine.graph.subscription_count(), reference.graph.subscription_count(), "every subscription is gone");
}

const NESTED_BUNDLER: Uuid = [43u8; 16];

#[test]
fn automating_the_wet_of_a_nested_bundler_installs_its_curve() {
    let mut engine = engine_with_devices();
    let mut boxes = bundler_unit_boxes();
    boxes.push(bundler_box(Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])), f32::NEG_INFINITY));
    boxes.push(graph_box(NESTED_BUNDLER, crate::fx_bundler::AUDIO_FX_BUNDLER_BOX_TYPE, &[
        (HOST_KEY, FieldValue::Pointer(Some(Address::of(BUNDLER, vec![BUNDLER_CHAIN_FIELD])))),
        (EFFECT_INDEX_KEY, FieldValue::Int32(0)),
        (DEVICE_ENABLED_KEY, FieldValue::Boolean(true)),
        (BUNDLER_CHAIN_FIELD, FieldValue::Hook),
        (BUNDLER_INPUT_TAP_FIELD, FieldValue::Hook),
        (BUNDLER_DRY_KEY, FieldValue::Float32(f32::NEG_INFINITY)),
        (BUNDLER_WET_KEY, FieldValue::Float32(0.0))
    ]));
    boxes.push(graph_box(WET_TRACK, "TrackBox", &[
        (1, FieldValue::Pointer(Some(Address::of(UNIT, vec![UNIT_TRACKS_KEY])))),
        (2, FieldValue::Pointer(None)),
        (TRACK_TYPE_KEY, FieldValue::Int32(2)),
        (TRACK_REGIONS_KEY, FieldValue::Hook),
        (super::TRACK_CLIPS_KEY, FieldValue::Hook),
        (TRACK_ENABLED_KEY, FieldValue::Boolean(true))
    ]));
    boxes.push(graph_box(WET_REGION, "ValueRegionBox", &[
        (1, FieldValue::Pointer(Some(Address::of(WET_TRACK, vec![TRACK_REGIONS_KEY])))),
        (2, FieldValue::Pointer(Some(Address::of(WET_COLLECTION, vec![2])))),
        (10, FieldValue::Int32(0)), (11, FieldValue::Int32(3840)),
        (12, FieldValue::Int32(0)), (13, FieldValue::Int32(3840))
    ]));
    boxes.push(graph_box(WET_COLLECTION, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]));
    boxes.push(graph_box(WET_EVENT, "ValueEventBox", &[
        (1, FieldValue::Pointer(Some(Address::of(WET_COLLECTION, vec![1])))),
        (10, FieldValue::Int32(0)), (13, FieldValue::Float32(0.25))
    ]));
    engine.graph = BoxGraph::from_boxes(boxes);
    let mut unit = engine.build_unit(UNIT);
    engine.reconcile_one(&mut unit);
    let nested_automated = |unit: &AudioUnitBinding| bundler_of(unit).nested(NESTED_BUNDLER).expect("nested").mix_automated();
    assert!(!nested_automated(&unit));
    engine.graph.transaction(&[Update::Pointer {
        address: Address::of(WET_TRACK, vec![2]),
        old: None,
        new: Some(Address::of(NESTED_BUNDLER, vec![BUNDLER_WET_KEY]))
    }], &engine.registry).expect("aim the track at the nested mix");
    engine.reconcile_one(&mut unit);
    assert!(nested_automated(&unit), "the nested bundler re-observed its mix with no reload");
}

// ---- FX Bundler macros ----

const MACRO: Uuid = [150u8; 16];
const MAPPING: Uuid = [151u8; 16];
const MACRO_DEV: Uuid = [152u8; 16];
const MACRO_ROOT: Uuid = [153u8; 16];
const MACRO_LFO: Uuid = [154u8; 16];
const MACRO_ASSIGN: Uuid = [155u8; 16];
const MACRO_DEV_PATH: u16 = 11;
const MACRO_VALUE_KEY: u16 = 5;

fn macro_box(bundler: Option<Address>, value: f32) -> GraphBox {
    graph_box(MACRO, "FxBundlerMacroBox", &[
        (1, FieldValue::Pointer(bundler)), (2, FieldValue::Hook), (3, FieldValue::Int32(0)),
        (MACRO_VALUE_KEY, FieldValue::Float32(value)), (6, FieldValue::Boolean(false))
    ])
}

fn mapping_fields(min: f32, max: f32) -> Fields {
    Fields::from([
        (1, FieldValue::Pointer(Some(Address::of(MACRO, vec![2])))),
        (2, FieldValue::Pointer(Some(Address::of(MACRO_DEV, vec![MACRO_DEV_PATH])))),
        (3, FieldValue::Float32(min)), (4, FieldValue::Float32(max)), (5, FieldValue::Int32(0))
    ])
}

fn mapping_box(min: f32, max: f32) -> GraphBox {
    GraphBox {creation_index: 0, uuid: MAPPING, name: alloc::string::String::from("FxBundlerMappingBox"), fields: mapping_fields(min, max)}
}

fn macro_lfo_boxes() -> Vec<GraphBox> {
    vec![
        graph_box(MACRO_ROOT, "RootBox", &[(11, FieldValue::Hook)]),
        // a square LFO at one bar, +1 over its first half
        graph_box(MACRO_LFO, "LfoModulatorBox", &[
            (1, FieldValue::Pointer(Some(Address::of(MACRO_ROOT, vec![11])))),
            (2, FieldValue::Hook), (4, FieldValue::Boolean(true)), (7, FieldValue::Boolean(true)),
            (10, FieldValue::Int32(crate::modulation::SHAPE_SQUARE)), (11, FieldValue::Int32(4)),
            (12, FieldValue::Float32(0.0)), (13, FieldValue::Float32(0.0)), (8, FieldValue::Float32(1.0))
        ]),
        graph_box(MACRO_ASSIGN, "ModulationBox", &[
            (1, FieldValue::Pointer(Some(Address::of(MACRO_LFO, vec![2])))),
            (2, FieldValue::Pointer(Some(Address::of(MACRO, vec![MACRO_VALUE_KEY])))),
            (3, FieldValue::Float32(0.5)), (4, FieldValue::Boolean(true))
        ])
    ]
}

fn macro_sum(engine: &mut Engine, position: f64) -> f32 {
    let invalidate: Rc<dyn Fn()> = Rc::new(|| {});
    let (handles, ..) = engine.observe_params(MACRO_DEV, &[alloc::vec![MACRO_DEV_PATH]], &invalidate);
    engine.modulators.borrow().anchor(0.0, position);
    handles[0].resolve(position).2
}

#[test]
fn a_macro_mapping_offsets_its_parameter_from_min_to_max() {
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![graph_box(MACRO_DEV, "RevampDeviceBox", &[]),
        macro_box(None, 0.5), mapping_box(0.1, 0.5)]);
    engine.observe_macro_mappings();
    assert!((macro_sum(&mut engine, 0.0) - 0.3).abs() < 1.0e-6, "halfway between min and max");
    engine.graph.transaction(&[Update::Primitive {address: Address::of(MACRO, vec![MACRO_VALUE_KEY]),
        old: FieldValue::Float32(0.5), new: FieldValue::Float32(1.0)}], &engine.registry).expect("turn the macro up");
    assert!((macro_sum(&mut engine, 0.0) - 0.5).abs() < 1.0e-6, "max at full");
    engine.graph.transaction(&[
        Update::Primitive {address: Address::of(MAPPING, vec![3]), old: FieldValue::Float32(0.1), new: FieldValue::Float32(0.4)},
        Update::Primitive {address: Address::of(MAPPING, vec![4]), old: FieldValue::Float32(0.5), new: FieldValue::Float32(-0.2)}
    ], &engine.registry).expect("reverse the range");
    assert!((macro_sum(&mut engine, 0.0) + 0.2).abs() < 1.0e-6, "a reversed range turns the parameter down");
    engine.graph.transaction(&[Update::Primitive {address: Address::of(MAPPING, vec![4]),
        old: FieldValue::Float32(-0.2), new: FieldValue::Float32(0.0)}], &engine.registry).expect("zero offset");
    engine.graph.transaction(&[Update::Primitive {address: Address::of(MAPPING, vec![3]),
        old: FieldValue::Float32(0.4), new: FieldValue::Float32(0.0)}], &engine.registry).expect("zero offset");
    assert!(macro_sum(&mut engine, 0.0).is_nan(), "a zero offset leaves the parameter unmodulated");
}

#[test]
fn a_project_without_mappings_skips_the_scan_and_counts_a_new_one() {
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![graph_box(MACRO_DEV, "RevampDeviceBox", &[]), macro_box(None, 1.0)]);
    engine.observe_macro_mappings();
    assert_eq!(engine.macro_mappings.get(), 0);
    assert!(macro_sum(&mut engine, 0.0).is_nan());
    let mut writer = boxgraph::bytes::ByteWriter::new();
    boxgraph::field::write_fields(&mut writer, &mapping_fields(0.0, 0.25));
    engine.graph.transaction(&[Update::New {uuid: MAPPING, name: alloc::string::String::from("FxBundlerMappingBox"),
        settings: writer.into_bytes()}], &engine.registry).expect("create a mapping");
    assert_eq!(engine.macro_mappings.get(), 1, "a created mapping is counted");
    assert!((macro_sum(&mut engine, 0.0) - 0.25).abs() < 1.0e-6, "and reaches its parameter on the next bind");
    let mut writer = boxgraph::bytes::ByteWriter::new();
    boxgraph::field::write_fields(&mut writer, &mapping_fields(0.0, 0.25));
    engine.graph.transaction(&[Update::Delete {uuid: MAPPING, name: alloc::string::String::from("FxBundlerMappingBox"),
        settings: writer.into_bytes()}], &engine.registry).expect("delete the mapping");
    assert_eq!(engine.macro_mappings.get(), 0, "a deleted mapping is uncounted");
    assert!(macro_sum(&mut engine, 0.0).is_nan(), "and its parameter is unmodulated again");
}

#[test]
fn a_modulated_macro_moves_its_mapped_parameters() {
    let mut engine = engine_with_devices();
    let mut boxes = vec![graph_box(MACRO_DEV, "RevampDeviceBox", &[]), macro_box(None, 0.0), mapping_box(0.0, 0.8)];
    boxes.extend(macro_lfo_boxes());
    engine.graph = BoxGraph::from_boxes(boxes);
    engine.observe_modulators();
    engine.observe_macro_mappings();
    assert!((macro_sum(&mut engine, 0.0) - 0.4).abs() < 1.0e-6, "the LFO lifts the macro to 0.5, the offset to 0.4");
    assert!(macro_sum(&mut engine, 3840.0 * 0.75).is_nan(), "its low half clamps the macro to 0, no offset");
}

#[test]
fn a_modulated_macro_without_mappings_still_moves_its_knob() {
    let mut engine = engine_with_devices();
    let mut boxes = bundler_unit_boxes();
    boxes.push(bundler_box(Some(Address::of(UNIT, vec![UNIT_AUDIO_KEY])), f32::NEG_INFINITY));
    boxes.push(macro_box(Some(Address::of(BUNDLER, vec![BUNDLER_MACROS_FIELD])), 0.0));
    boxes.extend(macro_lfo_boxes());
    engine.graph = BoxGraph::from_boxes(boxes);
    engine.observe_modulators();
    engine.observe_macro_mappings();
    engine.unit_changes.borrow_mut().added.push(UNIT);
    engine.reconcile_units();
    let live = engine.macro_knobs.borrow().iter().filter(|knob| knob.upgrade().is_some()).count();
    assert_eq!(live, 1, "the bundler binds its modulated macro");
    let slot = engine.broadcasts.live_slot(MACRO, &[MACRO_VALUE_KEY], crate::broadcast::PACKAGE_FLOAT_ARRAY)
        .expect("the macro knob has a broadcast");
    slot.borrow_mut()[1] = -9.0;
    engine.advance_modulation();
    assert!((slot.borrow()[1] - 0.5).abs() < 1.0e-6, "the knob receives the modulation, got {}", slot.borrow()[1]);
    let removed = engine.audio_units.iter().position(|binding| binding.unit == UNIT).expect("unit");
    let unit = engine.audio_units.remove(removed);
    engine.teardown_unit(unit);
    engine.advance_modulation();
    assert!(engine.macro_knobs.borrow().is_empty(), "a torn down bundler leaves no knob behind");
}

#[test]
fn an_outer_macro_moves_an_inner_macro_and_through_it_the_inner_device() {
    const OUTER_MACRO: Uuid = [156u8; 16];
    const OUTER_MAPPING: Uuid = [157u8; 16];
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(MACRO_DEV, "RevampDeviceBox", &[]),
        macro_box(None, 0.0),
        mapping_box(0.0, 0.8),
        graph_box(OUTER_MACRO, "FxBundlerMacroBox", &[
            (1, FieldValue::Pointer(None)), (2, FieldValue::Hook), (3, FieldValue::Int32(0)),
            (MACRO_VALUE_KEY, FieldValue::Float32(1.0)), (6, FieldValue::Boolean(false))
        ]),
        graph_box(OUTER_MAPPING, "FxBundlerMappingBox", &[
            (1, FieldValue::Pointer(Some(Address::of(OUTER_MACRO, vec![2])))),
            (2, FieldValue::Pointer(Some(Address::of(MACRO, vec![MACRO_VALUE_KEY])))),
            (3, FieldValue::Float32(0.0)), (4, FieldValue::Float32(0.5)), (5, FieldValue::Int32(0))
        ])
    ]);
    engine.observe_macro_mappings();
    assert!((macro_sum(&mut engine, 0.0) - 0.4).abs() < 1.0e-6, "the outer macro lifts the inner one to 0.5, its offset to 0.4");
    engine.graph.transaction(&[Update::Primitive {address: Address::of(OUTER_MACRO, vec![MACRO_VALUE_KEY]),
        old: FieldValue::Float32(1.0), new: FieldValue::Float32(0.0)}], &engine.registry).expect("turn the outer macro down");
    assert!(macro_sum(&mut engine, 0.0).is_nan(), "with both macros at 0 the device is untouched");
}

// a loop cannot be built in the UI, but a crafted project or preset may carry one: binding must still end
#[test]
fn a_macro_mapping_loop_from_raw_data_binds_without_recursing_forever() {
    const OTHER: Uuid = [158u8; 16];
    const BACK: Uuid = [159u8; 16];
    let macro_mapping = |uuid: Uuid, from: Uuid, to: Uuid| graph_box(uuid, "FxBundlerMappingBox", &[
        (1, FieldValue::Pointer(Some(Address::of(from, vec![2])))),
        (2, FieldValue::Pointer(Some(Address::of(to, vec![MACRO_VALUE_KEY])))),
        (3, FieldValue::Float32(0.0)), (4, FieldValue::Float32(0.5)), (5, FieldValue::Int32(0))
    ]);
    let mut engine = engine_with_devices();
    engine.graph = BoxGraph::from_boxes(vec![
        graph_box(MACRO_DEV, "RevampDeviceBox", &[]),
        macro_box(None, 1.0),
        mapping_box(0.0, 0.5),
        graph_box(OTHER, "FxBundlerMacroBox", &[
            (1, FieldValue::Pointer(None)), (2, FieldValue::Hook), (3, FieldValue::Int32(1)),
            (MACRO_VALUE_KEY, FieldValue::Float32(0.0)), (6, FieldValue::Boolean(false))
        ]),
        macro_mapping([160u8; 16], MACRO, MACRO),
        macro_mapping(BACK, MACRO, OTHER),
        macro_mapping([161u8; 16], OTHER, MACRO)
    ]);
    engine.observe_macro_mappings();
    let sum = macro_sum(&mut engine, 0.0);
    assert!(sum.is_finite() && sum >= 0.5 - 1.0e-6, "the loop is cut and the device still moves, got {sum}");
    assert!(engine.binding_macros.is_empty(), "nothing is left on the binding stack");
    let invalidate: Rc<dyn Fn()> = Rc::new(|| {});
    let (knobs, ..) = engine.observe_params(MACRO, &[alloc::vec![MACRO_VALUE_KEY]], &invalidate);
    assert!(knobs[0].resolve(0.0).2.is_finite(), "binding from the macro's own knob ends as well");
    assert!(engine.binding_macros.is_empty());
}

// Devices on demand (plans/opendaw-plugins.md, step 1): a unit whose device modules are not linked yet stays silent
// and asks the host for each missing box type once. When the host links them, every unit rewires and plays.
#[test]
fn a_unit_waits_for_its_devices_and_rewires_when_they_are_linked() {
    let mut engine = engine_with_devices();
    let table = core::mem::take(&mut engine.device_box_types);
    engine.graph = unit_graph();
    engine.unit_changes.borrow_mut().added.push(UNIT);
    engine.reconcile_units();
    let unit = engine.audio_units.iter().find(|binding| binding.unit == UNIT).expect("unit");
    assert!(unit.wired.is_none(), "an instrument without a linked device is silent");
    assert_eq!(engine.take_device_request(), Some("TestInstrument".to_string()));
    assert_eq!(engine.take_device_request(), None, "the effects are not visited without an instrument");
    engine.reconcile_units();
    engine.devices_linked();
    assert_eq!(engine.take_device_request(), None, "a box type is requested only once");
    engine.device_box_types.push(table[0].clone());
    engine.devices_linked();
    assert_eq!(engine.take_device_request(), Some("TestEffect".to_string()), "the effect is met once the instrument plays");
    let unit = engine.audio_units.iter().find(|binding| binding.unit == UNIT).expect("unit");
    assert_eq!(leaf_nodes(unit).1.len(), 0, "the effect waits for its device");
    engine.device_box_types.push(table[1].clone());
    engine.devices_linked();
    let unit = engine.audio_units.iter().find(|binding| binding.unit == UNIT).expect("unit");
    assert_eq!(leaf_nodes(unit).1.len(), 1, "the linked effect joins the chain");
    assert_eq!(engine.take_device_request(), None);
}

// Plugin box schemas (plans/opendaw-plugins.md, step 3): a box type the generated registry does not know is refused,
// once its schema is registered the box is read and its value observed; another schema under that name is refused.
#[test]
fn a_registered_box_schema_lets_its_boxes_in() {
    use boxgraph::field::{FieldType, Fields, Schema};
    const GAIN: Uuid = [91u8; 16];
    let mut engine = engine_with_devices();
    let schema = Schema::from([(1u16, FieldType::Pointer), (2u16, FieldType::Int32), (10u16, FieldType::Float32)]);
    let create = |engine: &mut Engine| {
        let mut fields = Fields::new();
        fields.insert(10u16, FieldValue::Float32(-6.0));
        let mut writer = boxgraph::bytes::ByteWriter::new();
        boxgraph::field::write_fields(&mut writer, &fields);
        engine.graph.transaction(&[Update::New {uuid: GAIN, name: alloc::string::String::from("TestGainDeviceBox"),
            settings: writer.into_bytes()}], &engine.registry)
    };
    assert!(create(&mut engine).is_err(), "an unknown box type is refused");
    assert_eq!(engine.register_box_schema("TestGainDeviceBox".to_string(), schema.clone()), 0);
    assert_eq!(engine.register_box_schema("TestGainDeviceBox".to_string(), schema), 0, "the same schema again is fine");
    create(&mut engine).expect("a registered box type is read");
    let gain = engine.graph.find_box(&GAIN).expect("the box is in the graph");
    assert_eq!(gain.fields.get(&10), Some(&FieldValue::Float32(-6.0)));
    let other = Schema::from([(10u16, FieldType::Int32)]);
    assert_eq!(engine.register_box_schema("TestGainDeviceBox".to_string(), other), 2, "other fields under a known name");
}

// A project opened while its plugin was missing registered the placeholder's fields, the plugin installed later replaces them.
#[test]
fn a_plugin_schema_replaces_its_placeholder() {
    use boxgraph::field::{FieldType, Fields, Schema};
    const GAIN: Uuid = [92u8; 16];
    let mut engine = engine_with_devices();
    let placeholder = Schema::from([(1u16, FieldType::Pointer), (2u16, FieldType::Int32)]);
    let schema = Schema::from([(1u16, FieldType::Pointer), (2u16, FieldType::Int32), (10u16, FieldType::Float32)]);
    assert_eq!(engine.register_placeholder_schema("TestGainDeviceBox".to_string(), placeholder.clone()), 0);
    assert_eq!(engine.register_box_schema("TestGainDeviceBox".to_string(), schema.clone()), 0, "the plugin's schema replaces the placeholder");
    assert_eq!(engine.register_placeholder_schema("TestGainDeviceBox".to_string(), placeholder), 0, "a late placeholder keeps the schema");
    let mut fields = Fields::new();
    fields.insert(10u16, FieldValue::Float32(-6.0));
    let mut writer = boxgraph::bytes::ByteWriter::new();
    boxgraph::field::write_fields(&mut writer, &fields);
    engine.graph.transaction(&[Update::New {uuid: GAIN, name: alloc::string::String::from("TestGainDeviceBox"),
        settings: writer.into_bytes()}], &engine.registry).expect("a box of the plugin's schema is read");
    assert_eq!(engine.graph.find_box(&GAIN).expect("the box").fields.get(&10), Some(&FieldValue::Float32(-6.0)));
    let other = Schema::from([(10u16, FieldType::Int32)]);
    assert_eq!(engine.register_box_schema("TestGainDeviceBox".to_string(), other), 2, "a replaced placeholder is no placeholder anymore");
}

// A device module asking for more than the limits is refused instead of aborting the engine.
#[test]
fn oversized_device_requests_are_refused() {
    let mut engine = engine_with_devices();
    assert_eq!(engine.device_alloc(usize::MAX), 0);
    assert_ne!(engine.device_alloc(256 * 1024), 0);
    let count = engine.devices.len();
    assert_eq!(engine.device_register(0, u32::MAX, abi::DEVICE_KIND_AUDIO_EFFECT, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0), u32::MAX);
    assert_eq!(engine.devices.len(), count);
}

// A box type whose device failed to load is asked for again once the host forgot the request.
#[test]
fn a_forgotten_device_request_is_asked_again() {
    let engine = engine_with_devices();
    assert!(engine.device_for_type("MissingDeviceBox").is_none());
    assert!(engine.device_for_type("MissingDeviceBox").is_none());
    assert_eq!(engine.take_device_request().as_deref(), Some("MissingDeviceBox"));
    assert_eq!(engine.take_device_request(), None, "asked for once");
    engine.forget_device_request("MissingDeviceBox");
    assert!(engine.device_for_type("MissingDeviceBox").is_none());
    assert_eq!(engine.take_device_request().as_deref(), Some("MissingDeviceBox"));
}

fn lfo_engine(rate_sync: i32, rate_absolute: f32, extra: Vec<GraphBox>) -> (Engine, Rc<crate::modulation::ModulatorState>) {
    const ROOT: Uuid = [150u8; 16];
    const LFO: Uuid = [151u8; 16];
    let mut engine = engine_with_devices();
    let mut boxes = extra;
    boxes.extend(vec![
        graph_box(ROOT, "RootBox", &[(11, FieldValue::Hook)]),
        graph_box(LFO, "LfoModulatorBox", &[
            (1, FieldValue::Pointer(Some(Address::of(ROOT, vec![11])))),
            (2, FieldValue::Hook), (4, FieldValue::Boolean(true)), (7, FieldValue::Boolean(true)),
            (10, FieldValue::Int32(crate::modulation::SHAPE_SAW_UP)), (11, FieldValue::Int32(rate_sync)),
            (12, FieldValue::Float32(rate_absolute)), (13, FieldValue::Float32(0.0)), (8, FieldValue::Float32(1.0))
        ])
    ]);
    engine.graph = BoxGraph::from_boxes(boxes);
    engine.observe_modulators();
    engine.sync_modulators();
    let state = engine.modulators.borrow().resolve(&LFO).expect("the lfo is observed");
    (engine, state)
}

fn render_quantum_for_test(engine: &mut Engine) {
    let mut output = [0.0f32; crate::RENDER_QUANTUM * 2];
    let mut analysis = [0.0f32; crate::RENDER_QUANTUM * 2];
    let mut state = alloc::vec![0u8; crate::ENGINE_STATE_LEN];
    engine.render(&mut output, &mut analysis, &mut state);
}

// #630: a Free LFO read the phase of the time spent stopped for the first quantum after play.
#[test]
fn a_free_lfo_starts_on_the_song_position_after_a_stop() {
    let (mut reference, reference_lfo) = lfo_engine(0, 2.0, vec![]);
    let (mut engine, lfo) = lfo_engine(0, 2.0, vec![]);
    reference.play();
    engine.play();
    for _ in 0..64 {render_quantum_for_test(&mut engine)}
    engine.transport.stop(true);
    for _ in 0..47 {render_quantum_for_test(&mut engine)}
    engine.play();
    for quantum in 0..8 {
        render_quantum_for_test(&mut reference);
        render_quantum_for_test(&mut engine);
        let (expected, actual) = (reference_lfo.value_at(), lfo.value_at());
        assert!((expected - actual).abs() < 1.0e-5, "quantum {quantum} after play: {actual}, a render from 0 reads {expected}");
    }
}

// #632: under tempo automation a Sync LFO advanced by the stored bpm instead of the automated tempo.
#[test]
fn a_sync_lfo_follows_the_tempo_automation() {
    use bindings::value_collection::ValueCollection;
    const TEMPO_COLLECTION: Uuid = [152u8; 16];
    const SLOW: Uuid = [153u8; 16];
    const FAST: Uuid = [154u8; 16];
    const QUARTER: f64 = 960.0;
    let (mut engine, lfo) = lfo_engine(6, 0.0, vec![
        graph_box(TEMPO_COLLECTION, "ValueEventCollectionBox", &[(1, FieldValue::Hook), (2, FieldValue::Hook)]),
        graph_box(SLOW, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TEMPO_COLLECTION, vec![1])))),
            (10, FieldValue::Int32(0)), (13, FieldValue::Float32(187.5))]),
        graph_box(FAST, "ValueEventBox", &[
            (1, FieldValue::Pointer(Some(Address::of(TEMPO_COLLECTION, vec![1])))),
            (10, FieldValue::Int32(3840)), (13, FieldValue::Float32(240.0))])
    ]);
    engine.controls.bpm.set(187.5);
    engine.controls.tempo_automation_enabled.set(true);
    engine.tempo = Some(ValueCollection::observe(&mut engine.graph, TEMPO_COLLECTION));
    engine.play();
    for quantum in 0..2000 {
        let position = engine.transport.position();
        render_quantum_for_test(&mut engine);
        let expected = 2.0 * (position / QUARTER).rem_euclid(1.0) - 1.0;
        let actual = lfo.value_at() as f64;
        let distance = (expected - actual).abs().min(2.0 - (expected - actual).abs());
        assert!(distance < 1.0e-3, "quantum {quantum} at pulse {position}: {actual}, the beat's saw reads {expected}");
    }
    assert!(engine.transport.position() > 3840.0 * 3.0, "the render passed the tempo step");
}
