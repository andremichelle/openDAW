use alloc::collections::BTreeMap;
use alloc::rc::Rc;
use alloc::vec;
use alloc::vec::Vec;
use core::cell::{Cell, RefCell};
use bindings::indexed_collection::IndexedCollection;
use bindings::value_collection::ValueCollection;
use boxgraph::address::{Address, Uuid};
use boxgraph::subscription::SubscriptionId;
use engine_env::audio_buffer::{shared_audio_buffer, SharedAudioBuffer};
use engine_env::audio_bus_processor::AudioBusProcessor;
use engine_env::audio_generator::AudioGenerator;
use engine_env::audio_input::AudioInput;
use engine_env::channel_strip::StripAutomation;
use engine_env::composite_mix::{DistributorMode, DistributorProcessor, DryWetMixProcessor, DryWetParams};
use engine_env::engine_context::NodeId;
use math::value_mapping::Decibel;
use crate::param_automation::ParamHandle;
use crate::audio_unit::{host_float, visit_member_params, visit_member_sidechains, visit_member_sinks, DeviceParams, Member, ProcHandle, SidechainBinding, SinkBinding};
use crate::effect_composite::entry_rewire;
use crate::{Engine, EFFECT_INDEX_KEY};

// WASM CONTRACT: the box name and field keys of AudioFxBundlerBox (forge-boxes schema/devices/fx-bundler).
pub(crate) const AUDIO_FX_BUNDLER_BOX_TYPE: &str = "AudioFxBundlerBox";
const CHAIN_FIELD: u16 = 10;
const INPUT_TAP_FIELD: u16 = 13;
const DRY_KEY: u16 = 14;
const WET_KEY: u16 = 15;
// WASM CONTRACT: both bundlers hold their macros in key 12, FxBundlerMacroBox keeps its value in key 5
const MACROS_FIELD: u16 = 12;
const MACRO_VALUE_KEY: u16 = 5;

// the automated or modulated macro values of one bundler, resolved every quantum so their knobs move
#[derive(Default)]
pub(crate) struct MacroKnobs {
    subs: Vec<SubscriptionId>,
    collections: Vec<ValueCollection>,
    handles: Vec<Rc<ParamHandle>>
}

// WASM CONTRACT: the adapter creates `dry` and `wet` with `ValueMapping.DefaultDecibel`.
const GAIN: Decibel = Decibel::default_volume();

// one chain member: distributor -> chain -> wet sum -> mix, the nodes persist across chain edits
pub(crate) struct FxBundlerBinding {
    uuid: Uuid,
    chain: IndexedCollection,
    audio: Vec<Member>,
    distributor: Rc<RefCell<DistributorProcessor>>,
    pub(crate) distributor_id: NodeId,
    wet_sum: Rc<RefCell<AudioBusProcessor>>,
    wet_sum_id: NodeId,
    pub(crate) mix_id: NodeId,
    pub(crate) mix_output: SharedAudioBuffer,
    #[cfg_attr(not(test), allow(dead_code))]
    mix: Rc<DryWetParams>,
    mix_automation: Rc<StripAutomation>,
    mix_subs: Vec<SubscriptionId>,
    mix_collections: Vec<ValueCollection>,
    mix_field_subs: Vec<SubscriptionId>,
    edges: Vec<(NodeId, NodeId)>,
    wet_source: Option<SharedAudioBuffer>,
    effects_dirty: Rc<Cell<bool>>,
    tail_edges: Vec<(NodeId, NodeId)>,
    macros: MacroKnobs
}

impl FxBundlerBinding {
    // the distributor owns the copy the chain and the dry path read
    pub(crate) fn set_audio_source(&self, source: SharedAudioBuffer) {
        self.distributor.borrow_mut().set_audio_source(source);
    }

    pub(crate) fn for_each_params(&mut self, visit: &mut dyn FnMut(&mut DeviceParams)) {
        for member in &mut self.audio { visit_member_params(member, visit); }
    }

