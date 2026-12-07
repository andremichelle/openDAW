# Map Mode Learns Keys Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Map mode binds whichever arrives first after a parameter is selected, a MIDI CC or a plain computer key, and works without MIDI access.

**Architecture:** `MIDILearning` listens for plain keys in the capture phase while map mode has a target and binds them with the existing `bindKey`. Key mappings get their own control source `"key"` and their own ring class. The header button always opens the Mapping screen; the panel offers "Enable MIDI" and closes on Escape.

**Tech Stack:** TypeScript, lib-jsx, sass, vitest (jsdom).

**Spec:** `plans/2026-12-07-map-mode-keys.md`

## Global Constraints

- Code style from `AGENTS.md`: one-line comments only, no blank lines in bodies, `isDefined`/`isAbsent`, `Option`, no `as` casts, `.hidden` class, no inline styles, no sass comments.
- A plain key: no Ctrl/Cmd, Shift or Alt, not a repeat, not in a text input, not Escape.
- A plain key binds only while `mapMode` is on and `mapTarget` is set. Otherwise it passes through untouched.
- Existing MIDI map mode behaviour stays identical once MIDI access is granted.
- Key mapping colour: `var(--color-yellow)`.

## Review Focus

- A key that is already key-mapped to another parameter, pressed while a target is selected: binds the target too (two parameters on one key are allowed) and does not move the other parameter, because the capture listener stops the event before `ComputerKeyControl`. Checked in Task 5, step 2.
- Pressing a key with a target selected while the key is mapped to the target itself: the mapping stays one box. Test in Task 1.
- A MIDI mapped parameter re-learned as a key in map mode: the ring and the indicator switch from MIDI to key without reopening the screen. Test in Task 2 (notification and control source).
- Escape in the search field of the panel: blurs the field (Surface does this), does not close the screen. Checked in Task 4.
- Opening the screen on Safari, where `requestMIDIAccess` is missing: no "Enable MIDI" button, keys bind. Checked manually in Task 5.

---

### Task 1: Map mode binds plain keys

**Files:**
- Modify: `packages/studio/core/src/midi/MIDILearning.ts`
- Test: `packages/studio/core/src/midi/MIDILearning.test.ts` (new `describe("MIDILearning map mode keys")`)

**Interfaces:**
- Tests need `Shortcut` and `ShortcutManager` from `@opendaw/lib-dom`; `MidiData.control(channel, cc, value)` is the CC helper the file already uses.
- Produces: `MIDILearning.mapKey(shortcut: Shortcut): boolean`. Returns `true` when the key was consumed (a target was selected), `false` otherwise.
- Produces: module function `plainKeyOf(event: KeyboardEvent): Option<Shortcut>` in `MIDILearning.ts`, used by `learnKey` and the map mode listener.

- [ ] **Step 1: Write the failing tests** (reuse `createLearnedProject`, `panningOf`, the `enterMapMode` helper of the map mode block, and `Shortcut.of` from lib-dom)

