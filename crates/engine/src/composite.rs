//! Composite devices: a device box that, instead of being a single leaf DSP, HOSTS a child collection of its
//! own instruments (e.g. Playfield's sample slots), each with its own chains, summed into one output. This is
//! the engine-side, GENERIC mechanism — it learns a composite only as a registered `CompositeSpec` (its child
//! collection's host field + index key); no box name or field key is hardcoded here. Playfield is just one
//! registration.
//!
//! A composite is built recursively: `build_one_child` realizes each child by its OWN box type — a direct
//! instrument slot becomes an edge-only `SlotCluster` (reconciled in place, like a leaf unit), a cell becomes a
//! wholesale cluster (`build_cluster`), and a nested composite recurses through `build_composite`. So a composite
//! may contain composites, with no special case.
//!
//! The `CompositeBinding` is the PERSISTENT per-child cascade the owning unit keeps: the child-collection
//! observation plus one record per child (its processors, fx-chain observations, choke set, nested cascade).
//! A child add / remove / reorder is reconciled PER CHILD (`reconcile_composite_children`) — only the joiner is
//! built, only the leaver torn down, survivors keep their voices — exactly like the leaf `AudioDeviceChain`,
//! one level down.

use alloc::boxed::Box;
use alloc::collections::BTreeMap;
use alloc::rc::Rc;
use alloc::vec;
use alloc::vec::Vec;
use core::cell::{Cell, RefCell};
use abi::DEVICE_KIND_INSTRUMENT;
use bindings::indexed_collection::IndexedCollection;
use bindings::value_collection::ValueCollection;
use boxgraph::address::{Address, Uuid};
use boxgraph::subscription::{Propagation, SubscriptionId};
use engine_env::audio_buffer::{shared_audio_buffer, SharedAudioBuffer};
use engine_env::audio_bus_processor::AudioBusProcessor;
use engine_env::audio_generator::AudioGenerator;
use engine_env::audio_input::AudioInput;
use engine_env::channel_strip::{ChannelStripProcessor, StripAutomation, StripParams};
use engine_env::engine_context::NodeId;
use engine_env::note_event_instrument::SharedNoteEventSource;
use math::value_mapping::{Decibel, Linear};
use crate::audio_unit::{host_bool, host_float};
use crate::audio_unit::{visit_member_sinks, DeviceParams, Member, MidiOutDevice, SharedTrackSets, SidechainBinding, SinkBinding, SlotCluster, SlotInstrument, MIDI_OUT_BOX_TYPE};
use crate::pad_route::PadRouter;
use crate::plugin_midi_effect::PluginMidiEffect;
use crate::{CompositeSpec, Engine, EFFECT_INDEX_KEY};

/// A composite's PERSISTENT per-child cascade, owned by the unit whose instrument is the composite. Each child
/// (a Playfield slot etc.) keeps its own processors across reconciles — a child add / remove / reorder creates
/// only the joiner, terminates only the leaver, and keeps the survivors (and their voices), exactly like the
/// leaf `AudioDeviceChain`, one level down. The children sum into one bus (`sum`); the owning unit appends its
/// channel strip after the sum. `sum` / `sum_buffer` / `sum_id` persist across child edits, so the unit's tail
/// (strip -> master) is never disturbed.
pub(crate) struct CompositeBinding {
    spec: CompositeSpec,
    composite_uuid: Uuid,                   // the composite DEVICE box, whose `enabled` gates the whole sum
    children: IndexedCollection,            // the child-slot membership (host = `spec.children_field`)
    pub(crate) sum: Rc<RefCell<AudioBusProcessor>>,
    pub(crate) sum_id: NodeId,
    pub(crate) sum_buffer: SharedAudioBuffer,
    members: Vec<CompositeChild>,           // persistent per-child records, in sum order
    // The OWNING UNIT's MIDI-effect chain (host field 21), built once and folded into EVERY child's note-pull
    // chain so a unit-level midi effect (e.g. Zeitgeist) warps the notes feeding the composite instrument —
    // exactly like a leaf unit. `unit_midi_members` is OWNED here (its params + teardown), empty for a NESTED
    // binding; `unit_midi` is the enabled effect handles wrapped at each child's pull base, INHERITED by a
    // nested binding from its parent (a nested composite hosts no unit-level chain of its own).
    unit_midi_members: Vec<Member>,
    unit_midi: Vec<Rc<PluginMidiEffect>>,
    // EMPTY cells: no child is built, but the hosted-instrument observation stays so an arrival enqueues the unit.
    pending: Vec<IndexedCollection>,
    // A silent parent layer: this composite's MIDI Output layers drop their starts too.
    inherited_silent: bool
}

impl CompositeBinding {
    /// Whether the children are CELLS: their sequencers read launched clips shared, the engine advances once.
    pub(crate) fn cell_based(&self) -> bool {
        self.spec.cell_instrument_field != 0
    }

    /// Collect the live-note injection targets: every SLOT's sequencer (its device filters by pad note) and
    /// every CELL's sequencer (the retained handle to the pull link's source), recursing into nested
    /// composites.
    pub(crate) fn collect_note_sources(&self, out: &mut Vec<SharedNoteEventSource>) {
        for child in &self.members {
            match &child.body {
                ChildBody::Slot {cluster, ..} => out.push(cluster.note_source()),
                ChildBody::Nested {binding} | ChildBody::NestedCell {binding, ..} => binding.collect_note_sources(out),
            }
        }
    }
}

/// What a composite child IS. A direct-instrument child (e.g. a Playfield slot) is an edge-only `SlotCluster`
/// reconciled in place (its fx-chain edits + effect `enabled` toggles keep every survivor's DSP state), and so is
/// a CELL. A nested composite is rebuilt wholesale.
#[allow(clippy::large_enum_variant)] // Slot is the common variant; boxing it would add a per-slot heap allocation
enum ChildBody {
    // `instrument_obs` is a CELL's hosted-instrument observation (`None` for a direct slot, whose box IS the
    // instrument): a swap re-resolves the instrument edge-only, the cell's chains and siblings survive.
    Slot {cluster: SlotCluster, device: SlotInstrument, instrument_obs: Option<IndexedCollection>, midi_obs: Option<IndexedCollection>, audio_obs: Option<IndexedCollection>},
    Nested {binding: CompositeBinding},
    // A CELL hosting a COMPOSITE (a Playfield, another Instrument Composite). The nested cascade reconciles per
    // child IN PLACE, the cell's own midi chain is folded into every nested leaf (`binding.unit_midi_members`
    // owns it), and the cell's audio chain (`audio` / `edges`) runs over the nested sum.
    NestedCell {binding: CompositeBinding, instrument_obs: IndexedCollection, midi_obs: Option<IndexedCollection>,
        audio_obs: Option<IndexedCollection>, audio: Vec<Member>, edges: Vec<(NodeId, NodeId)>}
}

impl ChildBody {
    /// The child's instrument output, before its own audio effects and strip.
    fn instrument_output(&self) -> Option<SharedAudioBuffer> {
        match self {
            ChildBody::Slot {cluster, ..} => cluster.instrument.output.clone(),
            ChildBody::Nested {binding} | ChildBody::NestedCell {binding, ..} => Some(binding.sum_buffer.clone())
        }
    }
}

/// What a CELL currently hosts: a plugin instrument or a MIDI Output, or a registered composite.
enum CellHost {
    Instrument(Uuid, SlotInstrument),
    Composite(Uuid, CompositeSpec)
}

/// The gain mapping a child's `volume` automation curve resolves through: the TS `ValueMapping.DefaultDecibel`
/// the slot adapter creates the parameter with.
// WASM CONTRACT: mirrors `ValueMapping.DefaultDecibel` (lib-std) as used by `PlayfieldSampleBoxAdapter`.
const GAIN: Decibel = Decibel::default_volume();

/// The pan mapping a child's `panning` automation curve resolves through: bipolar, matching the strip's own pan.
const PAN: Linear = Linear::bipolar();

// WASM CONTRACT: a pad's oscilloscope at the cell address + this key (PlayfieldPads.ScopeKey)
const PAD_SCOPE_KEY: u16 = 1002;

fn map_gain(value: f32, kind: u32, modulation: f32) -> f32 {host_float(value, kind, modulation, &GAIN)}

fn map_pan(value: f32, kind: u32, modulation: f32) -> f32 {host_float(value, kind, modulation, &PAN)}