    pub(crate) fn for_each_member(&mut self, visit: &mut dyn FnMut(&mut Member)) {
        for member in &mut self.audio { visit(member); }
    }

    pub(crate) fn for_each_sidechain(&mut self, visit: &mut dyn FnMut(&mut SidechainBinding)) {
        for member in &mut self.audio { visit_member_sidechains(member, visit); }
    }

    pub(crate) fn for_each_sink(&mut self, visit: &mut dyn FnMut(&mut SinkBinding)) {
        for member in &mut self.audio { visit_member_sinks(member, visit); }
    }

    pub(crate) fn refresh_params_at(&self, position: f64) {
        for member in &self.audio { crate::audio_unit::params::refresh_member(member, position); }
    }

    #[cfg(test)]
    pub(crate) fn chain_len(&self) -> usize {self.audio.len()}

    #[cfg(test)]
    pub(crate) fn wired_count(&self) -> usize {self.edges.len()}

    #[cfg(test)]
    pub(crate) fn mix_db(&self) -> (f32, f32) {(self.mix.dry_db.get(), self.mix.wet_db.get())}

    #[cfg(test)]
    pub(crate) fn mix_automated(&self) -> bool {self.mix_automation.volume.borrow().is_some() || self.mix_automation.panning.borrow().is_some()}

    #[cfg(test)]
    pub(crate) fn nested(&self, uuid: Uuid) -> Option<&FxBundlerBinding> {
        self.audio.iter().find(|member| member.uuid == uuid).and_then(|member| match &member.proc {
            ProcHandle::FxBundler(binding) => Some(&**binding),
            _ => None
        })
    }
}

impl Engine {
    pub(crate) fn build_fx_bundler(&mut self, uuid: Uuid, signal: &Rc<dyn Fn()>, invalidate: &Rc<dyn Fn()>,
                                   rewire: &Rc<dyn Fn()>) -> FxBundlerBinding {
        let chain = IndexedCollection::observe(&mut self.graph, Address::of(uuid, vec![CHAIN_FIELD]), EFFECT_INDEX_KEY);
        chain.take_dirty();
        // a plain `signal` would only enqueue the unit, whose own collections are unchanged
        chain.set_on_dirty(rewire.clone());
        let distributor = Rc::new(RefCell::new(DistributorProcessor::new(DistributorMode::Broadcast, self.sample_rate)));
        let tap = distributor.borrow().tap();
        let distributor_id = self.context.register_processor(distributor.clone());
        self.context.set_label(distributor_id, alloc::string::String::from("fx-bundler-input"));
        self.context.set_owner(distributor_id, uuid);
        let wet_sum = Rc::new(RefCell::new(AudioBusProcessor::new(shared_audio_buffer())));
        let wet_buffer = wet_sum.borrow().audio_output();
        let wet_sum_id = self.context.register_processor(wet_sum.clone());
        self.context.set_label(wet_sum_id, alloc::string::String::from("fx-bundler-chain"));
        self.context.set_owner(wet_sum_id, uuid);
        let mix = Rc::new(DryWetParams::new());
        mix.bypass.set(false);
        let mix_automation = Rc::new(StripAutomation::new());
        let mix_node = Rc::new(RefCell::new(DryWetMixProcessor::new(mix.clone(), mix_automation.clone(),
            tap.clone(), wet_buffer, self.sample_rate)));
        let mix_output = mix_node.borrow().audio_output();
        let mix_id = self.context.register_processor(mix_node.clone());
        self.context.set_label(mix_id, alloc::string::String::from("fx-bundler-mix"));
        self.context.set_owner(mix_id, uuid);
        mix_node.borrow_mut().set_junction_nodes(distributor_id, wet_sum_id);
        let meter_slot = mix_node.borrow().meter_slot();
        self.broadcasts.register(uuid, &[], crate::broadcast::PACKAGE_FLOAT_ARRAY, &meter_slot);
        self.context.register_edge(distributor_id, mix_id);
        self.context.register_edge(wet_sum_id, mix_id);
        let tail_edges = vec![(distributor_id, mix_id), (wet_sum_id, mix_id)];
        self.output_registry.register(Address::of(uuid, vec![INPUT_TAP_FIELD]), tap, distributor_id);
        self.output_registry.register(Address::of(uuid, vec![]), mix_output.clone(), mix_id);
        let dry = mix.clone();
        let wet = mix.clone();
        let mix_field_subs = vec![
            self.graph.catchup_and_subscribe(Address::of(uuid, vec![DRY_KEY]), move |value| {
                if let Some(value) = value.as_float32() { dry.dry_db.set(value) }
            }),
            self.graph.catchup_and_subscribe(Address::of(uuid, vec![WET_KEY]), move |value| {
                if let Some(value) = value.as_float32() { wet.wet_db.set(value) }
            })
        ];
        let effects_dirty = Rc::new(Cell::new(false));
        let uuids = chain.sorted();
        let mut pool: BTreeMap<Uuid, Member> = BTreeMap::new();
        let audio = self.build_chain_members(&mut pool, &uuids, signal, invalidate, &entry_rewire(&effects_dirty, rewire));
        let mut binding = FxBundlerBinding {
            uuid, chain, audio, distributor, distributor_id, wet_sum, wet_sum_id, mix_id, mix_output, mix,
            mix_automation, mix_subs: Vec::new(), mix_collections: Vec::new(), mix_field_subs, edges: Vec::new(),
            wet_source: None, effects_dirty, tail_edges, macros: MacroKnobs::default()
        };
        self.wire_fx_bundler(&mut binding);
        self.bind_fx_bundler_mix(&mut binding, invalidate);
        binding
    }

