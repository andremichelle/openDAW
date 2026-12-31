# Layers unfold inside the device panel

AI-assisted (Claude Code), requested and tested by Igor.

## Goal

See and edit the layers of a split device in its chain, instead of leaving the device panel for All Layers. Applies to
Frequency Split, Stereo Split, Mid/Side, FX Composite, Instrument Composite and Playfield.

## Design

- The layers button in a composite's header unfolds its layers right after the device, stacked above and below the chain. Lines lead out to each layer and back into the next device. Several composites stay unfolded at once, nested ones too.
- `LayerUnfolding` (on `StudioService`) holds the uuids of the unfolded composites. It is view state, not saved and not part of undo.
- `LayerBranches` mounts one `LayerBranch` per unfolded composite of a host. `DevicePanel` and `CompositeOverviewRow` both use it, which is what makes nesting work. The rows are those of All Layers, moved to `CompositeOverviewRows`.
- The panel grows with its content (`PanelContent.growth`) up to 70% of the workspace, then scrolls. The root chain stays in the vertical centre.
- The device browser keeps the size it has with the panel at its usual height, so it covers part of the unfolded layers.
- A click on a layer's device line scrolls to that layer when the composite is unfolded, otherwise it opens the layer as before.

## Performance

- `OnScreen` stops live values (meters, spectrum, plugin displays) of devices that are scrolled out of view, and device editors use `content-visibility: auto`.
- Meters and axis labels take their size from the resize entry and are built in the next frame. Building them inside the callback laid out the whole panel once per meter.
- No `:has()` in the panel's styles, it restyles the panel on every insertion.

## Open

- The layers button no longer opens All Layers, so nothing leads to that screen now. It is left in the code.

## Acceptance

- Unfold a Frequency Split: its bands appear in parallel after it, the lines meet the device before and after.
- Unfold a Stereo Split inside one of the bands, and a second split in the root chain: all stay open.
- Add, drag, copy and delete devices inside the layers. Each is one undo step.
- Fold everything: the panel is back to its usual height.
- Switch to a track with dozens of unfolded devices: no noticeable wait.
