# Deterministic ids for the Playfield slot migration

**Status (2026-12-16):** done for the Playfield slot migration. Which other migrations need the same treatment is
an open decision, see "Other migrations on a synced room" below.

## Problem

`YService.getOrCreateRoom` runs `ProjectMigration.migrate` on every client that joins a room. When two clients join a room
holding an old project before either has received the other's migration, both migrate the same stored boxes, and
YSync merges both results. A migration that deletes boxes converges (both delete the same ids). A migration that
creates boxes with `UUID.generate()` does not: each client adds its own copies.

For the Playfield, `migrateSlot` deletes every `PlayfieldSampleBox` and adds an `InstrumentCompositeCellBox` and a
Nano per slot. Two clients migrating together leave every pad twice: three slots become six pads on the same keys.
Two browser tabs restored together after a restart are enough to trigger it.

A slot whose release automation shares its `ValueEventCollectionBox` with another target has the same race one
level down: `migrateAutomation` copies the collection, its events and curves with random ids, so each client
repoints the slot's regions to its own copy. The merged room points every region at one copy and keeps the other
as an orphan.

## Design

Every box the slot migration creates takes an id derived from the id of a stored box, so every client writes the
same boxes and YSync merges them into one.

- `derive(uuid, salt)` XORs the id with a 16 byte salt and then sets the version 4 and RFC 4122 variant bits. It is
  synchronous, which the migration needs, because it runs inside one transaction.
- The pad cell is `derive(slot, CellSalt)`, the Nano is `derive(slot, NanoSalt)`. Both salts are zero in the
  version and variant bits, so for a v4 slot id the derivation is a bijection: two slots never derive the same id.
- An automation copy of a source box is `derive(source, derive(slot, AutomationSalt))`. Mixing in the slot keeps
  two slots that copy the same shared collection apart. Within one slot it is a bijection on the 122 random bits of
  the source id, so the collection, its events and its curves all get distinct ids.
- `migrateAutomation` takes the id function as an optional last argument. Its default is `UUID.generate()`, so the
  plugin migrations that also call it behave exactly as before.

Fields, pointers, automation values and the order of the writes are unchanged.

## Acceptance test

`MigratePlayfieldDeviceBox.test.ts`, "writes the same boxes on every client that migrates one stored project":
a stored graph with two slots, where the release automation of one slot shares its collection with a region on
the other slot, is serialized, loaded into two fresh graphs and migrated in each. Both graphs must hold the same
box ids, and every created id must be a valid v4 id. It fails with `UUID.generate()` for the pads or for the
automation copy, and passes with the derived ids.

Also tested in a host app (riffle): a stack stored with three slots, replicated to two Y.Docs, joined and
migrated on both and then merged, holds three pads with this change and six without.

Checks: `npx turbo run test --filter=@opendaw/studio-adapters` and `npx tsc --noEmit -p packages/studio/adapters`.

## Other migrations on a synced room

These passes in `ProjectMigration.migrate` create boxes with `UUID.generate()`, so they have the same race when
two clients migrate one room together:

| Migration | Creates | When | Result of a concurrent run |
|---|---|---|---|
| `ProjectMigration` (groove) | `GrooveShuffleBox` | root has no groove | root points to one, the other is an orphan |
| `migrateAudioClipBox` | `ValueEventCollectionBox`, `AudioPitchStretchBox` | clip without events, Pitch playback | one wins the pointer, the other is an orphan (with its warp markers) |
| `migrateAudioRegionBox` | `ValueEventCollectionBox`, `AudioPitchStretchBox` | same for regions | same |
| `migrateMIDIOutputDeviceBox` | `MIDIOutputBox` | deprecated device id set | two output entries in the root list |
| `migrateNoteEventBox` | `NoteEventChanceBox`, `NoteEventRepeatBox` | deprecated chance or repeat | two aux boxes on one note |
| `migrateTimelineBox` | tempo `ValueEventCollectionBox` | tempo track without events | one wins, the other is an orphan |
| `migrateValueEventBox` | `ValueEventCurveBox` | deprecated curved slope | two curves on one event |
| `migrateViewStates` | `ViewStateBox` per legacy state | legacy collapse or height | every view state twice |
| `migrateAutomation` from plugin migrations | copy of a shared collection | automation shared with another target | one copy orphaned |
| Playfield (`migratePlayfieldDeviceBox`) | cell, Nano, automation copy | old slots | fixed in this change |

`migrateNeuralAmpDeviceBox` already derives its model id from a SHA-256 of the content, so it converges. The other
passes only delete boxes or rewrite values, which converges as long as the stored state that triggers them is
gone after one run.

There are two ways out.

1. **Every migration is a pure function of the stored graph.** Each created box takes an id derived from the box
   that triggers it and a salt per migration, as here. Concurrent runs then converge without coordination.
2. **Only one client migrates a room.** Yjs has no compare-and-set, so electing that client needs its own protocol
   (awareness, or a flag in the doc that is itself raced), and every other joiner has to wait for a migrated room
   before it can build a `Project`. A joiner whose migrator closes the tab mid-way needs a timeout and a takeover.

**Recommendation: option 1.** It needs no protocol, works offline and for any number of joiners, and the cost is
one derived id per created box. To make it the rule rather than a patch per migration:

- Move `derive` into a shared helper in `studio-adapters` (for example a `MigrationIds` namespace) with one salt per
  migration, and use it in the passes above.
- Add a test helper that serializes a stored graph, migrates two copies and asserts both hold the same box ids, and
  run it on the existing migration fixtures. A new migration that calls `UUID.generate()` then fails that test.

Option 1 does not cover a client that migrates a stale copy long after another client migrated and the user then
edited the result. That client still writes its migration on top, with random ids or derived ones alike, and is a
separate question about migrating before joining.

This change fixes only the Playfield, because that is the migration riffle hits today (boards stored before the
Nano pads, opened in two tabs). The rest waits for the decision above.
