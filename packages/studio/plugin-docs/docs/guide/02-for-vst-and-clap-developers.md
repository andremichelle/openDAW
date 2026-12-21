---
title: For VST and CLAP Developers
group: Guide
order: 2
---

# For VST and CLAP Developers

An odPlug works like the plugins you know: a processor that renders blocks of audio on the audio thread, parameters
the host automates, note events with sample offsets, transport information per block, and an editor that is separate
from the processor. This page maps every concept to its counterpart in VST3 and CLAP. The pages after it explain each
part in detail.

## The three differences that matter

1. **The host owns the state.** There is no `getState` and `setState`, no chunk. A plugin declares its data in
   schema.json: every parameter and every other value is a field of a box that openDAW stores in the project. Saving,
   loading, presets, undo, copy and paste work on those boxes without the plugin. A newer version of a plugin upgrades
   old data with a migration instead of parsing old chunks.
2. **The editor and the processor never share memory.** Like VST3's split into controller and processor, but
   stricter. The editor changes fields, the DSP observes them. The DSP sends values back through broadcast slots that
   the editor reads. Nothing else crosses.
3. **Parameters arrive as callbacks.** Instead of reading a parameter change queue inside `process`, the plugin
   implements `parameter_changed`. The render template splits the block at every change and calls it at the right
   sample, so the result is the same as a sample accurate queue.

## Concepts

| openDAW | VST3 | CLAP |
|---|---|---|
| `.odplug` file | `.vst3` bundle | `.clap` file |
| plugin.json `id` | class ID | `clap_plugin_descriptor.id` |
| plugin.json `kind` | `kVstAudioEffectClass` and its subcategories | `features`: `instrument`, `audio-effect`, `note-effect` |
| schema.json | the parameter list plus the state format | `clap_plugin_params` plus `clap_plugin_state` |
| the DSP module (Rust to WebAssembly) | `IAudioProcessor` and `IComponent` | `clap_plugin` and its process call |
| the editor module (TypeScript) | `IEditController` and `IPlugView` | `clap_plugin_gui` |
| the device box in the project | the stored chunk | the saved state stream |
| migration (migrate.js) | version handling in `setState` | version handling in `state.load` |

## The processor

| openDAW | VST3 | CLAP |
|---|---|---|
| `abi::export_audio_effect!(Effect)` | the class entry in `GetPluginFactory` | `clap_entry` and the plugin factory |
| a type implementing `AudioEffect`, `Instrument` or `MidiEffect` | the processor class | the `clap_plugin` callbacks |
| `type State`, the state struct | member variables of the processor | `plugin_data` |
| `init(state, sample_rate)` | `initialize`, `setupProcessing`, `setActive(true)` | `init`, `activate` |
| `process(desc_ptr)` with [`render_effect`](/rust/abi/fn.render_effect.html) or [`render_instrument`](/rust/abi/fn.render_instrument.html) | `process(ProcessData&)` | `process(clap_process)` |
| `process_audio(state, output, block)` | your loop over `numSamples` | your loop over `frames_count` |
| `reset(state)` on transport stop | `setProcessing(false)`, flushing tails | `reset` |
| `terminate(state)` | `terminate` | `destroy` |
| [`set_latency`](/rust/abi/fn.set_latency.html)`(frames)` | `getLatencySamples` with `kLatencyChanged` | `clap_plugin_latency` with `latency.changed` |
| [`bind_sidechain`](/rust/abi/fn.bind_sidechain.html) and [`resolve_input`](/rust/abi/fn.resolve_input.html) | an auxiliary input bus | a second audio input port |
| workers ([Workers](./09-workers.md)) | your own background threads | `clap_plugin_thread_pool` or your own threads |

The audio thread rules are the ones you know: no allocation, no locks, bounded work, every output sample written.
openDAW renders 128 frames per call. A module has no heap at all, every buffer lives in the state, sized in
`state_size`.

## Parameters