/// A child's OWN channel strip (declared via `spec.child_volume_key` / `child_pan_key`): a
/// `ChannelStripProcessor` between the child's output (post its own fx chain) and the composite sum, exactly
/// like an effect-composite entry's strip. Static drags land in the `params` cells; automation overrides are
/// bound per reconcile (`bind_slot_strip_params`). `source_node` is the child node currently feeding the strip
/// (the inner edge `source_node -> strip_id`), re-pointed when the child's chain re-wires.
struct SlotStrip {
    strip: Rc<RefCell<ChannelStripProcessor>>,
    strip_id: NodeId,
    #[allow(dead_code)] // read by the cfg(test) introspection helpers
    params: Rc<StripParams>,
    automation: Rc<StripAutomation>,
    output: SharedAudioBuffer,
    source_node: NodeId,
    field_subs: Vec<SubscriptionId>,        // static volume / pan monitors (live for the strip's life)
    param_subs: Vec<SubscriptionId>,        // automation observers, dropped + re-observed each bind
    param_collections: Vec<ValueCollection>
}

/// One persistent composite child: its body (kept across reconciles so DSP state survives), its choke set (to
/// detect a choke-context change), whether it is currently summed, and its `enabled` monitor. `output` /
/// `output_node` is what feeds the bus; `effects_dirty` is the slot's re-wire flag (a member `enabled` toggle).
struct CompositeChild {
    uuid: Uuid,
    choke: Vec<i32>,
    body: ChildBody,
    strip: Option<SlotStrip>,               // the child's own volume / pan strip (None when undeclared)
    output: SharedAudioBuffer,              // the child's output buffer, summed into the bus (the strip's, if any)
    output_node: NodeId,                    // the node feeding the sum (sum edge: output_node -> sum_id)
    summed: bool,                           // whether `output` is currently a source of the sum (false = disabled)
    enabled_sub: Option<SubscriptionId>,    // monitor on the child's OWN `enabled` field (None if unsupported)
    effects_dirty: Rc<Cell<bool>>,          // set by a slot member's `enabled` toggle -> reconcile this slot
    gate: Rc<Cell<bool>>,                   // the child's SILENT flag (mute / not-soloed), read by its pull route
    gate_subs: Vec<SubscriptionId>,         // monitors on the child's `mute` / `solo` (and a pad's `key`) fields
    pad: Option<Rc<PadRouter>>              // a Playfield pad's note route
}

/// Sync a child's sum membership to its `enabled`: add its output as a source when it should be summed but is
/// not, remove it when it should not be but is. Returns the new `summed` state. The one bypass invariant, shared
/// by the build / slot-reconcile / wholesale-reconcile paths.
fn sync_sum(sum: &Rc<RefCell<AudioBusProcessor>>, output: &SharedAudioBuffer, node: NodeId, summed: bool, enabled: bool) -> bool {
    if enabled && !summed {
        sum.borrow_mut().add_audio_source(output.clone(), node);
    } else if !enabled && summed {
        sum.borrow_mut().remove_audio_source(output);
    }
    enabled
}

/// Whether a slot's own fx chains or a member `enabled` toggle changed, consuming every flag (no short-circuit,
/// so one dirty does not mask another). Shared by the in-place reconcile and the nested-subtree dirty check.
fn slot_obs_dirty(midi_obs: &Option<IndexedCollection>, audio_obs: &Option<IndexedCollection>, effects_dirty: &Cell<bool>) -> bool {
    midi_obs.as_ref().is_some_and(|obs| obs.take_dirty())
        | audio_obs.as_ref().is_some_and(|obs| obs.take_dirty())
        | effects_dirty.replace(false)
}

impl CompositeBinding {
    #[cfg(test)]
    fn find(&self, uuid: Uuid) -> Option<&CompositeChild> {
        self.members.iter().find(|child| child.uuid == uuid)
    }

    /// The instrument node of a child, by uuid — for tests / introspection.
    /// The device-state address of a cell's OWN replica of the unit-level midi effect `effect`.
    #[cfg(test)]
    pub(crate) fn child_midi_replica(&self, uuid: Uuid, effect: Uuid) -> Option<u32> {
        self.find(uuid).and_then(|child| match &child.body {
            ChildBody::Slot {cluster, ..} => cluster.unit_replicas.iter().find(|member| member.uuid == effect)
                .and_then(|member| member.params.as_ref()).map(|params| params.state_ptr),
            _ => None
        })
    }

    #[cfg(test)]
    pub(crate) fn unit_midi_state(&self, effect: Uuid) -> Option<u32> {
        self.unit_midi_members.iter().find(|member| member.uuid == effect)
            .and_then(|member| member.params.as_ref()).map(|params| params.state_ptr)
    }

    #[cfg(test)]
    pub(crate) fn child_instrument_node(&self, uuid: Uuid) -> Option<NodeId> {
        self.find(uuid).and_then(|child| match &child.body {
            ChildBody::Slot {cluster, ..} => Some(cluster.instrument_node()),
            ChildBody::Nested {..} | ChildBody::NestedCell {..} => None
        })
    }

    /// How many audio-fx members a slot child OWNS (built + persistent, incl. a disabled one).
    #[cfg(test)]
    pub(crate) fn child_audio_member_count(&self, uuid: Uuid) -> Option<usize> {
        self.find(uuid).and_then(|child| match &child.body {
            ChildBody::Slot {cluster, ..} => Some(cluster.audio_member_count()),
            _ => None
        })
    }

    /// How many audio-fx of a slot child are currently WIRED (a disabled one is bypassed but still owned).
    #[cfg(test)]
    pub(crate) fn child_wired_audio_count(&self, uuid: Uuid) -> Option<usize> {
        self.find(uuid).and_then(|child| match &child.body {
            ChildBody::Slot {cluster, ..} => Some(cluster.wired_audio_count()),
            _ => None
        })
    }

    /// A child strip's static (volume_db, panning) cells — for tests.
    #[cfg(test)]
    pub(crate) fn child_strip_values(&self, uuid: Uuid) -> Option<(f32, f32)> {
        self.find(uuid).and_then(|child| child.strip.as_ref())
            .map(|strip| (strip.params.volume_db.get(), strip.params.panning.get()))
    }

    /// Whether a child strip's mute automation override is installed — for tests.
    #[cfg(test)]
    pub(crate) fn child_mute_automated(&self, uuid: Uuid) -> bool {
        self.find(uuid).and_then(|child| child.strip.as_ref())
            .is_some_and(|strip| strip.automation.mute.borrow().is_some())
    }

    /// The composite nested inside the CELL `uuid` — for tests.
    #[cfg(test)]
    pub(crate) fn nested_in(&self, uuid: Uuid) -> Option<&CompositeBinding> {
        self.find(uuid).and_then(|child| match &child.body {
            ChildBody::NestedCell {binding, ..} => Some(binding),
            _ => None
        })
    }

    /// A child's (strip mute, strip forced-silent, note gate) — for tests.
    #[cfg(test)]
    pub(crate) fn child_gates(&self, uuid: Uuid) -> Option<(bool, bool, bool)> {
        self.find(uuid).and_then(|child| child.strip.as_ref().map(|strip|
            (strip.params.mute.get(), strip.params.forced_silent.get(), child.gate.get())))
    }

    /// The node feeding the SUM for a child (its strip when declared, else its cluster output) — for tests.
    #[cfg(test)]
    pub(crate) fn child_output_node(&self, uuid: Uuid) -> Option<NodeId> {
        self.find(uuid).map(|child| child.output_node)
    }

    /// Whether a child strip's volume automation override is installed — for tests.
    #[cfg(test)]
    pub(crate) fn child_volume_automated(&self, uuid: Uuid) -> bool {
        self.find(uuid).and_then(|child| child.strip.as_ref())
            .is_some_and(|strip| strip.automation.volume.borrow().is_some())
    }

    /// Visit every device's bound parameters in this composite (recursing into nested composites), so the unit
    /// can re-bind automation across the whole cascade.
    pub(crate) fn for_each_params(&mut self, visit: &mut dyn FnMut(&mut DeviceParams)) {
        for member in &mut self.unit_midi_members { crate::audio_unit::visit_member_params(member, visit); }
        for child in &mut self.members {
            match &mut child.body {
                ChildBody::Slot {cluster, ..} => cluster.for_each_params(visit),
                ChildBody::Nested {binding} => binding.for_each_params(visit),
                ChildBody::NestedCell {binding, audio, ..} => {
                    binding.for_each_params(visit);
                    for member in audio.iter_mut() { crate::audio_unit::visit_member_params(member, visit); }
                }
            }
        }
    }

