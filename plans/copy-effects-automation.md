# Copying an automated effect

**Status (2026-12-16):** done on `copy-effects-keeps-automation`.

## Problem

`ProjectApi.copyEffects` failed whenever an effect it copied had an automation lane, and the whole transaction was refused with `GraphValidationError: Pointer {TrackBox:PointerField (tracks)} requires an edge`. `DevicesClipboard.collectDeviceDependencies` takes the lane with the effect, because the lane's `target` points into the effect and is mandatory. `copyEffects` then had no rule for the lane's `tracks` pointer, which still named the source unit's track list. An ALT drop of an automated effect (`EffectDrop`, `AudioCompositeEntryDnD`, `InstrumentCompositeLayerDnD`) hit it.

## Design

The lane travels with its effect, as it already does when devices are pasted (`DevicesClipboard` maps `Pointers.TrackCollection` to the host's tracks).

1. `mapPointer` sends a copied lane's `tracks` to the track list of the unit the copy lands in: `adapterFor(targetField.box, Devices.isHost).audioUnitBoxAdapter().tracksField`. That covers a unit's own chain and a composite entry inside it. It is looked up only when a lane is copied, so a copy without automation does what it did before.
2. The copied lanes go after the unit's own tracks, and the unit's tracks are numbered again so no index is used twice.
3. The lane's `target` needs no rule: it points into a copied effect, so the copy remaps it to the new effect.

## Acceptance

`CopyEffects.test.ts`:

1. An automated delay copied to another unit brings its lane, pointed at the copy's feedback, with its region at the same position and the same values. The lane comes last on the target unit, every index is used once, the source keeps its lane, and one undo removes the copy and its lane.
2. A delay copied into a composite entry brings its lane to the composite's unit.

Both fail on `next-release` without the change, with the error above. The index check in test 1 fails without the renumbering (`[0, 1, 1]`).