| openDAW | VST3 | CLAP |
|---|---|---|
| a schema.json field with the parameter pointer rules | `parameters.addParameter` | `clap_param_info` |
| the field key path, `[10]` | `ParamID` | `clap_id` |
| [`bind_parameter`](/rust/abi/fn.bind_parameter.html)`(&[10])` in `init` | (the ID is known in advance) | (the id is known in advance) |
| `parameter_changed(state, id, value)` | reading `IParameterChanges` in `process` | `CLAP_EVENT_PARAM_VALUE` in the input events |
| `ParamValue::Unit`, a 0 to 1 value | the normalized value | (CLAP sends plain values) |
| [`float_value`](/rust/abi/fn.float_value.html)`(value, &mapping)` | `normalizedParamToPlain` | the plain value |
| modulation, folded in by the resolvers | (no equivalent) | `CLAP_EVENT_PARAM_MOD` |
| constraints, `unit` and labels in schema.json | `ParameterInfo` range, units, step count | `min_value`, `max_value`, `CLAP_PARAM_IS_STEPPED` |

openDAW handles automation, modulation, MIDI learn and macro mapping of every parameter. The plugin only receives the
resulting values. While a parameter is automated, the template refreshes it every 10 pulses, at
the exact sample.

## Events and transport

| openDAW | VST3 | CLAP |
|---|---|---|
| [`EventRecord`](/rust/abi/struct.EventRecord.html) | `Event` | `clap_event_note` |
| `EVENT_NOTE_ON`, `EVENT_NOTE_OFF` | `kNoteOnEvent`, `kNoteOffEvent` | `CLAP_EVENT_NOTE_ON`, `CLAP_EVENT_NOTE_OFF` |
| `EventRecord.offset` | `sampleOffset` | `header.time` |
| `EventRecord.id` | `noteId` | `note_id` |
| `handle_event(state, event)` in an [`Instrument`](/rust/abi/trait.Instrument.html) | reading `IEventList` | reading `in_events` |
| a [`MidiEffect`](/rust/abi/trait.MidiEffect.html) | (no equivalent) | a note effect |
| [`Block`](/rust/abi/struct.Block.html) | `ProcessContext` | `clap_event_transport` |
| `block.bpm` | `tempo` | `tempo` |
| `block.p0`, `block.p1` in pulses, 960 per quarter note | `projectTimeMusic` in quarter notes | `song_pos_beats` |
| `PLAYING`, `TRANSPORTING` flags | `kPlaying` | `CLAP_TRANSPORT_IS_PLAYING` |
| `DISCONTINUOUS` flag | a jump in `projectTimeSamples` | a jump in `song_pos_beats` |
| [`loop_area`](/rust/abi/fn.loop_area.html)`()` | `cycleStartMusic`, `cycleEndMusic` | `loop_start_beats`, `loop_end_beats` |
| [`bar_at`](/rust/abi/fn.bar_at.html)`(pulse)` | `barPositionMusic`, time signature | `bar_start`, `tsig_num`, `tsig_denom` |

Time in openDAW is musical first. A position is in pulses (960 per quarter note) and `dsp::ppqn` converts between
pulses, seconds and samples.

## The editor

| openDAW | VST3 | CLAP |
|---|---|---|
| the editor module's default export | `createView` | `gui.create` |
| `context.parameters.number("gain")` | `getParamNormalized`, `setParamNormalized` | (the GUI talks to your own plugin code) |
| `context.edit(() => ...)`, one undo step | `beginEdit`, `performEdit`, `endEdit` | `CLAP_EVENT_PARAM_GESTURE_BEGIN`, `_END` |
| `DefaultFactory` knobs, sliders and switches | VSTGUI controls | (your own toolkit) |
| broadcast slots, [`bind_broadcast`](/rust/abi/fn.bind_broadcast.html) and `context.project.floats` | `IMessage` from processor to controller | your own lock free queue |
| fields the DSP observes with [`observe_field`](/rust/abi/fn.observe_field.html) | `IMessage` from controller to processor | your own lock free queue |

The editor is TypeScript and HTML, drawn inside openDAW's device panel. The host draws the header, menu and frame,
the editor fills the controls area. See [The Editor](./10-editor.md).

## Where to go next

1. [Getting Started](./03-getting-started.md) builds and installs the template plugin.
2. [schema.json](./05-schema-json.md) declares the parameters and the data.
3. [The DSP](./06-dsp.md) writes the processor.
4. [The Editor](./10-editor.md) writes the controls.