    pub(crate) fn for_each_member(&mut self, visit: &mut dyn FnMut(&mut Member)) {
        for member in &mut self.unit_midi_members { visit(member); }
        for child in &mut self.members {
            match &mut child.body {
                ChildBody::Slot {cluster, ..} => cluster.for_each_member(visit),
                ChildBody::Nested {binding} => binding.for_each_member(visit),
                ChildBody::NestedCell {binding, audio, ..} => {
                    binding.for_each_member(visit);
                    for member in audio.iter_mut() { visit(member); }
                }
            }
        }
    }

    /// Visit every layer's MIDI Output (recursing into nested composites), for the unit's CC automation re-bind.
    pub(crate) fn for_each_midi_out(&mut self, visit: &mut dyn FnMut(&mut MidiOutDevice)) {
        for child in &mut self.members {
            match &mut child.body {
                ChildBody::Slot {cluster, ..} => {
                    if let crate::audio_unit::ProcHandle::MidiOut(device) = &mut cluster.instrument.proc { visit(device); }
                }
                ChildBody::Nested {binding} | ChildBody::NestedCell {binding, ..} => binding.for_each_midi_out(visit)
            }
        }
    }

    /// Visit every sidechain binding in this composite (recursing into nested composites), so the unit can
    /// re-resolve sidechains across the whole cascade.
    pub(crate) fn for_each_sidechain(&mut self, visit: &mut dyn FnMut(&mut SidechainBinding)) {
        for child in &mut self.members {
            match &mut child.body {
                ChildBody::Slot {cluster, ..} => cluster.for_each_sidechain(visit),
                ChildBody::Nested {binding} => binding.for_each_sidechain(visit),
                ChildBody::NestedCell {binding, audio, ..} => {
                    binding.for_each_sidechain(visit);
                    for member in audio.iter_mut() { crate::audio_unit::visit_member_sidechains(member, visit); }
                }
            }
        }
    }

    /// Visit every audio sink in the cascade (slot chains, nested composites, cell chains), for the unit's
    /// sink re-resolve.
    pub(crate) fn for_each_sink(&mut self, visit: &mut dyn FnMut(&mut SinkBinding)) {
        for child in &mut self.members {
            match &mut child.body {
                ChildBody::Slot {cluster, ..} => cluster.for_each_sink(visit),
                ChildBody::Nested {binding} => binding.for_each_sink(visit),
                ChildBody::NestedCell {binding, audio, ..} => {
                    binding.for_each_sink(visit);
                    for member in audio.iter_mut() { visit_member_sinks(member, visit); }
                }
            }
        }
    }
}

/// One child's reconcile-time facts, read from the graph each pass: its routing note, its choke-group flag,
/// whether it is SILENT (muted, or not soloed while a sibling is — TS `SampleProcessor.handleEvent`), and
/// whether it OWNS its routing note (TS routes a note to exactly ONE pad per index — see `route_owners`).
#[derive(Clone, Copy)]
pub(crate) struct ChildInfo {
    uuid: Uuid,
    index: Option<i32>,
    exclude: bool,
    silent: bool,
    route_owner: bool
}

/// Mark, per child, whether it receives its index's notes: TS `PlayfieldDeviceProcessor.optSampleProcessor`
/// resolves a note via `getAdapterByIndex` — a MIDPOINT binary search over the pads sorted by (index, then
/// uuid: a stable sort over the uuid-ordered set) — so of several children sharing an index exactly ONE (the
/// search's pick) plays; the others get no events at all. Mirror the exact search so the pick matches TS.
fn route_owners(infos: &mut [ChildInfo]) {
    let mut sorted: Vec<(i32, Uuid)> = infos.iter()
        .filter_map(|info| info.index.map(|index| (index, info.uuid))).collect();
    sorted.sort_by(|left, right| left.0.cmp(&right.0).then(left.1.cmp(&right.1)));
    let owner_of = |key: i32| -> Option<Uuid> {
        let mut low: isize = 0;
        let mut high: isize = sorted.len() as isize - 1;
        while low <= high {
            let mid = ((low + high) >> 1) as usize;
            match sorted[mid].0.cmp(&key) {
                core::cmp::Ordering::Equal => return Some(sorted[mid].1),
                core::cmp::Ordering::Less => low = mid as isize + 1,
                core::cmp::Ordering::Greater => high = mid as isize - 1
            }
        }
        None
    };
    for info in infos.iter_mut() {
        info.route_owner = match info.index {
            Some(index) => owner_of(index) == Some(info.uuid),
            None => true // no routing: every child sees the full stream
        };
    }
}

/// Whether a child drops its note starts (a layer mutes at its strip, only a MIDI Output layer drops them).
fn child_gate(spec: &CompositeSpec, info: &ChildInfo, midi_out: bool, inherited_silent: bool) -> bool {
    if spec.cell_instrument_field == 0 || spec.routes_pads() {
        info.silent || !info.route_owner || (midi_out && inherited_silent)
    } else {
        midi_out && (info.silent || inherited_silent)
    }
}

/// The choke group a child receives: every OTHER exclude child's note. A non-exclude child gets none (it sees
/// the full stream and filters its own note). A SILENT or non-route-owner sibling does not choke (TS returns
/// before `stopExcludeOthers` when the pad is muted / not soloed, and a non-owner pad never starts a voice).
/// Recomputed each reconcile so a membership, mute, or solo change re-chokes siblings.
fn choke_for(infos: &[ChildInfo], index: Option<i32>, exclude: bool) -> Vec<i32> {
    if !exclude {
        return Vec::new();
    }
    infos.iter().filter(|other| other.exclude && !other.silent && other.route_owner)
        .filter_map(|other| other.index)
        .filter(|note| Some(*note) != index).collect()
}

/// The re-wire signal a SLOT's members fire when their `enabled` toggles: mark the slot dirty + enqueue the unit,
/// so `reconcile_one_child` re-wires that slot EDGE-ONLY (bypass / restore the toggled effect), no sibling touched.
fn slot_rewire(effects_dirty: &Rc<Cell<bool>>, signal: &Rc<dyn Fn()>) -> Rc<dyn Fn()> {
    let dirty = effects_dirty.clone();
    let signal = signal.clone();
    Rc::new(move || { dirty.set(true); signal(); })
}

impl Engine {
    /// Build a composite: observe the child collection (`spec.children_field`, ordered by `spec.index_key`),
    /// create the summing bus, and build one persistent child per member. Returns the `CompositeBinding` the
    /// unit stores (its `sum_buffer` / `sum_id` are the cluster output the unit's strip reads). Generic over
    /// any composite — the only composite-specific input is `spec`.
    #[allow(clippy::too_many_arguments)] // threads the unit's midi-fx (owned members + fold handles) into the cascade
    pub(crate) fn build_composite(&mut self, track_sets: &SharedTrackSets, composite_uuid: Uuid, spec: &CompositeSpec, signal: &Rc<dyn Fn()>, invalidate: &Rc<dyn Fn()>,
                                  unit_midi_members: Vec<Member>, unit_midi: Vec<Rc<PluginMidiEffect>>)
        -> CompositeBinding {
        let children = IndexedCollection::observe(&mut self.graph,
            Address::of(composite_uuid, vec![spec.children_field]), spec.index_key);
        children.set_on_dirty(signal.clone()); // a later child add / remove / reorder enqueues the owning unit
        let sum_buffer = shared_audio_buffer();
        let sum = Rc::new(RefCell::new(AudioBusProcessor::new(sum_buffer.clone())));
        let sum_id = self.context.register_processor(sum.clone());
        self.context.set_label(sum_id, alloc::string::String::from("composite-sum"));
        self.context.set_owner(sum_id, composite_uuid);
        // The composite's raw child SUM under its device uuid, so a sidechain targeting the composite device
        // (e.g. a Playfield clap track) taps its mix — pre the owning unit's fx + strip + mute. Mirrors TS
        // `MixProcessor` registering `device.adapter.address -> output`.
        self.output_registry.register(Address::of(composite_uuid, vec![]), sum_buffer.clone(), sum_id);
        // A CELL composite's editor meters its sum and every layer at their BARE addresses. A Playfield keeps
        // its bare addresses for its own telemetry (a slot's voice positions), so it gets none of these.
        if spec.cell_instrument_field != 0 {
            let sum_meter = sum.borrow_mut().meter_slot(self.sample_rate);
            self.broadcasts.register(composite_uuid, &[], crate::broadcast::PACKAGE_FLOAT_ARRAY, &sum_meter);
        }
        let mut binding = CompositeBinding {spec: spec.clone(), composite_uuid, children, sum, sum_id, sum_buffer, members: Vec::new(), unit_midi_members, unit_midi, pending: Vec::new(), inherited_silent: false};
        self.reconcile_composite_children(&mut binding, track_sets, signal, invalidate);
        binding
    }