```ts
it("binds the selected target to a plain key", async () => {
    const project = await enterMapMode()
    expect(project.midiLearning.mapKey(Shortcut.of("KeyQ"))).toBe(true)
    expect(project.midiLearning.hasKeyConnection(project.primaryAudioUnitBox.panning.address)).toBe(true)
    expect(project.midiLearning.mapTarget.isEmpty()).toBe(true)
    expect(project.midiLearning.mapMode.getValue()).toBe(true)
})
it("ignores a key without a target", async () => {
    const project = await enterMapMode()
    project.midiLearning.mapTarget.clear()
    expect(project.midiLearning.mapKey(Shortcut.of("KeyQ"))).toBe(false)
})
it("ignores a key outside map mode", async () => {
    const project = await enterMapMode()
    project.midiLearning.mapMode.setValue(false)
    expect(project.midiLearning.mapKey(Shortcut.of("KeyQ"))).toBe(false)
})
it("refuses a key a shortcut uses and keeps the target", async () => {
    const project = await enterMapMode()
    const context = ShortcutManager.get().createContext(() => true, "Test")
    context.register(Shortcut.of("KeyW"), () => true)
    expect(project.midiLearning.mapKey(Shortcut.of("KeyW"))).toBe(true)
    expect(project.midiLearning.hasKeyConnection(project.primaryAudioUnitBox.panning.address)).toBe(false)
    expect(project.midiLearning.mapTarget.nonEmpty()).toBe(true)
    context.terminate()
})
it("turns a MIDI mapping into a key mapping in the same box", async () => {
    const project = await enterMapMode()
    project.midiLearning.receive(MidiData.control(0, 21, 64), "")
    project.midiLearning.mapTarget.wrap(panningOf(project))
    project.midiLearning.mapKey(Shortcut.of("KeyQ"))
    expect(project.midiLearning.hasKeyConnection(project.primaryAudioUnitBox.panning.address)).toBe(true)
    expect(project.boxGraph.boxes().filter(box => box instanceof MIDIControllerBox).length).toBe(2)
})
it("turns a key mapping back into a MIDI mapping on the next CC", async () => {
    const project = await enterMapMode()
    project.midiLearning.mapKey(Shortcut.of("KeyQ"))
    project.midiLearning.mapTarget.wrap(panningOf(project))
    project.midiLearning.receive(MidiData.control(0, 21, 64), "")
    expect(project.midiLearning.hasMidiConnection(project.primaryAudioUnitBox.panning.address)).toBe(true)
})
it("keeps one box when the target is bound to the key it already has", async () => {
    const project = await enterMapMode()
    project.midiLearning.mapKey(Shortcut.of("KeyQ"))
    project.midiLearning.mapTarget.wrap(panningOf(project))
    project.midiLearning.mapKey(Shortcut.of("KeyQ"))
    expect(project.boxGraph.boxes().filter(box => box instanceof MIDIControllerBox).length).toBe(2)
})
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `cd packages/studio/core && npx vitest run src/midi/MIDILearning.test.ts -t "map mode keys"`
Expected: FAIL, `mapKey is not a function`.

- [ ] **Step 3: Implement `mapKey(shortcut: Shortcut): boolean` and the listener in `MIDILearning.ts`**

- `mapKey`: returns `false` unless `mapMode` is on and `mapTarget` is set. A conflict (`ShortcutManager.get().hasConflict(shortcut)`) shows the same `RuntimeNotifier.info` as `learnKey` (headline "Map Key", the same message) and keeps the target. Otherwise `bindKey(target, shortcut.code)` and `mapTarget.clear()`. Returns `true` in both cases.
- `plainKeyOf(event)`: `Option.None` for Escape, `event.repeat`, `Events.isTextInput(event.target)`, Ctrl/Cmd, Shift, Alt, or an empty `Shortcut.fromEvent`. `learnKey` uses it in place of its inline checks.
- Constructor: while `mapMode` is on, a `window` `keydown` listener with `{capture: true}` (spawned lifecycle, terminated when `mapMode` turns off and in `terminate`). With a target, Escape clears it; otherwise `plainKeyOf(event).ifSome(key => mapKey(key))`. When either consumes, `preventDefault()` and `stopImmediatePropagation()`.

- [ ] **Step 4: Run the tests and see them pass**

Run: `cd packages/studio/core && npx vitest run src/midi/MIDILearning.test.ts`
Expected: PASS, including the existing map mode and key tests.

- [ ] **Step 5: Commit**

```bash
git add packages/studio/core/src/midi/MIDILearning.ts packages/studio/core/src/midi/MIDILearning.test.ts
git commit -m "feat(midi): map mode binds a plain key to the selected parameter"
```

### Task 2: Control source `"key"`

**Files:**
- Modify: `packages/lib/std/src/parameters.ts:22`
- Modify: `packages/studio/adapters/src/AutomatableParameterFieldAdapter.ts:58,137-146,211-212`
- Modify: `packages/studio/core/src/midi/MIDILearning.ts` (`#registerMIDIControllerBox`)
- Test: `packages/studio/core/src/midi/MIDILearning.test.ts`