    pub(crate) fn reconcile_fx_bundler(&mut self, binding: &mut FxBundlerBinding, signal: &Rc<dyn Fn()>,
                                       invalidate: &Rc<dyn Fn()>, rewire: &Rc<dyn Fn()>) {
        let dirty = binding.chain.take_dirty() | binding.effects_dirty.replace(false) | self.relinking;
        if !dirty {
            return;
        }
        let uuids = binding.chain.sorted();
        self.unwire_fx_bundler(binding);
        let mut pool: BTreeMap<Uuid, Member> = binding.audio.drain(..).map(|member| (member.uuid, member)).collect();
        binding.audio = self.build_chain_members(&mut pool, &uuids, signal, invalidate,
            &entry_rewire(&binding.effects_dirty, rewire));
        for (_, stale) in pool {
            self.terminate_member(stale);
        }
        self.wire_fx_bundler(binding);
    }

    // a disabled member is skipped, an empty chain feeds the wet sum the input copy
    fn wire_fx_bundler(&mut self, binding: &mut FxBundlerBinding) {
        let mut output = binding.distributor.borrow().branch(0);
        let mut output_node = binding.distributor_id;
        for member in &binding.audio {
            if !self.device_enabled(member.uuid) {
                continue;
            }
            match &member.proc {
                ProcHandle::Audio(node) => node.borrow_mut().set_audio_source(output.clone()),
                ProcHandle::EffectComposite(nested) => nested.set_audio_source(output.clone()),
                ProcHandle::FxBundler(nested) => nested.set_audio_source(output.clone()),
                ProcHandle::Sink(sink) => sink.proc.borrow_mut().set_audio_source(output.clone()),
                _ => continue
            }
            let node_id = member.node_id.expect("member.node_id");
            let entry_node = member.input_node.unwrap_or(node_id);
            self.context.register_edge(output_node, entry_node);
            binding.edges.push((output_node, entry_node));
            output = member.output.clone().expect("member.output");
            output_node = node_id;
        }
        self.context.register_edge(output_node, binding.wet_sum_id);
        binding.edges.push((output_node, binding.wet_sum_id));
        binding.wet_sum.borrow_mut().add_audio_source(output.clone(), output_node);
        binding.wet_source = Some(output);
    }