    /// Per-child reconcile (mirrors the leaf `reconcile_leaf`, one level down): diff the child collection against
    /// the persistent members, build only joiners, terminate only leavers, and reconcile each survivor IN PLACE.
    /// A direct-instrument SLOT child re-wires EDGE-ONLY (its fx-chain edits + effect `enabled` toggles keep every
    /// survivor's DSP state); a cell / nested child rebuilds wholesale. The sum bus persists, so the unit's strip
    /// tail is never touched.
    pub(crate) fn reconcile_composite_children(&mut self, binding: &mut CompositeBinding, track_sets: &SharedTrackSets,
                                               signal: &Rc<dyn Fn()>, invalidate: &Rc<dyn Fn()>) {
        binding.children.take_dirty(); // consume the membership flag
        for observation in binding.pending.drain(..) {
            observation.terminate(&mut self.graph); // an empty cell is re-examined (and re-observed) below
        }
        let spec = binding.spec.clone();
        let cell_based = binding.cell_based();
        let unit_midi = binding.unit_midi.clone(); // the owning unit's midi-fx, folded into every child's pull base
        let desired = binding.children.sorted();
        let infos = self.child_infos(&desired, &spec);
        let mut marker = false;
        let mut pool: BTreeMap<Uuid, CompositeChild> = binding.members.drain(..).map(|child| (child.uuid, child)).collect();
        let mut members: Vec<CompositeChild> = Vec::new();
        for info in &infos {
            let pad_choke = choke_for(&infos, info.index, info.exclude);
            let choke = if spec.routes_pads() {Vec::new()} else {pad_choke.clone()};
            let reconciled = match pool.remove(&info.uuid) {
                Some(child) => self.reconcile_one_child(binding, child, choke, &spec, track_sets, &unit_midi, signal, invalidate),
                None => self.build_one_child(binding.sum.clone(), binding.sum_id, &mut binding.pending, track_sets, info.uuid, choke, &spec, &unit_midi, signal, invalidate)
            };
            if let Some(mut child) = reconciled {
                // Resolved across all siblings (solo + index ownership are cross-child facts), so it lands
                // AFTER every read: silent (mute / not-soloed) or not this index's route owner = no starts.
                // A CELL's index is its position, not a note route, and a layer mutes at its strip. A MIDI Output
                // layer has no audio to mute, so its gate drops the starts.
                let midi_out = matches!(child.body, ChildBody::Slot {device: SlotInstrument::MidiOut, ..});
                let silent = info.silent || binding.inherited_silent;
                child.gate.set(child_gate(&spec, info, midi_out, binding.inherited_silent));
                if let Some(route) = &child.pad {
                    route.set_pad_key(info.index.unwrap_or(-1));
                    route.set_choke(&pad_choke);
                    // a disabled instrument pulls no notes, so it cannot mark them
                    let pulls = matches!(&child.body, ChildBody::Slot {cluster, ..} if self.device_enabled(cluster.instrument.uuid));
                    route.set_marks(pulls && !marker);
                    marker |= pulls;
                }
                if cell_based && !spec.routes_pads() {
                    if let Some(slot_strip) = &child.strip {
                        slot_strip.params.forced_silent.set(info.silent);
                    }
                }
                self.inherit_silent(&mut child, silent);
                members.push(child);
            }
        }
        for (_, stale) in pool { // whatever is left did not return: a leaver
            self.detach_child_sum(binding, &stale);
            self.teardown_child(stale);
        }
        binding.members = members;
        // Apply the composite DEVICE's `enabled`: a disabled composite (e.g. Playfield) silences its whole sum,
        // edge-only — children keep their state. Re-applied each reconcile so an `enabled` toggle (which enqueues
        // the unit WITHOUT a chain change, landing here, not the wholesale `reconcile_composite`) takes effect.
        binding.sum.borrow_mut().set_enabled(self.device_enabled(binding.composite_uuid));
    }