**Interfaces:**
- Produces: `ControlSource = "automated" | "modulated" | "midi" | "key" | "external"` and `MIDIControlSource = Extract<ControlSource, "midi" | "key">` in lib-std.
- Produces: `AutomatableParameterFieldAdapter.registerMidiControl(source: MIDIControlSource): Terminable`.
- Behaviour: `MIDILearning.subscribeChanges` notifies when a box's `keyCode` changes.

The mapping pointer (`Pointers.MIDIControl`) keeps reporting `"midi"` through the pointer hub for every mapping box. `"key"` is added next to it, and the key style wins in sass (Task 3). This differs from the design doc ("instead of"), because the pointer path cannot follow a box that changes kind.

- [ ] **Step 1: Write the failing tests**

```ts
const sourcesOf = (project: Project): Set<ControlSource> => {
    const sources = new Set<ControlSource>()
    project.parameterFieldAdapters.get(project.primaryAudioUnitBox.panning.address).catchupAndSubscribeControlSources({
        onControlSourceAdd: source => sources.add(source),
        onControlSourceRemove: source => sources.delete(source)
    })
    return sources
}
it("reports a key mapping as the control source key", async () => {
    const project = await createLearnedProject()
    project.midiLearning.bindKey(panningOf(project), "KeyQ")
    expect(sourcesOf(project).has("key")).toBe(true)
})
it("drops the key source when the mapping becomes MIDI", async () => {
    const project = await createLearnedProject()
    project.midiLearning.bindKey(panningOf(project), "KeyQ")
    const sources = sourcesOf(project)
    project.midiLearning.mapMode.setValue(true)
    project.midiLearning.mapTarget.wrap(panningOf(project))
    project.midiLearning.receive(MidiData.control(0, 21, 64), "")
    expect(sources.has("key")).toBe(false)
    expect(sources.has("midi")).toBe(true)
})
it("notifies changes when a mapping changes kind", async () => {
    const project = await createLearnedProject()
    let count = 0
    project.midiLearning.subscribeChanges(() => count++)
    project.midiLearning.bindKey(project.primaryAudioUnitBox.volume as unknown as MappableField, "KeyQ")
    expect(count).toBeGreaterThan(0)
})
```

- [ ] **Step 2: Run the tests and see them fail**

Run: `cd packages/studio/core && npx vitest run src/midi/MIDILearning.test.ts -t "control source|changes kind"`
Expected: FAIL, no `"key"` source and no notification.

- [ ] **Step 3: Implement**

- lib-std: add `"key"` and `MIDIControlSource`.
- Adapter: `#midiControlled: boolean` becomes `#midiControlSource: Option<MIDIControlSource>`; `registerMidiControl(source)` adds and removes `source`; `catchupAndSubscribeControlSources` replays it.
- `#registerMIDIControllerBox`: register with `isKeyBox(box) ? "key" : "midi"`. Subscribe `box.keyCode`: when the kind changes, terminate the registration, register the new kind and `this.#changes.notify()`. Terminate the subscription with the connection.

- [ ] **Step 4: Run the tests and type-check**

Run: `npx turbo run test --filter=@opendaw/studio-core` then `npx tsc --noEmit -p packages/studio/adapters` and `npx tsc --noEmit -p packages/studio/core`
Expected: all tests pass, no type errors.

- [ ] **Step 5: Commit**

```bash
git add packages/lib/std/src/parameters.ts packages/studio/adapters/src/AutomatableParameterFieldAdapter.ts packages/studio/core/src/midi/MIDILearning.ts packages/studio/core/src/midi/MIDILearning.test.ts
git commit -m "feat(midi): key mappings report the control source key"
```

### Task 3: Key colour for rings and indicator

**Files:**
- Modify: `packages/app/studio/src/ui/midi-mapping/MapTarget.ts`
- Modify: `packages/app/studio/src/mixins.sass:238-246`
- Modify: `packages/app/studio/src/ui/components/AutomationControl.sass:15-17`

**Interfaces:**
- Consumes: `MIDILearning.hasKeyConnection(address)`, the notification from Task 2.
- Produces: CSS class `midi-map-key` on map mode frames.

