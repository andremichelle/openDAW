# All Layers: add, reorder and go up

AI-assisted (Claude Code), requested and tested by Igor.

## Goal

Edit layer chains in All Layers without going back to the device panel.

## Design

- Each layer row shows the device panel's + buttons (before the first effect, after each effect, and in an empty instrument slot). `InsertButtons` is shared by `DevicePanel` and `CompositeOverviewRow`.
- Each row's chain is a drop target (`CompositeOverviewDragAndDrop`) for MIDI and audio effects: reorder within a layer, move between layers or into another chain, Alt copies, devices from the browser are inserted. It reuses `EffectDrop.apply`, so it behaves like the device panel. Drops over a nested composite's own lists are left to them.
- When the shown composite sits in a layer of another composite, an up arrow next to the close button opens that composite's All Layers (`CompositeOverviewState.parentOf`). It is absent at the top level.

## Acceptance

- + in a row opens the device browser for that position, the device lands there.
- Dragging an effect header inside a row reorders it; dragging it to another row moves it; Alt copies.
- In a Frequency Split nested in a Stereo Split layer, the up arrow opens the Stereo Split's All Layers; the Stereo Split shows no arrow.
