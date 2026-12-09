---
title: Getting Started
group: Guide
order: 3
---

# Getting Started

## Requirements

1. Node 20 or newer.
2. Rust nightly with the standard library sources. The kit builds `core` for WebAssembly from them, so the DSP needs
   no installed target:
   ```
   rustup toolchain install nightly --component rust-src
   ```
   A plugin with [workers](./09-workers.md) also needs `rustup target add wasm32-unknown-unknown`.
3. Optional: `wasm-opt` from binaryen (`brew install binaryen` on a Mac). It makes the DSP module smaller and faster.
   Without it the build warns and packs the module unoptimised.

## A new plugin

```
npx -p @opendaw/plugin-kit opendaw-plugin init my-gain com.example.gain "My Gain"
cd my-gain
npm install
npm run build
```

`init <folder> <id> <name>` writes an audio effect with one parameter into an empty folder. The id is yours for life
(a letter, then lower case letters, digits, `.`, `_`, `-`). The name holds letters, digits and spaces, the key is the
name without spaces (`MyGain`). `npm run build` writes `dist/<id>-<version>.odplug`. `init` fills `brief`, `description` and `tags` in plugin.json
with the gain's text, replace them with your plugin's. `npm run check` type-checks the
TypeScript.

## The folder

```
my-gain/
  plugin.json          the manifest
  schema.json          the device box and the plugin's other boxes
  Cargo.toml           the DSP crate, depends on the kit's crates abi, dsp and math
  src/lib.rs           the DSP
  editor/index.tsx     the editor (optional)
  editor/Editor.sass   its styles
  migrate/index.ts     upgrades of older boxes (optional)
  import/index.ts      a dropped soundfont (optional)
  script/index.ts      more script access (optional)
  workers/<crate>/     a worker module, a crate of its own (optional)
  package.json         the build scripts
```

## The template, step by step

schema.json declares the device box. Fields 1 to 5 are the same for every audio effect, field 10 is the plugin's own:
a `float32` from -24 to 24 dB. Its pointer rules accept `Automation`, so it is a parameter, a knob that can be
automated and modulated.

```json
"10": {
    "type": "float32", "name": "gain",
    "pointerRules": {"accepts": ["Modulation", "Automation", "MIDIControl", "MacroMapping"], "mandatory": false},
    "value": 0, "constraints": {"min": -24, "max": 24, "scaling": "linear"}, "unit": "dB",
    "parameter": {"unit": "db", "fractionDigits": 1, "anchor": 0.5, "description": "Gain in dB (-24 to 24, default 0)"}
}
```

The DSP binds the field by its key and receives its value whenever it changes, automation and modulation already
applied:

```rust
const GAIN_FIELD: [u16; 1] = [10];
const GAIN_MAPPING: Linear = Linear {min: -24.0, max: 24.0};

fn init(state: &mut State, _sample_rate: f32) {
    state.gain = 1.0;
    state.gain_id = abi::bind_parameter(&GAIN_FIELD);
}

fn parameter_changed(state: &mut State, id: u32, value: ParamValue) {
    if id == state.gain_id {state.gain = db_to_gain(float_value(value, &GAIN_MAPPING))}
}

fn process_audio(state: &mut State, output: [&mut [f32]; 2], block: &Block) {
    let Some(input) = abi::resolve_input(abi::MAIN_INPUT) else {return};
    let [in_left, in_right] = input.channels();
    let [out_left, out_right] = output;
    for index in block.s0 as usize..block.s1 as usize {
        out_left[index] = in_left[index] * state.gain;
        out_right[index] = in_right[index] * state.gain;
    }
}
```

These are the methods of the `AudioEffect` trait. The last line of `src/lib.rs` registers the effect with openDAW:

```rust
abi::export_audio_effect!(Effect);
```

The editor shows the parameter as the house knob, in the middle row of the house grid (see
[House Design](./11-house-design.md)):

```tsx
export default (context: PluginEditorContext): HTMLElement => {
    const factory = DefaultFactory.of(context)
    const gain = context.parameters.number("gain")
    return (
        <div className={className}>
            <div className="gain">{factory.knob(gain)}</div>
        </div>
    )
}
```

## Install and try it

1. Open openDAW and the dashboard's odPlug tab.
2. Click Install openDAW Plugin below the list and choose `dist/com.example.gain-1.0.0.odplug`.
3. openDAW warns that the plugin's code runs sandboxed and installs it. It stays installed for the next start.
4. Open a project. The plugin is in the device browser under its kind. Add it like any stock device.

To try a change, build again and install the new file. openDAW replaces the installed plugin with the same id. When
schema.json changed, openDAW refuses the new file while the old box types are loaded: remove the plugin in the odPlug
tab, reload openDAW, then install. See [Packing, Installing and the Sandbox](./16-packing-installing-sandbox.md).

## Next

1. Add parameters: [schema.json](./05-schema-json.md).
2. Write the sound: [The DSP](./06-dsp.md), [Instruments and MIDI Effects](./07-instruments-and-midi.md).
3. Build the controls: [The Editor](./10-editor.md).
