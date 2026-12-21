# Device Line (#408)

**Status (2026-12-11):** done, all four phases shipped on next-release (2252364b9, DEV 2026-12-02). `FxBundlerChainDnD.ts` is gone, `DeviceLineDnD.test.ts` and the manual pages of the composites and the FX Bundler exist.

One icon line for every chain shown inside a device: the FX Bundler, the audio composites (FX Composite, Mid/Side,
Stereo, Frequency Split) and the instrument composite layers. They all behave the same way, from shared code.

## What the user sees

The line
- Shows the devices of a chain as icons, in chain order. An instrument layer shows MIDI effects, the instrument and
  audio effects in one line.
- Click an icon: the device panel opens that chain with the device selected.
- Drag an icon: moves that effect, within the line, into another line, or out to any other chain (the parent chain
  included). The copy modifier copies, as everywhere else.
- Drop a device on the line (new from the browser, or an existing one): it goes in at the red insert marker, the same
  marker as the device panel's. The whole line is the drop zone, so the panel's own marker never flickers over it.
- In an instrument layer a MIDI effect only lands before the instrument, an audio effect only after it. The instrument
  icon cannot be dragged.

Layer rows
- The label on the left (the layer number, or a name such as Mid) is the handle to move a whole layer up or down.
  Today the icon line is that handle.
- Between the rows there is one red gap marker for everything that makes or moves a layer: an effect outside the lines
  (audio composites), an instrument outside a row's middle (instrument composite), a dragged layer label. The gap jumps
  at the middle of each row, so the gap above the first row reaches down to its middle and the last gap covers the
  space below the rows. Split composites have no gaps. Icons use `data-line-icon`, because the device panel counts
  every `data-drag` inside its containers.
- Split composites (Mid/Side, Stereo, Frequency Split) have fixed layers: no new layers, no reordering.

## Code

- `ui/devices/DeviceLine.tsx` (new): the icon line, built from one or two chains (`midi`, `audio`) and an optional
  instrument icon. Owns the icons, their tooltips, enabled state, click, drag sources and the drop target.
- `ui/devices/DeviceLineDnD.ts` (new, from `FxBundlerChainDnD.ts`): index under the pointer per chain kind, insert
  marker, accept rules (`EffectDrop`, `EffectChains.wouldCycle`), drop through `EffectDrop.apply`.
- `ui/devices/fx-bundler/FxBundlerDeviceEditor.tsx`: uses `DeviceLine`, `FxBundlerChainDnD.ts` is removed.
- `ui/devices/AudioCompositeEntry.tsx`, `InstrumentCompositeLayer.tsx`: use `DeviceLine`, the layer handle moves to
  the index label.
- `AudioCompositeEntryDnD.ts`, `InstrumentCompositeLayerDnD.ts`: the row leaves effect drags over its line to the
  line, outside it a branchable row creates a layer by half (`CompositeRows.halfOf`). Instrument drags and layer
  reordering stay as they were.
- Shared sass for the line and its markers (`--color-red`), taken from the FX Bundler editor.

## Phases

1. ~~`DeviceLine` + `DeviceLineDnD` extracted from the FX Bundler, the bundler switched over, behaviour unchanged.~~
2. ~~Audio composites on `DeviceLine`, handle on the index label, gap targets for new layers.~~
3. ~~Instrument composite layers on `DeviceLine` with the MIDI | instrument | audio rule.~~
4. ~~Tests (index per chain kind, accept rules, gap index), Chrome checks of every drag path, manual pages of the
   composites and the FX Bundler.~~

Branch: worktree from `next-release`, DEV first.