    fn unwire_fx_bundler(&mut self, binding: &mut FxBundlerBinding) {
        for (source, target) in core::mem::take(&mut binding.edges) {
            self.context.remove_edge(source, target);
        }
        if let Some(source) = binding.wet_source.take() {
            binding.wet_sum.borrow_mut().remove_audio_source(&source);
        }
    }

    // the mix node reads dry in `volume` and wet in `panning`, the static values are kept live by `mix_field_subs`
    fn bind_fx_bundler_mix(&mut self, binding: &mut FxBundlerBinding, invalidate: &Rc<dyn Fn()>) {
        *binding.mix_automation.volume.borrow_mut() = None;
        *binding.mix_automation.panning.borrow_mut() = None;
        for sub in core::mem::take(&mut binding.mix_subs) {
            self.graph.unsubscribe(sub);
        }
        for collection in core::mem::take(&mut binding.mix_collections) {
            collection.terminate(&mut self.graph);
        }
        let map = |value: f32, kind: u32, modulation: f32| host_float(value, kind, modulation, &GAIN);
        let (_, dry) = self.observe_field_automation(binding.uuid, &[DRY_KEY], 0, &mut binding.mix_subs,
            &mut binding.mix_collections, invalidate, map);
        let (_, wet) = self.observe_field_automation(binding.uuid, &[WET_KEY], 1, &mut binding.mix_subs,
            &mut binding.mix_collections, invalidate, map);
        *binding.mix_automation.volume.borrow_mut() = dry;
        *binding.mix_automation.panning.borrow_mut() = wet;
        self.bind_macro_knobs(binding.uuid, &mut binding.macros, invalidate);
    }

    pub(crate) fn bind_macro_knobs(&mut self, bundler: Uuid, knobs: &mut MacroKnobs, invalidate: &Rc<dyn Fn()>) {
        self.release_macro_knobs(knobs);
        let macros_invalidate = invalidate.clone();
        knobs.subs.push(self.graph.subscribe_pointer_hub(Address::of(bundler, vec![MACROS_FIELD]),
            alloc::boxed::Box::new(move |_graph, _event| macros_invalidate())));
        let macros: Vec<Uuid> = self.graph.incoming(&Address::of(bundler, vec![MACROS_FIELD])).iter()
            .map(|source| source.uuid).collect();
        for uuid in macros {
            let (handle, subs, collections, _armed) = self.observe_param(uuid, &[MACRO_VALUE_KEY], 0, invalidate);
            knobs.subs.extend(subs);
            knobs.collections.extend(collections);
            if handle.track.is_some() || handle.modulation.is_some() {
                let handle = Rc::new(handle);
                self.macro_knobs.borrow_mut().push(Rc::downgrade(&handle));
                knobs.handles.push(handle);
            }
        }
    }

    pub(crate) fn release_macro_knobs(&mut self, knobs: &mut MacroKnobs) {
        knobs.handles.clear();
        for sub in core::mem::take(&mut knobs.subs) {
            self.graph.unsubscribe(sub);
        }
        for collection in core::mem::take(&mut knobs.collections) {
            collection.terminate(&mut self.graph);
        }
    }

    pub(crate) fn rebind_fx_bundler_params(&mut self, binding: &mut FxBundlerBinding, invalidate: &Rc<dyn Fn()>) {
        self.bind_fx_bundler_mix(binding, invalidate);
    }