    /// Reconcile ONE surviving child in place. A SLOT (direct instrument) re-wires its cluster edge-only when its
    /// fx chain, choke, or a member `enabled` changed (survivors keep their DSP state); then its sum membership is
    /// synced to its own `enabled`. A CELL / NESTED child rebuilds wholesale if its subtree changed, else just
    /// syncs its sum membership. Returns the reconciled child (always `Some`, except a wholesale rebuild that finds
    /// the child no longer buildable).
    #[allow(clippy::too_many_arguments)] // threads the reconcile cascade context
    fn reconcile_one_child(&mut self, binding: &mut CompositeBinding, child: CompositeChild, choke: Vec<i32>,
                           spec: &CompositeSpec, track_sets: &SharedTrackSets, unit_midi: &[Rc<PluginMidiEffect>], signal: &Rc<dyn Fn()>, invalidate: &Rc<dyn Fn()>) -> Option<CompositeChild> {
        let CompositeChild {uuid, choke: old_choke, body, strip, output, output_node, summed, enabled_sub, effects_dirty, gate, gate_subs, pad} = child;
        let choke_changed = old_choke != choke;
        match body {
            ChildBody::Slot {cluster, device, instrument_obs, midi_obs, audio_obs} => {
                let mut device = device;
                let mut instrument_uuid = cluster.instrument.uuid;
                let mut instrument_changed = false;
                if instrument_obs.as_ref().is_some_and(|observation| observation.take_dirty()) {
                    let resolved = instrument_obs.as_ref().and_then(|observation| self.resolve_cell_host(observation));
                    match resolved {
                        Some(CellHost::Instrument(resolved_uuid, resolved_device)) => {
                            instrument_changed = resolved_uuid != instrument_uuid;
                            instrument_uuid = resolved_uuid;
                            device = resolved_device;
                        }
                        _ => {
                            // Emptied, or now hosting a composite: drop the child and build what the cell holds
                            // now (an empty cell lands in `pending` and keeps watching).
                            let leaver = CompositeChild {uuid, choke: choke.clone(), body: ChildBody::Slot {cluster, device, instrument_obs, midi_obs, audio_obs},
                                strip, output, output_node, summed, enabled_sub, effects_dirty, gate, gate_subs, pad};
                            self.detach_child_sum(binding, &leaver);
                            self.teardown_child(leaver);
                            return self.build_one_child(binding.sum.clone(), binding.sum_id, &mut binding.pending, track_sets, uuid, choke, spec, unit_midi, signal, invalidate);
                        }
                    }
                }
                let dirty = slot_obs_dirty(&midi_obs, &audio_obs, &effects_dirty) | choke_changed | instrument_changed;
                let mut strip = strip;
                let (cluster, output, output_node, summed) = if dirty {
                    let midi_uuids = midi_obs.as_ref().map(|obs| obs.sorted()).unwrap_or_default();
                    let audio_uuids = audio_obs.as_ref().map(|obs| obs.sorted()).unwrap_or_default();
                    let rewire = slot_rewire(&effects_dirty, signal);
                    match strip.as_mut() {
                        Some(slot_strip) => {
                            // The strip and its sum wiring are STABLE (its output buffer never changes); only
                            // the inner edge re-points to the reconciled cluster's output.
                            self.context.remove_edge(slot_strip.source_node, slot_strip.strip_id);
                            let cluster = self.reconcile_slot_cluster(Some(cluster), instrument_uuid, device, &midi_uuids, &audio_uuids, track_sets, unit_midi, &choke, &gate, pad.as_ref(), signal, invalidate, &rewire);
                            slot_strip.strip.borrow_mut().set_audio_source(cluster.output.clone());
                            if let Some(source) = cluster.instrument.output.clone() {slot_strip.strip.borrow_mut().set_scope_source(source)}
                            self.context.register_edge(cluster.output_node, slot_strip.strip_id);
                            slot_strip.source_node = cluster.output_node;
                            (cluster, output, output_node, summed)
                        }
                        None => {
                            // Edge-only re-wire: drop the old sum wiring, reconcile the cluster (reusing survivors), re-wire.
                            if summed { binding.sum.borrow_mut().remove_audio_source(&output); }
                            self.context.remove_edge(output_node, binding.sum_id);
                            let cluster = self.reconcile_slot_cluster(Some(cluster), instrument_uuid, device, &midi_uuids, &audio_uuids, track_sets, unit_midi, &choke, &gate, pad.as_ref(), signal, invalidate, &rewire);
                            self.context.register_edge(cluster.output_node, binding.sum_id);
                            self.output_registry.register(Address::of(uuid, vec![]), cluster.output.clone(), cluster.output_node);
                            let (output, output_node) = (cluster.output.clone(), cluster.output_node);
                            (cluster, output, output_node, false) // source was removed; re-added below per `enabled`
                        }
                    }
                } else {
                    (cluster, output, output_node, summed)
                };
                // a re-bind's catch-up re-enqueues the unit: every transaction would reconcile every composite (#415)
                if let Some(slot_strip) = strip.as_mut().filter(|slot_strip| slot_strip.param_subs.is_empty()) {
                    self.bind_slot_strip_params(uuid, slot_strip, spec, invalidate);
                }
                let summed = sync_sum(&binding.sum, &output, output_node, summed, self.child_enabled(uuid, spec.child_enabled_key));
                Some(CompositeChild {uuid, choke, body: ChildBody::Slot {cluster, device, instrument_obs, midi_obs, audio_obs}, strip,
                    output, output_node, summed, enabled_sub, effects_dirty, gate, gate_subs, pad})
            }
            ChildBody::NestedCell {binding: mut nested, instrument_obs, midi_obs, audio_obs, audio, edges} => {
                // The hosted composite or the cell's MIDI chain changed (the fold of every nested leaf): rebuild
                // this cell. Everything else is in place: the nested cascade per child, the audio chain edge-only.
                let rebuild = instrument_obs.take_dirty() | midi_obs.as_ref().is_some_and(|obs| obs.take_dirty()) | effects_dirty.replace(false);
                if rebuild {
                    let leaver = CompositeChild {uuid, choke: choke.clone(), body: ChildBody::NestedCell {binding: nested, instrument_obs, midi_obs, audio_obs, audio, edges},
                        strip, output, output_node, summed, enabled_sub, effects_dirty, gate, gate_subs, pad};
                    self.detach_child_sum(binding, &leaver);
                    self.teardown_child(leaver);
                    return self.build_one_child(binding.sum.clone(), binding.sum_id, &mut binding.pending, track_sets, uuid, choke, spec, unit_midi, signal, invalidate);
                }
                self.reconcile_composite_children(&mut nested, track_sets, signal, invalidate);
                let mut strip = strip;
                let (audio, edges, output, output_node, summed) = if audio_obs.as_ref().is_some_and(|obs| obs.take_dirty()) {
                    for (source, target) in &edges {
                        self.context.remove_edge(*source, *target);
                    }
                    let mut pool: BTreeMap<Uuid, Member> = audio.into_iter().map(|member| (member.uuid, member)).collect();
                    let audio_uuids = audio_obs.as_ref().map(|obs| obs.sorted()).unwrap_or_default();
                    let rewire = slot_rewire(&effects_dirty, signal);
                    let (audio, edges, chain_output, chain_node) = self.wire_cell_audio(&mut pool, &audio_uuids, nested.sum_buffer.clone(), nested.sum_id, signal, invalidate, &rewire);
                    match strip.as_mut() {
                        Some(slot_strip) => {
                            self.context.remove_edge(slot_strip.source_node, slot_strip.strip_id);
                            slot_strip.strip.borrow_mut().set_audio_source(chain_output);
                            self.context.register_edge(chain_node, slot_strip.strip_id);
                            slot_strip.source_node = chain_node;
                            (audio, edges, output, output_node, summed)
                        }
                        None => {
                            if summed { binding.sum.borrow_mut().remove_audio_source(&output); }
                            self.context.remove_edge(output_node, binding.sum_id);
                            self.context.register_edge(chain_node, binding.sum_id);
                            self.output_registry.register(Address::of(uuid, vec![]), chain_output.clone(), chain_node);
                            (audio, edges, chain_output, chain_node, false)
                        }
                    }
                } else {
                    (audio, edges, output, output_node, summed)
                };
                if let Some(slot_strip) = strip.as_mut().filter(|slot_strip| slot_strip.param_subs.is_empty()) {
                    self.bind_slot_strip_params(uuid, slot_strip, spec, invalidate);
                }
                let summed = sync_sum(&binding.sum, &output, output_node, summed, self.child_enabled(uuid, spec.child_enabled_key));
                Some(CompositeChild {uuid, choke, body: ChildBody::NestedCell {binding: nested, instrument_obs, midi_obs, audio_obs, audio, edges}, strip,
                    output, output_node, summed, enabled_sub, effects_dirty, gate, gate_subs, pad})
            }
            ChildBody::Nested {binding: nested} => {
                let dirty = self.composite_dirty(&nested) | choke_changed;
                let child = CompositeChild {uuid, choke: if dirty {choke.clone()} else {choke},
                    body: ChildBody::Nested {binding: nested}, strip,
                    output, output_node, summed, enabled_sub, effects_dirty, gate, gate_subs, pad};
                self.reconcile_wholesale_child(binding, child, dirty, spec, track_sets, unit_midi, signal, invalidate)
            }
        }
    }

    /// A cell / nested child: rebuild wholesale if its subtree changed (its voice resets, but no sibling is
    /// touched), else just sync its sum membership to its own `enabled`.
    #[allow(clippy::too_many_arguments)] // threads the reconcile cascade context
    fn reconcile_wholesale_child(&mut self, binding: &mut CompositeBinding, mut child: CompositeChild, dirty: bool,
                                 spec: &CompositeSpec, track_sets: &SharedTrackSets, unit_midi: &[Rc<PluginMidiEffect>], signal: &Rc<dyn Fn()>, invalidate: &Rc<dyn Fn()>) -> Option<CompositeChild> {
        if dirty {
            let uuid = child.uuid;
            let choke = child.choke.clone();
            self.detach_child_sum(binding, &child);
            self.teardown_child(child);
            return self.build_one_child(binding.sum.clone(), binding.sum_id, &mut binding.pending, track_sets, uuid, choke, spec, unit_midi, signal, invalidate);
        }
        if let Some(slot_strip) = child.strip.as_mut().filter(|slot_strip| slot_strip.param_subs.is_empty()) {
            self.bind_slot_strip_params(child.uuid, slot_strip, spec, invalidate);
        }
        child.summed = sync_sum(&binding.sum, &child.output, child.output_node, child.summed, self.child_enabled(child.uuid, spec.child_enabled_key));
        Some(child)
    }

    /// Drop a child's sum wiring (its source + its `output_node -> sum_id` edge), before a rebuild / teardown.
    fn detach_child_sum(&mut self, binding: &CompositeBinding, child: &CompositeChild) {
        if child.summed {
            binding.sum.borrow_mut().remove_audio_source(&child.output);
        }
        self.context.remove_edge(child.output_node, binding.sum_id);
    }

    /// Read each child's routing note (`index_key`), choke-group flag (`exclude_key`), and SILENT state
    /// (mute / solo keys) once. A key of 0 means the composite does not declare that facet. Silent mirrors TS:
    /// `mute || (anySolo && !solo)`, resolved across the whole sibling set.
    /// Hand a nested composite its parent layer's silent state, re-gating its MIDI Output layers on a change.
    fn inherit_silent(&mut self, child: &mut CompositeChild, silent: bool) {
        if let ChildBody::Nested {binding} | ChildBody::NestedCell {binding, ..} = &mut child.body {
            if binding.inherited_silent != silent {
                binding.inherited_silent = silent;
                self.regate(binding);
            }
        }
    }

