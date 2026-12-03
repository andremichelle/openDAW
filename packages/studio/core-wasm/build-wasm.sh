#!/usr/bin/env sh
# Build the wasm modules with the per-crate link flags the plugin model needs, then copy to dist/wasm/
# (the layout `@opendaw/studio-core-wasm` publishes: dist/wasm/engine.wasm + dist/wasm/plugins/*.wasm).
#
#  - engine.wasm        the dynamic-linker host. Imports the linear memory (--import-memory) AND the
#                       shared function table (--import-table) so device side modules install their
#                       `process` into it and the engine calls them via call_indirect. Exports device_alloc
#                       / device_register for the worklet loader.
#  - device_*.wasm      PIC SIDE MODULES (-C relocation-model=pic, --experimental-pic -shared): each one's
#                       data base is assigned by the host loader at load (env.__memory_base), so any number
#                       of distinct devices coexist in the one memory with no fixed --global-base.
#                       Same memory import as the engine.
set -e
. "$(dirname "$0")/cargo-env.sh"
ROOT="$(cd "$(dirname "$0")/../../.." && pwd)"
cd "$ROOT/crates"
TARGET=wasm32-unknown-unknown
OUT="target/$TARGET/release"

# NON-shared linear memory: the worklet/worker that runs the engine creates and owns it, nothing outside
# reads the heap. Without the shared flag the runtime may relocate the buffer on grow, so no upfront
# address-space reservation (the constrained-device boot failures, #1030). --no-check-features skips
# wasm-ld's feature lint on precompiled core and the deps. Stays on stable, no build-std.
SHARED="-C link-arg=--no-check-features"
# PIC side module: data/table placed relative to host-assigned __memory_base / __table_base (dynamic
# linking). relocation-model=pic must reach EVERY object linked into the -shared module: the deps
# (libm/dsp, via RUSTFLAGS) AND core itself, which is precompiled non-PIC, so we rebuild it PIC with
# -Zbuild-std (nightly only). The engine + sine stay on stable; only the devices need nightly.
#  - panic=immediate-abort + default-visibility=hidden are ESSENTIAL: without them, -shared exports all of
#    core and --gc-sections cannot prune it -> a ~1158-function module needing 58 GOT entries (a full
#    dynamic linker to resolve). With them, only process/init/state_size are roots, core is pruned, and the
#    module is ~2 KB with NO GOT, so the worklet loader needs no GOT resolution.
# WASM SIMD128 (fixed-width 128-bit vectors): supported in every current browser + Node. A pure codegen
# feature: LLVM auto-vectorizes without changing IEEE semantics (no reassociation without fast-math), so
# the TS-vs-WASM parity holds bit-for-bit. Must reach the DEPS too (dsp/engine-env hold the hot loops),
# hence RUSTFLAGS on the engine build, not just `cargo rustc --` (which only flags the final crate).
SIMD="-C target-feature=+simd128"
PIC_RUSTFLAGS="-C relocation-model=pic $SIMD -C link-arg=--experimental-pic -C link-arg=-shared $SHARED -Zunstable-options -Cpanic=immediate-abort -Zdefault-visibility=hidden"
DEVICE_TOOLCHAIN="${DEVICE_TOOLCHAIN:-nightly}"

# The PIC side-module device crates. A stock plugin with a schema.json is built by @opendaw/stock-plugins instead (its
# scripts/dsp.ts, the same flags) and must not be listed here. ADD A NEW DEVICE HERE (its crate name) and it is built, size-optimised,
# and copied to public/ automatically. The wasm artifact basename is the crate name with '-' -> '_'.
DEVICE_CRATES="device-tuner device-korpus device-guitar device-cubed device-autotune device-revamp device-pitch device-note-filter device-scale-matrix device-chord-keys device-euclid device-arpeggio device-zeitgeist device-tidal device-vaporisateur device-neon device-tubular device-surgeon device-opendrum-kick device-opendrum-perc device-opendrum-bell device-opendrum-cymbal device-opendrum-shaker device-opendrum-hat device-opendrum-rim device-opendrum-tom device-opendrum-clap device-opendrum-snare device-nano device-sampler device-delay device-playfield-sample device-gate device-werkstatt device-apparat device-spielwerk device-waveshaper device-crusher device-corrode device-stereo-tool device-velocity device-maximizer device-compressor device-reverb device-dattorro-reverb device-convolver device-soundfont device-vocoder device-neural-amp device-wclap device-wclap-instrument device-wclap-midi"