- [ ] **Step 1: Implement**

- `MapTarget.frame`: toggle `midi-map-key` with `active && midiLearning.hasKeyConnection(field.address)`; add it to `StateClasses`.
- Mixin: `&.midi-map-key` with `box-shadow: 0 0 0 1px var(--color-yellow)`, placed after `midi-map-mapped` and before `midi-map-target`, so the selected target stays white.
- Indicator: `&.key` with `box-shadow: 0 0 1px 0 var(--color-yellow)` directly after `&.midi`.

- [ ] **Step 2: Type-check**

Run: `npx tsc --noEmit -p packages/app/studio`
Expected: no errors. The look is checked in Task 5.

- [ ] **Step 3: Commit**

```bash
git add packages/app/studio/src/ui/midi-mapping/MapTarget.ts packages/app/studio/src/mixins.sass packages/app/studio/src/ui/components/AutomationControl.sass
git commit -m "feat(midi): key mappings show in their own colour"
```

### Task 4: Mapping screen without MIDI access

**Files:**
- Modify: `packages/app/studio/src/ui/header/MidiButton.tsx`
- Modify: `packages/app/studio/src/ui/midi-mapping/MIDIMappingPanel.tsx`
- Modify: `packages/app/studio/src/ui/midi-mapping/MIDIMappingPanel.sass` (only if the button needs spacing)

**Interfaces:**
- Consumes: `MidiDevices.available()`, `MidiDevices.canRequestMidiAccess()`, `Surface.subscribeKeyboard`.

- [ ] **Step 1: Implement**

- `MidiButton`: `onClick={toggleMapping}` and tooltip `"MIDI Mapping"`. The `active` class still follows `available`.
- Panel: an "Enable MIDI" `Button` in the `EditorHeader` after the hint, `onClick={() => MidiDevices.available().setValue(true)}`, hidden with `.hidden` while `available` is true or `canRequestMidiAccess()` is false.
- Hint: "Click a parameter to map it", then `${name}: move a control or press a key` with MIDI access, `${name}: press a key` without. Re-run on `available` changes.
- Escape: `Surface.subscribeKeyboard("keydown", ...)` owned by the panel lifecycle: on Escape, outside text inputs, with no `dialog[open]` and an empty `mapTarget`, `service.closeCodeEditor()` (as `BackButton` does).
- Placeholder text for an empty list stays MIDI only (the list is MIDI only until PR 3).

- [ ] **Step 2: Type-check**

Run: `npx tsc --noEmit -p packages/app/studio`
Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add packages/app/studio/src/ui/header/MidiButton.tsx packages/app/studio/src/ui/midi-mapping/MIDIMappingPanel.tsx
git commit -m "feat(midi): the mapping screen opens without MIDI access and learns keys"
```

### Task 5: Verify in the app

- [ ] **Step 1:** Run `npx turbo run test --filter=@opendaw/studio-core` and `npx tsc --noEmit -p` for `packages/lib/std`, `packages/studio/adapters`, `packages/studio/core`, `packages/app/studio`. Expected: green.
- [ ] **Step 2:** Start the studio dev server (`preview_start`) in Chrome and check, with MIDI access not yet granted: the header button opens the screen, "Enable MIDI" shows, click a knob, press `Q`: the ring turns yellow and the hint resets; press `Q` again with no target: the knob toggles; select a second knob and press `Q`: it binds and the first knob does not move; Space plays while no target is selected; type in the search: nothing binds; Escape in the search blurs it, a second Escape closes the screen.
- [ ] **Step 3:** With a target selected, press a key a shortcut uses: the message appears and the target stays white.
- [ ] **Step 4:** Grant MIDI ("Enable MIDI" disappears). If a controller is attached: a CC binds as before and replaces a key mapping, the ring turns orange.
- [ ] **Step 5:** Safari, by hand (Playwright WebKit is not Safari): no "Enable MIDI" button, keys bind, the indicator shows yellow.
- [ ] **Step 6:** Update the "Known limits" line of `plans/2026-11-24-learn-key.md` about the indicator and commit both plan documents with the last task.