    /// Re-apply a composite's MIDI Output gates and pass its silent state further down, without a reconcile.
    fn regate(&mut self, binding: &mut CompositeBinding) {
        let infos = self.child_infos(&binding.children.sorted(), &binding.spec.clone());
        let cell_based = binding.cell_based();
        let inherited = binding.inherited_silent;
        let spec = binding.spec.clone();
        for child in &mut binding.members {
            let Some(info) = infos.iter().find(|info| info.uuid == child.uuid) else {continue};
            let silent = info.silent || inherited;
            let midi_out = matches!(child.body, ChildBody::Slot {device: SlotInstrument::MidiOut, ..});
            if cell_based && (midi_out || spec.routes_pads()) {
                child.gate.set(child_gate(&spec, info, midi_out, inherited));
            }
            self.inherit_silent(child, silent);
        }
    }

    fn child_infos(&self, child_uuids: &[Uuid], spec: &CompositeSpec) -> Vec<ChildInfo> {
        let child_flag = |uuid: &Uuid, key: u16| key != 0
            && self.graph.field_value(&Address::of(*uuid, vec![key])).and_then(|value| value.as_bool()).unwrap_or(false);
        let has_solo = spec.child_solo_key != 0
            && child_uuids.iter().any(|uuid| child_flag(uuid, spec.child_solo_key));
        let mut infos: Vec<ChildInfo> = child_uuids.iter().map(|&uuid| {
            let index = if spec.index_key == 0 { None } else {
                self.graph.field_value(&Address::of(uuid, vec![spec.index_key])).and_then(|value| value.as_int32())
            };
            let exclude = child_flag(&uuid, spec.exclude_key);
            let silent = child_flag(&uuid, spec.child_mute_key)
                || (has_solo && !child_flag(&uuid, spec.child_solo_key));
            ChildInfo {uuid, index, exclude, silent, route_owner: true}
        }).collect();
        route_owners(&mut infos);
        infos
    }

    /// Whether a child contributes to the sum: its `enabled` field at `key` (true when the composite declares no
    /// child-enable key, i.e. `key == 0`).
    fn child_enabled(&self, child_uuid: Uuid, key: u16) -> bool {
        if key == 0 { return true; }
        self.graph.field_value(&Address::of(child_uuid, vec![key])).and_then(|value| value.as_bool()).unwrap_or(true)
    }

    /// A TARGETED `This` monitor on a child's `enabled` field: a toggle enqueues the owning unit (plain `signal`,
    /// not a chain change) so reconcile re-syncs the child's sum membership. `None` when the composite declares
    /// no child-enable key.
    fn subscribe_child_enabled(&mut self, child_uuid: Uuid, key: u16, signal: &Rc<dyn Fn()>) -> Option<SubscriptionId> {
        if key == 0 { return None; }
        let signal = signal.clone();
        Some(self.graph.subscribe_vertex(Propagation::This, Address::of(child_uuid, vec![key]),
            Box::new(move |_graph, _update| signal())))
    }

    /// Whether anything changed in a child's subtree (used only to decide if a NESTED child rebuilds wholesale).
    /// Consumes the flags at every level (no short-circuit) so one dirty does not mask another.
    fn child_changed(&self, child: &CompositeChild) -> bool {
        match &child.body {
            ChildBody::Slot {instrument_obs, midi_obs, audio_obs, ..} => instrument_obs.as_ref().is_some_and(|observation| observation.take_dirty())
                | slot_obs_dirty(midi_obs, audio_obs, &child.effects_dirty),
            ChildBody::Nested {binding} => self.composite_dirty(binding),
            ChildBody::NestedCell {binding, instrument_obs, midi_obs, audio_obs, ..} => instrument_obs.take_dirty()
                | slot_obs_dirty(midi_obs, audio_obs, &child.effects_dirty) | self.composite_dirty(binding)
        }
    }

    /// Whether anything changed anywhere in a (nested) composite, consuming every flag. A dirty nested subtree
    /// is rebuilt wholesale (nested composites are rare); the TOP composite reconciles per child.
    fn composite_dirty(&self, binding: &CompositeBinding) -> bool {
        let mut dirty = binding.children.take_dirty();
        for observation in &binding.pending {
            dirty |= observation.take_dirty();
        }
        for child in &binding.members {
            dirty |= self.child_changed(child);
        }
        dirty
    }

    /// Build one persistent child, dispatching on its kind: a DIRECT instrument becomes an edge-only `SlotCluster`
    /// (reconciled in place), a cell becomes a wholesale cluster, a nested composite recurses. Registers its
    /// output (so a sidechain can target it), then wires it into the sum (the source is withheld while disabled).
    /// `None` if the child has no plugin / composite (silently skipped).
    #[allow(clippy::too_many_arguments)] // threads the reconcile cascade context
    fn build_one_child(&mut self, sum: Rc<RefCell<AudioBusProcessor>>, sum_id: NodeId, pending: &mut Vec<IndexedCollection>, track_sets: &SharedTrackSets,
                       child_uuid: Uuid, choke: Vec<i32>, spec: &CompositeSpec, unit_midi: &[Rc<PluginMidiEffect>], signal: &Rc<dyn Fn()>, invalidate: &Rc<dyn Fn()>)
        -> Option<CompositeChild> {
        let effects_dirty = Rc::new(Cell::new(false));
        let gate = Rc::new(Cell::new(false)); // set from the resolved silent state by the caller each reconcile
        let cell_based = spec.cell_instrument_field != 0;
        let pad = spec.routes_pads().then(|| Rc::new(PadRouter::new(gate.clone(), crate::current_unit_note_bits())));
        let (body, output, output_node) = if cell_based {
            // A CELL hosts ONE instrument plus its own chains at the spec's fixed keys. It is the same edge-only
            // `SlotCluster` as a direct slot, only the instrument and the chain hosts are looked up on the cell.
            let instrument_obs = IndexedCollection::observe(&mut self.graph, Address::of(child_uuid, vec![spec.cell_instrument_field]), 0);
            instrument_obs.take_dirty();
            instrument_obs.set_on_dirty(signal.clone());
            // a composite on a pad would bypass the pad route
            let Some(host) = self.resolve_cell_host(&instrument_obs)
                .filter(|host| !(spec.routes_pads() && matches!(host, CellHost::Composite(..)))) else {
                pending.push(instrument_obs);
                return None;
            };
            let midi_obs = self.observe_chain_opt(child_uuid, spec.cell_midi_field, signal);
            let audio_obs = self.observe_chain_opt(child_uuid, spec.cell_audio_field, signal);
            let midi_uuids = midi_obs.as_ref().map(|obs| obs.sorted()).unwrap_or_default();
            let audio_uuids = audio_obs.as_ref().map(|obs| obs.sorted()).unwrap_or_default();
            let rewire = slot_rewire(&effects_dirty, signal);
            match host {
                CellHost::Instrument(instrument_uuid, device) => {
                    let cluster = self.reconcile_slot_cluster(None, instrument_uuid, device, &midi_uuids, &audio_uuids, track_sets, unit_midi, &choke, &gate, pad.as_ref(), signal, invalidate, &rewire);
                    let (output, output_node) = (cluster.output.clone(), cluster.output_node);
                    (ChildBody::Slot {cluster, device, instrument_obs: Some(instrument_obs), midi_obs, audio_obs}, output, output_node)
                }
                CellHost::Composite(nested_uuid, nested_spec) => {
                    // The cell's OWN midi effects become originals the nested cascade owns. Every nested leaf
                    // folds the parent's unit-level effects first, then these, each as its own replica.
                    let mut midi_pool: BTreeMap<Uuid, Member> = BTreeMap::new();
                    let mut midi_members: Vec<Member> = Vec::new();
                    for midi_uuid in midi_uuids.iter().copied() {
                        if let Some(member) = self.take_or_build_midi_member(&mut midi_pool, midi_uuid, invalidate, &rewire) {
                            midi_members.push(member);
                        }
                    }
                    let mut fold: Vec<Rc<PluginMidiEffect>> = unit_midi.to_vec();
                    for member in &midi_members {
                        self.enabled_midi_effects(member, &mut fold);
                    }
                    let binding = self.build_composite(track_sets, nested_uuid, &nested_spec, signal, invalidate, midi_members, fold);
                    let (audio, edges, output, output_node) = self.wire_cell_audio(&mut BTreeMap::new(), &audio_uuids, binding.sum_buffer.clone(), binding.sum_id, signal, invalidate, &rewire);
                    (ChildBody::NestedCell {binding, instrument_obs, midi_obs, audio_obs, audio, edges}, output, output_node)
                }
            }
        } else {
            let name = self.graph.find_box(&child_uuid)?.name.clone();
            if let Some(nested_spec) = self.composite_for_type(&name) {
                // A nested composite routes its own children internally; the parent only sums its output. It hosts
                // no unit-level midi chain of its own, so it INHERITS the parent's `unit_midi` fold (its leaves
                // warp with the same unit effect); the owned members stay empty (this parent terminates them).
                let binding = self.build_composite(track_sets, child_uuid, &nested_spec, signal, invalidate, Vec::new(), unit_midi.to_vec());
                let (output, output_node) = (binding.sum_buffer.clone(), binding.sum_id);
                (ChildBody::Nested {binding}, output, output_node)
            } else {
                // A direct-instrument slot: the same edge-only per-member cluster as a leaf unit (each member's
                // own `enabled` monitor re-wires THIS slot via `rewire`, so a slot effect toggle is edge-only).
                let device = self.device_for_type(&name).filter(|device| device.kind == DEVICE_KIND_INSTRUMENT)?;
                let midi_obs = self.observe_chain_opt(child_uuid, device.midi_effects_field, signal);
                let audio_obs = self.observe_chain_opt(child_uuid, device.audio_effects_field, signal);
                let midi_uuids = midi_obs.as_ref().map(|obs| obs.sorted()).unwrap_or_default();
                let audio_uuids = audio_obs.as_ref().map(|obs| obs.sorted()).unwrap_or_default();
                let rewire = slot_rewire(&effects_dirty, signal);
                let device = SlotInstrument::Plugin(device);
                let cluster = self.reconcile_slot_cluster(None, child_uuid, device, &midi_uuids, &audio_uuids, track_sets, unit_midi, &choke, &gate, pad.as_ref(), signal, invalidate, &rewire);
                let (output, output_node) = (cluster.output.clone(), cluster.output_node);
                (ChildBody::Slot {cluster, device, instrument_obs: None, midi_obs, audio_obs}, output, output_node)
            }
        };
        // The child's own strip (volume / pan), between its output and the sum. Downstream wiring (the sum
        // edge, the sidechain registration) sees the POST-strip output, like an effect-composite entry.
        let strip = if spec.child_volume_key != 0 || spec.child_pan_key != 0 {
            let mut slot_strip = self.build_slot_strip(child_uuid, spec, &output, output_node);
            if let Some(source) = body.instrument_output() {slot_strip.strip.borrow_mut().set_scope_source(source)}
            self.bind_slot_strip_params(child_uuid, &mut slot_strip, spec, invalidate);
            Some(slot_strip)
        } else {
            None
        };
        let (output, output_node) = match &strip {
            Some(slot_strip) => (slot_strip.output.clone(), slot_strip.strip_id),
            None => (output, output_node)
        };
        self.output_registry.register(Address::of(child_uuid, vec![]), output.clone(), output_node);
        let summed = sync_sum(&sum, &output, output_node, false, self.child_enabled(child_uuid, spec.child_enabled_key));
        self.context.register_edge(output_node, sum_id);
        let enabled_sub = self.subscribe_child_enabled(child_uuid, spec.child_enabled_key, signal);
        // A mute / solo toggle enqueues the owning unit (like `enabled`); the per-child reconcile re-resolves
        // every sibling's silent state (solo is a cross-child fact) and re-chokes.
        let mut gate_subs: Vec<SubscriptionId> = [spec.child_mute_key, spec.child_solo_key, spec.exclude_key].iter()
            .filter_map(|&key| self.subscribe_child_enabled(child_uuid, key, signal)).collect();
        if let Some(route) = &pad {
            let play_key = route.play_key();
            gate_subs.push(self.graph.catchup_and_subscribe(Address::of(child_uuid, vec![spec.cell_key_key]),
                move |value| {
                    if let Some(value) = value.as_int32() { play_key.set(value) }
                }));
        }
        Some(CompositeChild {uuid: child_uuid, choke, body, strip, output, output_node, summed, enabled_sub, effects_dirty, gate, gate_subs, pad})
    }

