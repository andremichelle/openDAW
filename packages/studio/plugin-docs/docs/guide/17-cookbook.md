---
title: Cookbook
group: Guide
order: 17
---

# Cookbook

Every stock device of openDAW is a plugin in the same format, in
[crates/stock-devices](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices) of the openDAW
repository. Each folder holds `plugin.json`, `schema.json`, `src/lib.rs` and `editor/`. Pick the one closest to what you
build and read it next to these pages.

Stock plugins keep their historic box type names (`FoldDeviceBox`) and a few use host features that only stock
plugins have (`context.ui.libraryMenu`). Everything else they use is open to every plugin.

## By what you build

| You build | Read |
|---|---|
| a simple audio effect with knobs | [device-fold](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-fold), [device-waveshaper](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-waveshaper) |
| an effect with a display drawn from the DSP | [device-compressor](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-compressor), [device-maximizer](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-maximizer), [device-tuner](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-tuner) |
| an effect with a sidechain input | [device-compressor](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-compressor), [device-gate](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-gate), [device-vocoder](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-vocoder) |
| an effect that loads a sample and computes in a worker | [device-convolver](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-convolver) with [convolver-worker](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/convolver-worker) |
| a synthesizer | [device-vaporisateur](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-vaporisateur), [device-neon](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-neon), [device-tubular](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-tubular) |
| a sample player | [device-nano](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-nano) |
| a multi-zone sampler with its own boxes, soundfont import and script module | [device-sampler](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-sampler) |
| a soundfont player | [device-soundfont](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-soundfont) |
| a drum voice whose editor computes in a worker | [device-opendrum-kick](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-opendrum-kick) |
| a MIDI effect | [device-velocity](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-velocity), [device-pitch](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-pitch), [device-note-filter](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-note-filter) |
| a sequencer with grooves, own boxes and shortcuts | [device-euclid](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-euclid) |
| a MIDI effect that follows the chord track | [device-arpeggio](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-arpeggio), [device-scale-matrix](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-scale-matrix) |
| a migration of older boxes | [device-delay](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-delay), [device-revamp](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-revamp), [device-tidal](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-tidal) |
| a script module | [device-tidal](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-tidal), [device-euclid](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-euclid), [device-sampler](https://github.com/andremichelle/openDAW/tree/main/crates/stock-devices/device-sampler) |

## Recipes

### A parameter with a stepped choice

schema.json, an integer with names:

```json
"11": {
    "type": "int32", "name": "mode",
    "pointerRules": {"accepts": ["Modulation", "Automation", "MIDIControl", "MacroMapping"], "mandatory": false},
    "value": 0, "constraints": {"min": 0, "max": 2}, "unit": "",
    "parameter": {"labels": ["Soft", "Hard", "Fold"]}
}
```

The editor, as a row of buttons:

```tsx
const mode = context.parameters.number("mode")
factory.radioGroup(mode, [
    {value: 0, label: "Soft"}, {value: 1, label: "Hard"}, {value: 2, label: "Fold"}
])
```

The DSP reads it with `abi::int_value` and the field's mapping.

### A switch

```json
"12": {"type": "boolean", "name": "bypassLow", "value": false,
    "pointerRules": {"accepts": ["Modulation", "Automation", "MIDIControl", "MacroMapping"], "mandatory": false}}
```

```tsx
factory.checkbox(context.parameters.boolean("bypassLow"), {icon: "Checkbox"},
    {framed: false, color: "cream", title: "Bypass Low", rows: [0.625]})
```

### A plain text field the user edits

A field without pointer rules is no parameter. The editor writes it inside `context.edit`:

```tsx
const label = context.fields.string("title")
context.ui.floatingInput(element, label.getValue())
    .then(text => context.edit(() => label.setValue(text)), () => {})
```

### A display of a value the DSP computes

The DSP broadcasts it, the editor draws it on a canvas. See [Host Services in the DSP](./08-host-services.md) for
the DSP side and [The Editor](./10-editor.md) for `context.project.floats` and `factory.canvas`.

### A tempo-synced LFO

A phase taken from the song position, not counted up per sample, follows tempo changes and loop jumps by itself. The
pulses of one cycle come from a stepped choice (960 pulses are a quarter note):

```rust
const CYCLE_PULSES: [f64; 5] = [1920.0, 960.0, 480.0, 240.0, 120.0]; // 1/2 to 1/32

fn process_audio(state: &mut State, output: [&mut [f32]; 2], block: &Block) {
    let cycle = CYCLE_PULSES[state.rate];
    let step = dsp::ppqn::samples_to_pulses(1.0, block.bpm, state.sample_rate) / cycle;
    let start = block.p0 / cycle;
    for index in block.s0 as usize..block.s1 as usize {
        let position = start + (index - block.s0 as usize) as f64 * step;
        let phase = (position - math::floor(position)) as f32;
        let level = 0.5 + 0.5 * math::cos(phase * math::TAU);
        // ...
    }
}
```

The pulses keep advancing while the transport is stopped, so the LFO keeps moving then too.

## A third-party plugin from start to end

The kit's template is a complete third-party plugin: [Getting Started](./03-getting-started.md). Grow it step by
step: add a field to schema.json, bind it in the DSP, show it in the editor, build, install, try.
