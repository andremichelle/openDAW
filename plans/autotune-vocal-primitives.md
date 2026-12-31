# Autotune vocal-character primitives

## Design

Extend `Autotune` to stock plugin v1.1.0 with six backwards-compatible fields (`17..22`), all zero-effect by default (`formant = 0`, `humanize = 0`, `vibrato-depth = 0`, `vibrato-rate = 5.5`, `harmony-mix = 0`, `harmony-interval = 12`) and unchanged `LATENCY_FRAMES = 1280`:

- **Formant (`psola.rs`)**: linear grain resampling at `2^(formant/12)` inside a scaled Hann window (`half = clamp(round(period / formant_ratio), 4, MAX_PERIOD)`), with unity fast path and `1 - 1/formant_ratio` normalisation floor when `formant > 0`.
- **Harmony voice (`psola.rs`, `device-autotune`)**: second `PsolaVoice` reusing the single analysis-mark pass at `lead_semitones + harmony_interval`, blended equal-power (`cos`/`sin`); resets once when `harmony-mix == 0`.
- **Humanize (`autotune.rs`)**: decouples vibrato flattening from `retune` via `hardness * (1 - humanize)`.
- **Synthetic vibrato (`autotune.rs`)**: voiced-gated sinusoidal LFO (40 ms attack / 25 ms release, ±1 st peak, 1–12 Hz), skipped entirely when `vibrato_depth == 0`.
- **Smooth & settle fixes (`autotune.rs`)**: interpolate `smooth_tau` from the 4 ms declick floor (`4 ms + smooth² * 296 ms`, eliminating the `[0, 0.115]` dead zone) and measure `settle` against post-smooth `correction`.

## Plan

1. Update `crates/dsp/src/{psola,autotune}.rs` and `crates/stock-devices/device-autotune/src/lib.rs` with unit tests.
2. Append fields `17..22` in `schema.json`, bump `plugin.json` to `1.1.0`, expand `AutotuneEditor` to a 2×6 grid.
3. Update `StockPluginParity.test.ts` for evolved stock plugins, regenerate `plugin-schemas.bin` and scripting API, rebuild `device_autotune.wasm`, update docs/manual.

## Acceptance

- `cargo test -p studio-boxes -p engine -p dsp -p device-autotune` passes.
- `core-wasm` `param-mapping-parity.test.ts` (all 13 params) and `device-latency.test.ts` (`1280` frames) pass.
- `adapters` (`StockPluginParity`, `SchemaEncoding`, `StockPlugins`) and `scripting` (`Parity`, `PluginApi`) pass.
- v1.0.0 `AutotuneDeviceBox.od` decodes with all v1.0.0 fields, automation target, and zero-effect defaults on `17..22`.