    /// Build one child's strip: the processor, its inner edge (`source_node -> strip`), and the STATIC volume /
    /// pan monitors, synced straight into the strip's cells (a drag never re-wires; routing it through a
    /// reconcile would rebuild the child on every knob tick).
    fn build_slot_strip(&mut self, child_uuid: Uuid, spec: &CompositeSpec, source: &SharedAudioBuffer, source_node: NodeId) -> SlotStrip {
        let params = Rc::new(StripParams::new());
        let automation = Rc::new(StripAutomation::new());
        let strip = Rc::new(RefCell::new(ChannelStripProcessor::new(params.clone(), automation.clone(), self.sample_rate)));
        strip.borrow_mut().set_audio_source(source.clone());
        let output = strip.borrow().audio_output();
        if spec.cell_instrument_field != 0 {
            let layer_meter = strip.borrow().meter_slot();
            self.broadcasts.register(child_uuid, &[], crate::broadcast::PACKAGE_FLOAT_ARRAY, &layer_meter);
        }
        if spec.routes_pads() {
            let (scope, active) = strip.borrow_mut().enable_scope();
            self.broadcasts.register(child_uuid, &[PAD_SCOPE_KEY], crate::broadcast::PACKAGE_FLOAT_ARRAY, &scope);
            self.broadcasts.attach_producer_active(child_uuid, &[PAD_SCOPE_KEY], crate::broadcast::PACKAGE_FLOAT_ARRAY, active);
        }
        let strip_id = self.context.register_processor(strip.clone());
        self.context.set_label(strip_id, alloc::string::String::from("slot-strip"));
        self.context.set_owner(strip_id, child_uuid);
        self.context.register_edge(source_node, strip_id);
        let mut field_subs: Vec<SubscriptionId> = Vec::new();
        if spec.child_volume_key != 0 {
            let cells = params.clone();
            field_subs.push(self.graph.catchup_and_subscribe(Address::of(child_uuid, vec![spec.child_volume_key]),
                move |value| {
                    if let Some(value) = value.as_float32() { cells.volume_db.set(value) }
                }));
        }
        if spec.child_pan_key != 0 {
            let cells = params.clone();
            field_subs.push(self.graph.catchup_and_subscribe(Address::of(child_uuid, vec![spec.child_pan_key]),
                move |value| {
                    if let Some(value) = value.as_float32() { cells.panning.set(value) }
                }));
        }
        if spec.cell_instrument_field != 0 && spec.child_mute_key != 0 && !spec.routes_pads() {
            let cells = params.clone();
            field_subs.push(self.graph.catchup_and_subscribe(Address::of(child_uuid, vec![spec.child_mute_key]),
                move |value| {
                    if let Some(value) = value.as_bool() { cells.mute.set(value) }
                }));
        }
        SlotStrip {strip, strip_id, params, automation, output, source_node, field_subs, param_subs: Vec::new(), param_collections: Vec::new()}
    }

    /// Bind ONE child strip's volume / pan AUTOMATION + MODULATION (the static cells are kept live by the strip's own field
    /// monitors). The previous observers + curve collections are dropped first — a plain drop would leak their
    /// hub / event / curve observers.
    fn bind_slot_strip_params(&mut self, child_uuid: Uuid, strip: &mut SlotStrip, spec: &CompositeSpec, invalidate: &Rc<dyn Fn()>) {
        *strip.automation.volume.borrow_mut() = None;
        *strip.automation.panning.borrow_mut() = None;
        *strip.automation.mute.borrow_mut() = None;
        for sub in core::mem::take(&mut strip.param_subs) {
            self.graph.unsubscribe(sub);
        }
        for collection in core::mem::take(&mut strip.param_collections) {
            collection.terminate(&mut self.graph);
        }
        if spec.child_volume_key != 0 {
            // `resolve` hands back a UNIT value while the curve covers the position, else the FIELD's stored
            // value with its own kind (already real dB) — map only the unit case.
            let (_, resolver) = self.observe_field_automation(child_uuid, &[spec.child_volume_key], 0,
                &mut strip.param_subs, &mut strip.param_collections, invalidate, map_gain);
            *strip.automation.volume.borrow_mut() = resolver;
        }
        if spec.child_pan_key != 0 {
            let (_, resolver) = self.observe_field_automation(child_uuid, &[spec.child_pan_key], 1,
                &mut strip.param_subs, &mut strip.param_collections, invalidate, map_pan);
            *strip.automation.panning.borrow_mut() = resolver;
        }
        // A CELL (layer) mutes at its strip, static + automated, like an effect-composite entry. A direct slot
        // (Playfield) keeps its note gate and never binds this.
        if spec.cell_instrument_field != 0 && spec.child_mute_key != 0 && !spec.routes_pads() {
            let (handle, resolver) = self.observe_field_automation(child_uuid, &[spec.child_mute_key], 2,
                &mut strip.param_subs, &mut strip.param_collections, invalidate, host_bool);
            strip.params.mute.set(handle.field.get() >= 0.5);
            *strip.automation.mute.borrow_mut() = resolver;
        }
    }