# The engine keeps its function names until wasm-opt has written them to engine.symbols (crash stacks), then drops them.
RUSTFLAGS="$SIMD" cargo rustc -p engine --release --target "$TARGET" -- \
  -C link-arg=--import-memory -C link-arg=--import-table $SHARED -C strip=debuginfo
# stretch_wasm.wasm  the analysis module for the core WORKER (transient descriptors, tempo). Plain
#                    standalone build: it owns its memory, imports nothing, and never runs on the
#                    audio thread, so none of the linker gymnastics above apply.
RUSTFLAGS="$SIMD" cargo build -p stretch-wasm --release --target "$TARGET"
# opendrum_wasm.wasm  renders one openDrum hit for the device editors' displays. Standalone like stretch_wasm.
RUSTFLAGS="$SIMD" cargo build -p opendrum-wasm --release --target "$TARGET"
# Plugin WORKER modules (a manifest's `workers`): standalone like stretch_wasm, they run in a worker, never in the
# worklet, and are copied next to the device plugins.
WORKER_CRATES="convolver-worker"
for crate in $WORKER_CRATES; do
  RUSTFLAGS="$SIMD" cargo build -p "$crate" --release --target "$TARGET"
done
for crate in $DEVICE_CRATES; do
  RUSTFLAGS="$PIC_RUSTFLAGS" cargo "+$DEVICE_TOOLCHAIN" build -p "$crate" --release --target "$TARGET" -Zbuild-std=core
done
# Plugins for tests only (crates/test-plugins): built like a device, read by the node tests from the target folder,
# never copied into dist.
for crate in test-gain; do
  RUSTFLAGS="$PIC_RUSTFLAGS" cargo "+$DEVICE_TOOLCHAIN" build -p "$crate" --release --target "$TARGET" -Zbuild-std=core
done

# Module basenames (crate '-' -> '_') plus the engine host.
DEVICE_MODULES=$(echo "$DEVICE_CRATES" | tr '-' '_')
WORKER_MODULES=$(echo "$WORKER_CRATES" | tr '-' '_')
MODULES="engine stretch_wasm opendrum_wasm $DEVICE_MODULES $WORKER_MODULES"

# Size-optimise each module with binaryen's wasm-opt (Homebrew: `brew install binaryen`, CI: binaryen GitHub release).
# GUARDED: if it is not installed the build still works, just larger. The devices are PIC side modules (a
# `dylink.0` section, imported PIC globals, a `__wasm_apply_data_relocs` export); wasm-opt understands side
# modules and preserves all of that. The flags mirror rustc's default wasm32 feature set (Rust >= 1.82: bulk-memory, mutable-globals,
# sign-ext, nontrapping-fptoint, multivalue, reference-types) plus our +simd128; a feature mismatch makes
# wasm-opt fail loudly (a safe, build-time error).
if command -v wasm-opt >/dev/null 2>&1; then
  FEATURES="--enable-bulk-memory --enable-mutable-globals --enable-simd --enable-sign-ext --enable-nontrapping-float-to-int --enable-multivalue --enable-reference-types"
  for module in $MODULES; do
    if [ "$module" = "engine" ]; then
      wasm-opt -Oz $FEATURES "$OUT/$module.wasm" -o "$OUT/$module.wasm.opt.$$" --symbolmap="$OUT/engine.symbols"
      wasm-opt $FEATURES --strip-debug "$OUT/$module.wasm.opt.$$" -o "$OUT/$module.wasm.opt.$$"
    else
      wasm-opt -Oz $FEATURES "$OUT/$module.wasm" -o "$OUT/$module.wasm.opt.$$"
    fi
    mv "$OUT/$module.wasm.opt.$$" "$OUT/$module.wasm"
  done
  echo "wasm-opt: optimised $MODULES"
else
  echo "wasm-opt not found (brew install binaryen) — shipping unoptimised modules"
fi

# Layout: the engine under dist/wasm/, the device PLUGINS under dist/wasm/plugins/ — exactly what the
# package publishes and what `loadEngineModules(wasmUrl)` fetches.
DIST="$ROOT/packages/studio/core-wasm/dist"
mkdir -p "$DIST/wasm/plugins"
cp "$OUT/engine.wasm" "$OUT/stretch_wasm.wasm" "$OUT/opendrum_wasm.wasm" "$DIST/wasm/"
for module in $DEVICE_MODULES $WORKER_MODULES; do cp "$OUT/$module.wasm" "$DIST/wasm/plugins/"; done
echo "built: engine.wasm + stretch_wasm.wasm + stock devices + werkstatt/apparat/spielwerk"