    pub(crate) fn teardown_fx_bundler(&mut self, mut binding: FxBundlerBinding) {
        self.unwire_fx_bundler(&mut binding);
        for member in core::mem::take(&mut binding.audio) {
            self.terminate_member(member);
        }
        for (source, target) in core::mem::take(&mut binding.tail_edges) {
            self.context.remove_edge(source, target);
        }
        self.output_registry.remove(&Address::of(binding.uuid, vec![]));
        self.output_registry.remove(&Address::of(binding.uuid, vec![INPUT_TAP_FIELD]));
        for sub in core::mem::take(&mut binding.mix_subs) {
            self.graph.unsubscribe(sub);
        }
        for collection in core::mem::take(&mut binding.mix_collections) {
            collection.terminate(&mut self.graph);
        }
        for sub in core::mem::take(&mut binding.mix_field_subs) {
            self.graph.unsubscribe(sub);
        }
        self.release_macro_knobs(&mut binding.macros);
        self.context.remove_processor(binding.mix_id);
        self.context.remove_processor(binding.wet_sum_id);
        self.context.remove_processor(binding.distributor_id);
        binding.chain.terminate(&mut self.graph);
    }

    pub(crate) fn take_or_build_fx_bundler(&mut self, pool: &mut BTreeMap<Uuid, Member>, uuid: Uuid,
                                           signal: &Rc<dyn Fn()>, invalidate: &Rc<dyn Fn()>,
                                           rewire: &Rc<dyn Fn()>) -> Member {
        if let Some(existing) = pool.remove(&uuid) {
            if matches!(existing.proc, ProcHandle::FxBundler(_)) {
                let Member {uuid, mut proc, node_id, input_node, output, params, sidechain, enabled_sub} = existing;
                if let ProcHandle::FxBundler(binding) = &mut proc {
                    self.reconcile_fx_bundler(binding, signal, invalidate, rewire);
                }
                return Member {uuid, proc, node_id, input_node, output, params, sidechain, enabled_sub};
            }
            self.terminate_member(existing); // the box type changed under this uuid
        }
        let binding = self.build_fx_bundler(uuid, signal, invalidate, rewire);
        let (distributor_id, mix_id, output) = (binding.distributor_id, binding.mix_id, binding.mix_output.clone());
        let enabled_sub = self.subscribe_enabled(uuid, rewire);
        Member {
            uuid,
            proc: ProcHandle::FxBundler(alloc::boxed::Box::new(binding)),
            node_id: Some(mix_id),
            input_node: Some(distributor_id),
            output: Some(output),
            params: None,
            sidechain: None,
            enabled_sub
        }
    }
}

// WASM CONTRACT: the box name and chain field key of MidiFxBundlerBox (forge-boxes schema/devices/fx-bundler).
pub(crate) const MIDI_FX_BUNDLER_BOX_TYPE: &str = "MidiFxBundlerBox";
const MIDI_CHAIN_FIELD: u16 = 10;

// MIDI effects are pull links, not nodes: the enabled members fold into the pull chain at the bundler's position
pub(crate) struct MidiFxBundlerBinding {
    uuid: Uuid,
    chain: IndexedCollection,
    midi: Vec<Member>,
    macros: MacroKnobs
}

impl MidiFxBundlerBinding {
    pub(crate) fn for_each_member(&mut self, visit: &mut dyn FnMut(&mut Member)) {
        for member in &mut self.midi { visit(member); }
    }

    pub(crate) fn for_each_params(&mut self, visit: &mut dyn FnMut(&mut DeviceParams)) {
        for member in &mut self.midi { visit_member_params(member, visit); }
    }

    pub(crate) fn refresh_params_at(&self, position: f64) {
        for member in &self.midi { crate::audio_unit::params::refresh_member(member, position); }
    }

}

impl Engine {
    // every MIDI chain builds its members here, so a bundler may sit in any MIDI chain
    pub(crate) fn take_or_build_midi_member(&mut self, pool: &mut BTreeMap<Uuid, Member>, uuid: Uuid,
                                            invalidate: &Rc<dyn Fn()>, rewire: &Rc<dyn Fn()>) -> Option<Member> {
        let name = self.graph.find_box(&uuid)?.name.clone();
        if name == MIDI_FX_BUNDLER_BOX_TYPE {
            return Some(self.take_or_build_midi_fx_bundler(pool, uuid, invalidate, rewire));
        }
        let device = self.device_for_type(&name)?;
        if device.kind != abi::DEVICE_KIND_MIDI_EFFECT {
            return None;
        }
        Some(self.take_or_build_midi(pool, uuid, device, invalidate, rewire))
    }