    /// Re-bind every child strip's volume / pan automation across a (nested) composite, on a REAL automation
    /// change (`rebind_automation`): the per-reconcile binds only reach children the reconcile visits, but an
    /// automation attach / detach re-binds the whole cascade like the devices' `for_each_params` walk.
    pub(crate) fn rebind_composite_strips(&mut self, binding: &mut CompositeBinding, invalidate: &Rc<dyn Fn()>) {
        let spec = binding.spec.clone();
        for child in binding.members.iter_mut() {
            if let Some(slot_strip) = child.strip.as_mut() {
                self.bind_slot_strip_params(child.uuid, slot_strip, &spec, invalidate);
            }
            if let ChildBody::Nested {binding: nested} | ChildBody::NestedCell {binding: nested, ..} = &mut child.body {
                self.rebind_composite_strips(nested, invalidate);
            }
        }
    }

    /// Observe one fx-host collection of a child (`field` = the device-declared host key; 0 = none), sorted by
    /// `EFFECT_INDEX_KEY`, with a live dirty signal. `None` for key 0.
    fn observe_chain_opt(&mut self, box_uuid: Uuid, field: u16, signal: &Rc<dyn Fn()>) -> Option<IndexedCollection> {
        if field == 0 {
            return None;
        }
        let observation = IndexedCollection::observe(&mut self.graph, Address::of(box_uuid, vec![field]), EFFECT_INDEX_KEY);
        observation.take_dirty();
        observation.set_on_dirty(signal.clone()); // a live add / remove / reorder of a child effect enqueues the unit
        Some(observation)
    }

    /// Terminate ONE child (a leaver or a rebuilt child): unregister its output, then tear down its body — a SLOT
    /// terminates its cluster + fx observations; a CELL removes its nodes / edges / observations / sidechains and
    /// drops its params; a NESTED recurses. The caller has already removed the child's sum wiring (`detach_child_sum`).
    fn teardown_child(&mut self, child: CompositeChild) {
        if let Some(sub) = child.enabled_sub {
            self.graph.unsubscribe(sub);
        }
        for sub in child.gate_subs {
            self.graph.unsubscribe(sub);
        }
        if let Some(slot_strip) = child.strip {
            self.context.remove_edge(slot_strip.source_node, slot_strip.strip_id);
            self.context.remove_processor(slot_strip.strip_id);
            for sub in slot_strip.field_subs {
                self.graph.unsubscribe(sub);
            }
            for sub in slot_strip.param_subs {
                self.graph.unsubscribe(sub);
            }
            for collection in slot_strip.param_collections {
                collection.terminate(&mut self.graph);
            }
        }
        self.output_registry.remove(&Address::of(child.uuid, vec![]));
        match child.body {
            ChildBody::Slot {cluster, instrument_obs, midi_obs, audio_obs, ..} => {
                if let Some(observation) = instrument_obs { observation.terminate(&mut self.graph); }
                if let Some(observation) = midi_obs { observation.terminate(&mut self.graph); }
                if let Some(observation) = audio_obs { observation.terminate(&mut self.graph); }
                self.teardown_slot_cluster(cluster);
            }
            ChildBody::Nested {binding} => self.teardown_composite(binding),
            ChildBody::NestedCell {binding, instrument_obs, midi_obs, audio_obs, audio, edges} => {
                for (source, target) in &edges {
                    self.context.remove_edge(*source, *target);
                }
                for member in audio { self.terminate_member(member); }
                instrument_obs.terminate(&mut self.graph);
                if let Some(observation) = midi_obs { observation.terminate(&mut self.graph); }
                if let Some(observation) = audio_obs { observation.terminate(&mut self.graph); }
                self.teardown_composite(binding);
            }
        }
    }

    /// Terminate a whole composite (the unit's instrument changed, or the unit is removed): every child (after
    /// detaching its sum edge), the sum node, and the child-collection observation.
    pub(crate) fn teardown_composite(&mut self, binding: CompositeBinding) {
        self.output_registry.remove(&Address::of(binding.composite_uuid, vec![]));
        for child in binding.members {
            self.context.remove_edge(child.output_node, binding.sum_id); // the sum edge (the sum node goes next)
            self.teardown_child(child);
        }
        for member in binding.unit_midi_members { // the owning unit's midi-fx (empty for a nested binding)
            self.terminate_member(member);
        }
        self.context.remove_processor(binding.sum_id);
        for observation in binding.pending {
            observation.terminate(&mut self.graph);
        }
        binding.children.terminate(&mut self.graph);
    }

    /// What a CELL currently hosts (the first member of its instrument host): a registered composite, or a plugin
    /// instrument. `None` for an empty cell or a box that is neither.
    fn resolve_cell_host(&self, instrument_obs: &IndexedCollection) -> Option<CellHost> {
        let hosted_uuid = instrument_obs.sorted().first().copied()?;
        let name = self.graph.find_box(&hosted_uuid)?.name.clone();
        if let Some(nested_spec) = self.composite_for_type(&name) {
            return Some(CellHost::Composite(hosted_uuid, nested_spec));
        }
        if name == MIDI_OUT_BOX_TYPE {
            return Some(CellHost::Instrument(hosted_uuid, SlotInstrument::MidiOut));
        }
        self.device_for_type(&name).filter(|device| device.kind == DEVICE_KIND_INSTRUMENT)
            .map(|device| CellHost::Instrument(hosted_uuid, SlotInstrument::Plugin(device)))
    }

    /// Wire a cell's audio chain over `source` (a nested composite's sum), pooling survivors: source -> fx0 ->
    /// fx1 -> ... A disabled effect stays owned but is left out. Returns the members, the edges and the output.
    #[allow(clippy::too_many_arguments)] // threads the reconcile cascade context
    fn wire_cell_audio(&mut self, pool: &mut BTreeMap<Uuid, Member>, audio_uuids: &[Uuid], source: SharedAudioBuffer, source_node: NodeId,
                       signal: &Rc<dyn Fn()>, invalidate: &Rc<dyn Fn()>, rewire: &Rc<dyn Fn()>)
        -> (Vec<Member>, Vec<(NodeId, NodeId)>, SharedAudioBuffer, NodeId) {
        let mut members: Vec<Member> = Vec::new();
        for uuid in audio_uuids.iter().copied() {
            if let Some(member) = self.take_or_build_audio_member(pool, uuid, signal, invalidate, rewire) {
                members.push(member);
            }
        }
        for (_, leaver) in core::mem::take(pool) {
            self.terminate_member(leaver);
        }
        let mut edges: Vec<(NodeId, NodeId)> = Vec::new();
        let (mut output, mut output_node) = (source, source_node);
        for member in &members {
            if !self.device_enabled(member.uuid) {
                continue;
            }
            match &member.proc {
                crate::audio_unit::ProcHandle::Audio(node) => node.borrow_mut().set_audio_source(output.clone()),
                crate::audio_unit::ProcHandle::EffectComposite(effect_binding) => effect_binding.set_audio_source(output.clone()),
                crate::audio_unit::ProcHandle::FxBundler(bundler) => bundler.set_audio_source(output.clone()),
                crate::audio_unit::ProcHandle::Sink(sink) => sink.proc.borrow_mut().set_audio_source(output.clone()),
                _ => {}
            }
            let node_id = member.node_id.expect("member.node_id");
            let entry_node = member.input_node.unwrap_or(node_id);
            self.context.register_edge(output_node, entry_node);
            edges.push((output_node, entry_node));
            output = member.output.clone().expect("member.output");
            output_node = node_id;
        }
        (members, edges, output, output_node)
    }
}