    fn take_or_build_midi_fx_bundler(&mut self, pool: &mut BTreeMap<Uuid, Member>, uuid: Uuid,
                                     invalidate: &Rc<dyn Fn()>, rewire: &Rc<dyn Fn()>) -> Member {
        if let Some(existing) = pool.remove(&uuid) {
            if matches!(existing.proc, ProcHandle::MidiFxBundler(_)) {
                let Member {uuid, mut proc, node_id, input_node, output, params, sidechain, enabled_sub} = existing;
                if let ProcHandle::MidiFxBundler(binding) = &mut proc {
                    self.reconcile_midi_fx_bundler(binding, invalidate, rewire);
                }
                return Member {uuid, proc, node_id, input_node, output, params, sidechain, enabled_sub};
            }
            self.terminate_member(existing); // the box type changed under this uuid
        }
        let chain = IndexedCollection::observe(&mut self.graph, Address::of(uuid, vec![MIDI_CHAIN_FIELD]), EFFECT_INDEX_KEY);
        chain.take_dirty();
        chain.set_on_dirty(rewire.clone());
        let mut binding = MidiFxBundlerBinding {uuid, chain, midi: Vec::new(), macros: MacroKnobs::default()};
        self.reconcile_midi_fx_bundler(&mut binding, invalidate, rewire);
        self.bind_macro_knobs(uuid, &mut binding.macros, invalidate);
        let enabled_sub = self.subscribe_enabled(uuid, rewire);
        Member {
            uuid,
            proc: ProcHandle::MidiFxBundler(alloc::boxed::Box::new(binding)),
            node_id: None,
            input_node: None,
            output: None,
            params: None,
            sidechain: None,
            enabled_sub
        }
    }

    // runs on every pass through the owning chain, so an edit inside a nested bundler is reconciled too
    fn reconcile_midi_fx_bundler(&mut self, binding: &mut MidiFxBundlerBinding, invalidate: &Rc<dyn Fn()>,
                                 rewire: &Rc<dyn Fn()>) {
        binding.chain.take_dirty();
        let mut pool: BTreeMap<Uuid, Member> = binding.midi.drain(..).map(|member| (member.uuid, member)).collect();
        let uuids = binding.chain.sorted();
        binding.midi = uuids.into_iter()
            .filter_map(|uuid| self.take_or_build_midi_member(&mut pool, uuid, invalidate, rewire))
            .collect();
        for (_, stale) in pool {
            self.terminate_member(stale);
        }
    }

    // a disabled member or bundler contributes nothing
    pub(crate) fn enabled_midi_effects(&self, member: &Member, out: &mut Vec<Rc<crate::plugin_midi_effect::PluginMidiEffect>>) {
        if !self.device_enabled(member.uuid) {
            return;
        }
        match &member.proc {
            ProcHandle::Midi(effect) => out.push(effect.clone()),
            ProcHandle::MidiFxBundler(binding) => for inner in &binding.midi { self.enabled_midi_effects(inner, out); },
            _ => {}
        }
    }

    pub(crate) fn rebind_midi_fx_bundler_params(&mut self, binding: &mut MidiFxBundlerBinding, invalidate: &Rc<dyn Fn()>) {
        self.bind_macro_knobs(binding.uuid, &mut binding.macros, invalidate);
    }

    pub(crate) fn teardown_midi_fx_bundler(&mut self, mut binding: MidiFxBundlerBinding) {
        self.release_macro_knobs(&mut binding.macros);
        for member in core::mem::take(&mut binding.midi) {
            self.terminate_member(member);
        }
        binding.chain.terminate(&mut self.graph);
    }
}
