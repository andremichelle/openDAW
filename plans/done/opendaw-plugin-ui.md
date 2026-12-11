# openDAW Plugin UI: behaviour, default factory, proxies

**Status (2026-12-11):** done, all five phases shipped on next-release (938f723c6, 1dca5d025, packages `plugin-ui` and `plugin-frame`). Section 11 open checks are not recorded as closed.

Builds on plans/opendaw-plugins.md (sections 7 and 9),
plans/done/opendaw-plugin-fold.md (section 3) and plans/done/script-views.md (section 2, the sandboxed frame).

## 1. Goal

1. A plugin editor builds its own elements. The host attaches behaviour to them (dragging, automation, MIDI learn,
   menus, drops), it never hands out finished house controls.
2. The house look comes from a library, the **DefaultFactory**. It builds the house elements and calls the behaviour.
   Stock editors use it and look exactly as today. A third party may use it or draw its own.
3. Everything an editor reads or changes reaches it through **interfaces**. In the studio's DOM the real objects
   implement them. In a sandboxed frame (plans/opendaw-plugins.md section 9) proxies implement them over a message
   port. The same editor source runs in both.
4. Behaviour of every stock device stays identical (DOM compared in Chrome as in the device moves).

## 2. Why the current API cannot stay

1. **It cannot cross a frame.** `ui.knob(...)` returns an `HTMLElement` built in the studio's document. A sandboxed
   editor runs in another realm on an opaque origin (`sandbox="allow-scripts"`), the host cannot put an element there.
2. **The live objects cannot cross a frame either.** The context hands out `DeviceSchemaBox`,
   `AutomatableParameterFieldAdapter`, `PrimitiveField`, `PointerField` and `SchemaBox`, the studio's own instances.
3. **Every look is an option of the host contract.** `checkbox` has 10 options, `knob` 5, `menuButton` 7, and
   `color`, `activeColor`, `framed`, `className` repeat on most methods. Once third parties build against it, every
   option is frozen (the SDK rule is additive only).
4. **A house restyle changes third party editors** without their author doing anything.
5. **Own looks cost the behaviour.** A plugin drawing its own control must rebuild dragging, the automation and MIDI
   learn menu and the value flyout, or use the two methods that attach them today (`parameterDrag`, `automation`).

## 3. What exists (measured 2026-12-04)

1. 46 plugins ship an editor (Apparat, Spielwerk and Werkstatt have none, they keep the script editor): 143 files,
   13,848 lines in `crates/stock-devices/*/editor` and `crates/stock-devices/opendrum/opendrum/editor`.
2. Editors import at runtime only `@opendaw/lib-std`, `lib-dom`, `lib-jsx` and `lib-dsp` (pure helpers: MidiKeys,
   Harmony, gainToDb, BiquadCoeff and others). Studio types (`PluginEditorContext`, `AutomatableParameterFieldAdapter`
   in 27 imports, `PrimitiveField`, `PointerField`, `SchemaBox`, `Sample`, `SoundfontBank`) are imported as types
   only. So editors reach the studio through the context alone, which is what makes interfaces and proxies possible.
3. The context (`packages/studio/adapters/src/plugins/PluginEditorContext.ts`) has `lifecycle`, `box`, `parameters`,
   `fields`, `ui` (42 methods), `theme`, `project` (36 members), `boxes`, `clipboard`, `shortcuts`, `services`,
   `edit`, `mark`, `revert`, `wasmWorker` and `scope`. The studio side is
   `packages/app/studio/src/ui/devices/PluginEditorContexts.tsx` (702 lines).
4. The house controls in `packages/app/studio/src/ui` split cleanly into drawing and host:
   1. Drawing only, no studio imports: `Knob`, `ParameterLabel`, `Column`, `NumberInput`, `Icon` (already in
      `@opendaw/studio-icons`), `ParameterToggleButton`, `EditWrapper`.
   2. Drawing plus a shared part: `Checkbox`, `Button` and `RadioGroup` use `ButtonCheckboxRadio` (RadioGroup also
      `TextTooltip`).
   3. Tied to studio overlays: `MenuButton` and `DropDown` (Menu, Layers), `ValueLabel` and `VolumeSlider`
      (Surface, FloatingTextInput, ValueTooltip), `RelativeUnitValueDragging` (dragging, flyout).
   4. Tied to studio state: `AutomationControl` (automation menu, `MIDILearning`, `MapTarget` frame, control source
      indicator).
   5. Their sass uses `@/colors` (8 files) and `@/mixins` (19 files).
5. The sandbox precedent works today: `ui/devices/script-view/ScriptViewFrame.tsx` and `view-runtime.js` run script
   views in a sandboxed frame with one `MessagePort`. Messages `edit`, `gesture`, `key`, `wheel`, `stream`,
   `param-enter` (value entry at x, y) and `param-menu` (the automation menu at x, y) already exist.

## 4. Every UI method, its layer and what it needs

Layers:

1. **F**: DefaultFactory builds the element (drawing in the plugin's realm), then calls behaviour.
2. **B**: behaviour, the host contract, attaches to a plugin element.
3. **O**: overlay, the host draws it above everything (menus, inputs, tooltips, dialogs, windows). In a frame it opens
   at coordinates, because the frame is a clip rect and nothing may draw outside it.
4. **P**: studio panel, a studio feature with its own data and services (library, TONE3000, grooves). Section 7.

"Plugins" counts the plugins whose editor uses the method.

| Method | Plugins | Today | New | Needs from the host |
|---|---|---|---|---|
| knob | 15 | ControlBuilder: Column, ParameterLabelKnob, AutomationControl | F | B `parameter` |
| toggle | 3 | ParameterToggleButton | F | B `parameter` |
| radioGroup | 11 | RadioGroup over EditWrapper | F | B `choice` |
| parameterDropDown | 1 | DropDown in AutomationControl | F | B `parameter`, O menu |
| dropDown | 2 | DropDown | F | O menu |
| canvas | 23 | CanvasPainter | F | nothing (frame local) |
| icon | 9 | studio-icons | F | nothing |
| parameterLabel | 19 | ParameterLabel, dragging or menu, AutomationControl | F | B `parameter`, O menu |
| valueLabel | 1 | ValueLabel | F | O input, edit |
| choiceLabel | 1 | ValueLabel.choice | F | O menu, edit |
| numberInput | 3 | NumberInput | F | edit |
| checkbox | 13 | Checkbox, Column, AutomationControl | F | B `parameter` or edit |
| button | 4 | Button | F | nothing |
| column | 6 | Column | F | nothing |
| volumeSlider | 1 | VolumeSlider, AutomationControl | F | B `parameter`, O flyout |
| menuButton | 5 | MenuButton | F | O menu |
| valueMenu | 1 | MenuButton | F | O menu |
| grooveButton | 3 | MenuButton, GrooveMenus | F | O menu with the groove entries (data from the host) |
| grooveMenu | 1 | MenuButton, GrooveMenus | F | same |
| sidechainButton | 2 | SidechainButton | F | O menu with `sidechainEntries` |
| parameterDrag | 1 | RelativeUnitValueDragging, AutomationControl | B | becomes `parameter` |
| automation | 5 | AutomationControl | B | becomes `parameter` without dragging |
| contextMenu | 4 | ContextMenu | B | O menu |
| tooltip | 6 | TextTooltip | B | O tooltip |
| sampleTarget | 1 | SampleSelector | B | O browser, file picker, drop |
| sampleDrop | 1 | DragAndDrop target | B | drag data forwarded into the frame |
| sampleSource | 1 | DragAndDrop source | B | a drag started in the frame continues in the studio |
| openMenu | 1 | Menu at anchor | O | coordinates instead of an anchor element |
| floatingInput | 3 | FloatingTextInput | O | coordinates |
| notify | 2 | RuntimeNotifier | O | `origin` becomes coordinates |
| dialog | 2 | Dialog with a child context | O | the body is a new frame |
| window | 1 | PluginWindows with a child context | O | the body is a new frame |
| deviceMenu | 6 | entries in the device menu | O | entries as data, actions by id |
| header | 1 | element in the device header | O | a frame cannot give the host an element, see section 6.6 |
| sidechainEntries | 1 | entries from studio state | data | proxy of entries |
| automationEntries | 1 | entries from the unit's tracks | data | proxy of entries |
| libraryMenu | 1 | SampleLibraryMenu entry | data | proxy of entries, stock only |
| soundfont | 1 | SoundfontControls | P | section 7 |
| neuralAmpModel | 1 | NamModelControls | P | section 7 |
| sampleDropZone | 1 | SampleDropZone | P | section 7 |
| grooveEditor | 1 | GrooveEditor | P | section 7 |

Result: 20 factory methods, 7 behaviours, 7 overlays, 3 entry providers, 4 studio panels. Today's `parameterDrag`
and `automation` merge into one `parameter` behaviour with options.

## 5. The behaviour contract (draft)

`context.ui` keeps only methods that take the plugin's element or open an overlay. Built in phase 2:

1. `parameter(element, parameter, options)`: a number by dragging (relative unit value, guide, Escape cancels), the
   value input on a double click and the wheel when the studio preference allows it, a boolean by a click, the value
   flyout, the automation and MIDI learn menu on right click, the control source indicator and the MIDI learn frame
   (`RelativeUnitValueDragging` and `AutomationControl`). `change: false` keeps only the menu, `flyout`,
   `automation`, `guide` and `offset` as named. One gesture is one undo step. It replaced `parameterDrag` and
   `automation` (eight calls, the same DOM). A boolean needs no `toggle` of its own.
2. `choice(element, target, value)`: a click sets `value` in one edit (radio groups, step buttons).
3. `menu(element, entries)`: a press opens the menu below the element, another closes it. MenuButton and `menu`
   share `MenuToggle`. `contextMenu(element, entries)` on right click as before.
4. `tooltip(element, text)`.
5. `sampleTarget`, `sampleDrop`, `sampleSource` as today.
6. Overlays keep an element as anchor (`openMenu`, `floatingInput`, `notify`): a frame's runtime turns the element
   into a point in the studio's coordinates before sending, so the contract does not change. `dialog` and `window`
   as today.
7. Shortcuts (`shortcuts.on`) and the clipboard (`clipboard.install`) stay element based, see section 6.5.

In the studio's DOM, `parameter` is today's `AutomationControl` plus `RelativeUnitValueDragging` around the element,
so the stock DOM does not change. In a frame, the runtime handles the pointer events locally and sends `gesture`,
`edit` and `param-menu` as script views do today.

## 6. Interfaces instead of studio objects (the proxies)

The context's types become interfaces of exactly what editors use (counted in the 143 files). The studio's objects
already have these members, so in the studio's DOM they are passed unchanged. In a frame, proxies implement them.

### 6.1 Parameter

`AutomatableParameterFieldAdapter` becomes `PluginEditorContext.Parameter<T>` with: `name`, `anchor`, `getValue`,
`setValue`, `setValueAt(value, position)` (Euclid, Surgeon), `getUnitValue`, `setUnitValue` (Corrode),
`getControlledValue` (68 uses, modulated value for displays), `getControlledUnitValue`, `getPrintValue` (Neon,
Korpus), `setPrintValue` (the value input of the behaviour), `valueMapping` (Korpus, Corrode, Vaporisateur, Sampler), `stringMapping` (Cubed, Korpus, Arpeggio, Sampler,
Guitar), `subscribe`, `catchupAndSubscribe`.

openDrum sorts parameters by `address.fieldKeys[0]`, the schema key. `parameters.key(name)` returns it, the address
stays hidden.

### 6.2 Field and pointer

1. `PrimitiveField` becomes `Value<T>`: `getValue`, `setValue`, `subscribe`, `catchupAndSubscribe`.
2. `PointerField` becomes `Pointer`: `fieldName`, `subscribe`, `catchupAndSubscribe`, `defer()` (Vocoder). Reading
   its target is `boxes.targetOf(pointer)` (a uuid) or `boxes.targetField(pointer)` (a field of the plugin's boxes, a
   Sampler group's zones), writing is `boxes.refer(pointer, uuid or field)`. The studio's own objects have these
   members, so nothing is wrapped.
3. Editors that use the graph directly are rewritten onto these:
   1. Sampler: `targetVertex` (6 places) compares vertices, it compares uuids then. `pointerHub.size()` becomes
      `boxes.collect(field).length`.
   2. Sampler deletes audio files no zone uses (`file.isAttached()`, `file.pointerHub.isEmpty()`, `file.delete()` in
      `SamplerZones.remove` and line 154). That is a box outside the plugin, so it becomes a host service, the same
      rule the script context's `writeSample` has ("a sample nothing uses any more goes").
   3. Sampler and Euclid read `box.address.uuid` and `address.toString()` for signatures and sorting. They use
      `boxes.uuidOf(box)`.

### 6.3 Box

`SchemaBox` and `DeviceSchemaBox` become `Box`: `name`, `field(name)` (Euclid, Sampler), `isAttached()` and `delete()`.
`delete` stays because the Sampler deletes zones without renumbering the others (`boxes.remove` renumbers). The uuid
is `boxes.uuidOf(box)`. The device box is `context.box` as today.

### 6.4 Project, services, theme

| Kind | Members | In a frame |
|---|---|---|
| Pushed values | `isPlaying`, `position`, `bpm`, `sampleRate` | observable values the host sends on change |
| Streams | `integers`, `floats`, `float`, `subscribeToNotes`, `isNoteOn` | the host sends the stream, as script views do |
| Queries on project state | `keyAt`, `chordAt`, `tempoAt`, `grooveName`, `sidechainLabel`, `audioFileSeconds`, `audioFile`, `padKey`, `noteName`, `nextBar`, `selectedNotes` | synchronous today, see below |
| Change notifications | `subscribeToKeys`, `subscribeToChords`, `subscribeToTempo`, `subscribeToUpdates`, `subscribeAudioFile` | messages |
| Actions | `override`, `audition`, `previewSample`, `stopPreview`, `exportNotes`, `savePreset` | messages |
| Inside an edit | `useSample` | must answer synchronously inside `edit`, see below |
| Async already | `sampleFrames`, all of `services`, `clipboard.readBytes` and `writeBytes`, `wasmWorker.call` | messages, unchanged API |
| Local | `theme` (CSS variables and font bytes as script views), `canvas`, `lifecycle`, `scope` | frame local |

Two hard spots:

1. **Synchronous queries.** `keyAt`, `chordAt` and `tempoAt` take any position. A frame cannot ask synchronously.
   Either the host mirrors the key track, chord track and tempo map into the frame (small data, changes rarely), or
   these become async. I recommend the mirror, it keeps the API and the stock editors unchanged.
2. **`useSample` inside an edit.** It returns a uuid of the project's audio file and creates the file box when
   missing, all inside the running transaction. In a frame the edit is recorded and sent. The runtime returns a
   fresh uuid at once and the host creates the file box with that uuid when it applies the transaction.
3. `audioFile(...).peaks.paint(context, ...)` draws with the studio's `PeaksPainter` into the plugin's canvas. In a
   frame the host sends the peak data and the DefaultFactory library carries the painter (it is in
   `@opendaw/lib-fusion`, pure).

### 6.5 Edits in a frame

1. The frame keeps a **replica of the plugin's own boxes** (the device box and the boxes its manifest declares),
   built from the schema the catalogue already carries, fed by box graph updates as the Live Room sync does. Reads
   (`getValue`, `collect`, `target`) stay synchronous.
2. `edit(procedure)` runs on the replica, records the updates and sends them as one transaction. The host checks
   every update (only the plugin's own boxes, schema field keys and types, value ranges, `__proto__` rejected, size
   capped) and applies it in one `editing.modify`. A rejected transaction rolls the replica back.
3. `mark`, `revert` and gestures map to the existing `gesture` message.
4. The clipboard: a sandboxed frame has no clipboard access. Cmd+C and Cmd+V are forwarded keys, the host calls the
   handler the frame registered (`install` sends the type, the frame answers `copy` and receives `paste`).
5. Shortcuts: the frame forwards keys it did not handle (as script views), the host resolves the plugin's declared
   shortcuts and sends the id back.

### 6.6 What a frame cannot give the host

1. `header(element)`: the Sampler puts its Editor button in the device header. In a frame this becomes a declared
   header button (label or icon, an action id), drawn by the host.
2. `deviceMenu`: entries become data with action ids, called back over the port.
3. Drag and drop: the studio's drag data lives in memory (`AnyDragData`). The host forwards a drag over the frame
   (type, sample, files) and the frame answers where it lands, as `locate` does today. A drag starting in the frame
   (`sampleSource`) asks the host to start the studio drag.

## 7. The four studio panels

`soundfont`, `neuralAmpModel`, `sampleDropZone` and `grooveEditor` are complete studio features inside one editor
each (Soundfont, Tone3000, Convolver, Zeitgeist). Each one is a view in plugin-ui, built from the same code in the
studio's DOM and in a frame, with two sources of data: the studio's own objects in the page, data the studio pushes
in a frame. Their menus are written once as `MenuEntry` lists, the page shows them as its menu items, a frame gets
them as data and sends a choice back as its index path. Overlaying studio panels on a frame was rejected.

1. Soundfont (`SoundfontControls`): the studio loads the soundfont and sends its name or loading progress, the preset
   and the number of presets, the library menu (stock, local, import) and the preset menu (`SoundfontMenus`).
2. NeuralAmp model (`NamModelControls`): the model's state moved into `NamModelState`, which both use. The studio
   browses TONE3000 and the hard drive and downloads, the frame sends the buttons and the step arrows as actions and
   gets the pack, the model's label, the arrows' state and the model menu. A frame may load no image from the
   studio, it gets TONE3000's logo as a data url.
3. Sample drop zone (`SampleDropZone`): built on `sampleTarget` and the audio file states of step 5. The studio sends
   a pointer's audio file right before the box update that changes it, so the editor finds it in the frame.
4. Groove editor (`GrooveEditor`, `GrooveDisplay`): the studio sends the groove's menus, values, its curve sampled
   over one cell and a stack's member names, and applies the frame's edits to the groove boxes, which are no boxes of
   the plugin. The frame builds the editor again when the groove or its type changes, as the page does. The groove
   parameters' mappings moved into `GrooveMappings` (studio-adapters), so a frame's labels print as the page's while
   dragging, a drag is one undo step.

Decided 2026-12-04: the example plugin is skipped. It would be a new stock plugin (a Rust crate, a permanent box
type, a way to hide it from the device browser). The four panels are checked in frames on the real devices instead.

## 8. Where the code goes

1. A new package `@opendaw/plugin-ui` (`packages/studio/plugin-ui`, name to confirm): the DefaultFactory and the
   drawing components of section 3.4 (Knob, ParameterLabel, Column, Checkbox, Button, RadioGroup,
   ButtonCheckboxRadio, NumberInput, ParameterToggleButton, the label part of ValueLabel and VolumeSlider) with their
   sass and the `colors` and `mixins` partials they use.
2. The studio imports them from there, so the studio's own editors (Tape, MIDI Output, Playfield, composites, every
   remaining device editor) keep using the same components, one copy.
3. Overlays stay in the studio (Menu, Layers, Surface, FloatingTextInput, ValueTooltip, TextTooltip), the behaviour
   calls them.
4. `PluginModules` hands `@opendaw/plugin-ui` to stock editors like lib-std, lib-jsx and lib-dom. A sandboxed editor
   bundles it into its frame build.

## 9. Phases

Each phase keeps the studio working and every stock editor identical (Chrome DOM compare of every editor against
dev, as in the device moves).

1. ~~**Interfaces.** `Parameter`, `Value`, `Pointer`, `Box` in `PluginEditorContext`, the studio passes its objects.
   Sampler, Euclid and openDrum move off `targetVertex`, `pointerHub`, `address` and `delete` (section 6.2), the
   audio file release becomes a host service. Acceptance: editors compile against the interfaces only, tests and
   DOM compare unchanged.~~
2. ~~**Behaviour.** `parameter`, `toggle`, `choice`, `menu` and the overlay methods at coordinates. The studio builds
   them from AutomationControl and RelativeUnitValueDragging. Acceptance: a test editor with its own elements gets
   drag, menu, MIDI learn and flyout.~~
3. ~~**DefaultFactory.** The package of section 8, the 20 factory methods rebuilt as DefaultFactory functions on top
   of the behaviour, the stock editors switch from `ui.knob(...)` to `factory.knob(...)` with
   `const factory = DefaultFactory.of(context)`. The factory methods leave `ui`, the context gains `isParameter`,
   `isValue`, `grooveEntries` and `grooveName`. The moved components reach the studio's overlays (tooltips, value
   flyout, text input, wheel preference) through `UiHost`, which the studio installs at boot. Acceptance: DOM compare
   identical for all 46 editors.~~
4. ~~**Frame transport.** The runtime in a sandboxed frame: replica, edits, gestures, overlays at coordinates, pushed
   values and streams, mirrored key, chord and tempo data, keys, clipboard, drag forwarding. Acceptance: Fold,
   Waveshaper and Euclid run in a frame on dev with the same editor source and behave as in the DOM.~~
5. ~~**Studio panels** (section 7): each panel a shared view in plugin-ui, fed by the studio's objects in the page
   and by pushed data in a frame. Acceptance: each panel works in a frame as it does in the studio's DOM (Soundfont,
   Tone3000, Convolver, Zeitgeist).~~

Phase 4 is step 9 of plans/opendaw-plugins.md (sandboxed editors). Phases 1 to 3 change nothing visible.

### 9.1 Phase 4 in steps

Every step keeps stock editors in the studio's DOM. A debug setting (Settings, Debug, "Plugin editors in a frame",
off) shows every plugin editor in a frame instead, so dev can compare both with the same editor source.

1. **Frame and runtime.** `CanvasPainter` moves out of studio-core (plugin-ui needs nothing of it). A new package
   `@opendaw/plugin-frame` (`packages/studio/plugin-frame`) holds the frame runtime, built by esbuild into one script
   with lib-std, lib-jsx, lib-dom, lib-box, lib-dsp and plugin-ui. The studio's `PluginFrame` builds the `srcdoc`
   (the CSP of script views plus `blob:` for scripts, so the runtime loads editor.js with `PluginModules` as the studio
   does), hands over the port, the studio's CSS variables, its global stylesheet and the fonts, and sizes the frame to
   what the editor draws. Acceptance: Fold shows in a frame with its values, no console errors.
2. **Replica and edits.** The frame keeps the device box and the plugin's own boxes in a `BoxGraph` built from the
   catalogue's schema. The host sends them as `UpdateTask`s (as `SyncSource` does for the engine), filtered to those
   boxes, pointers out of them kept as addresses. `edit` runs on the replica, records the tasks and sends them as one
   transaction. The host checks them (only these boxes, existing fields of the right type, numbers in range, no
   `__proto__`, size capped) and applies them in one `editing.modify`, a rejected one rolls the replica back. `mark`
   and `revert` are the gesture messages. Parameters read the replica, the controlled value and the control sources
   are pushed. Acceptance: Fold's knobs and radio group change the device, undo and automation show in the frame.
3. **Behaviour and overlays.** In the frame `ui.parameter` drags locally and asks the host for the value input, the
   flyout and the automation menu at coordinates. `menu`, `openMenu` and `contextMenu` send entries as data, the host
   draws the menu and calls back the chosen id. `UiHost` of the frame sends tooltips and text inputs at coordinates.
   Keys the frame does not take and the wheel go to the studio. Acceptance: Waveshaper in a frame behaves as in the
   DOM, its equation menu included.
4. **Project mirror.** Pushed values (`isPlaying`, `position`, `bpm`, `sampleRate`), streams (`integers`, `floats`,
   `float`), the key track, chord track and tempo map mirrored with their notifications, `noteName`, `nextBar` from the
   mirrored meter, `subscribeToUpdates`, `exportNotes` and `selectedNotes` as messages, groove entries and names as
   data, the clipboard and shortcuts as forwarded keys (section 6.5). Acceptance: Euclid in a frame behaves as in the
   DOM.
5. What no acceptance editor uses throws "not available in a frame yet" until it is built: drag and drop (section 6.6),
   dialogs and windows (a new frame each), `header`, `deviceMenu`, `wasmWorker`, `services`, `scope`, the four panels
   (phase 5).

Status 2026-12-04: steps 1 and 2 work in Chrome. Fold shows in a frame, its knobs drag and its radio group sets the
oversampling, each change is one undo step of the studio and undo and redo reach the frame. With the setting off all 47
editors render the DOM of phase 3 and every studio stylesheet compiles byte identical. `CanvasPainter` moved into
lib-dom, `DisplayPaint`, the theme and `RelativeUnitValueDragging` into plugin-ui, so the studio and a frame share them.

Status step 3: Waveshaper works in a frame. Its dropdown opens the studio's menu below the frame's button and the chosen
entry runs in the frame, a right click on a knob shows the automation and MIDI learn menu, Create Automation lights the
control source ring, a double click types a value in the studio's text input, keys pressed in the frame reach the
studio's shortcuts (undo) and unused wheel events scroll the device panel. Menus travel as data with action ids, the
studio closes a menu before it triggers the chosen entry, so the frame keeps the actions of the last closed menu.
The control source ring moved into plugin-ui (`ControlSourceIndicator`, same class prefix, CSS byte identical).
Open: MIDI learn map mode (ring and click to map) is not mirrored into a frame yet.

Status step 4: Euclid works in a frame. The studio pushes the transport and the next bar, the key, chord and tempo tracks
(the frame evaluates them with the same lib-dsp code), the unit's note names, whether it has a notes track and the
selected notes, the groove pointers' names and choice menus (a chosen entry goes back as its index path) and an update
tick once per frame. Streams open and close by id. Clipboard writes and reads go through the studio, which relays its
entry of a watched type so a menu knows at once whether it can paste. The plugin's shortcuts arrive with init and match
in the frame's own ShortcutManager. Checked in Chrome: lanes, patterns, the groove menu, the playing step, copy and paste
of a pattern, Export to Note Region and the delete-lane shortcut. The studio's selected notes, note names and note
export moved into `PluginProjectQueries`, the clipboard's shape check into `ClipboardPayload.sameShape`, and
`CssUtils.calc` evaluates without `Function`, which a frame's content security policy forbids. 38 of 47 editors load in
a frame. Still throwing: `ui.deviceMenu` (Cubed, Neon, Stereo Tool, Convolver, Tubular), `ui.grooveEditor` (Zeitgeist),
`project.audioFileSeconds` (Convolver), `ui.neuralAmpModel`, `ui.sampleTarget` (Nano), `ui.header` (Sampler),
`ui.soundfont`, `scope` (Tubular).

Status step 5 (done): the device menu (entries sent when they change, actions by id), the header button (drawn
by the studio with the element's text, its click clicks the element), `notify`, `scope`, sidechain labels and sources
(choosing one refers the replica's pointer in one edit, the studio checks the source is one it offers), audio files
(name, length, frames, peaks drawn by lib-fusion in the frame, loading states while watched), `automationEntries`,
`override`, `audition`, sample preview, `savePreset`, `padKey`, the unit's notes, `services.select`, drops (the studio
tells what it drags, desktop files arrive in the frame), `sampleTarget`, `sampleSource`, `libraryMenu`, `useSample`,
`releaseSample` and `refer` to an audio file (sent with the edit, the studio makes and releases the files in the same
undo step), `sampleFrames` and the sample services. 43 of 47 editors load in a frame, the four missing ones need the
studio panels of phase 5 (Zeitgeist, Convolver, NeuralAmp, Soundfont).

Dialogs and windows are views, like a WebCLAP's GUI: an export of the editor module, built in a frame of its own
with a replica of the same boxes. `ui.window` takes the export itself (the Sampler exports `SamplerZoneEditor`).
`ui.dialog(head, view, input, receive)` is the new form: the view returns its body and its buttons, `input` and
what it sends are JSON, the studio draws headline and buttons. The old form with a closure stays for the page, a
frame refuses it. Cubed's randomizer and Tubular's audition moved to views. The studio's icon symbols go into every
frame's document. `development` tells an editor it runs in a development build (localhost, dev), frames get it from the studio. Tubular's audition (a developer tool) stays greyed out in a frame, a frame cannot fetch its banks. `wasmWorker` runs in the studio, the frame relays calls, aborts and terminate. `services.soundfontReader` returns a synchronous parser a frame cannot have, the new `services.readSoundfont(buffer)` reads in the studio (the Sampler uses it). The frame installs a RuntimeNotifier whose info, approve and progress the studio shows. A sandboxed frame cannot show a file picker: `services.openFiles` and `services.saveFile` show the studio's (types as `FileType`, checked when they come from a frame), the 8 calls of Cubed, Neon, Sampler and Tubular use them.

Status phase 5 (done): the four panels work in a frame. Checked in Chrome with the setting on: the Convolver loads an
impulse response from the library menu, shows its name and duration and removes it; the Soundfont loads a stock
soundfont and chooses presets; the Tone3000 device shows its panel, the model menu and opens TONE3000's selection; the
Zeitgeist drags its amount (one undo step), switches to Random (roughness, steps, seed typed) and to Stack (a member
added and removed). With the setting off each panel and the grooves panel look as before. Every editor of the test
project "Editor DOM Compare" (46 devices) loads in a frame without an error, "not available in a frame yet" is gone. Not checked in a frame:
stepping through a TONE3000 pack (needs a downloaded pack), reordering stack members by drag.

## 10. Not in this plan

1. The plugin's script, migrate and import modules also run in the studio's realm today. Their trust for third
   parties is a question of its own.
2. Editor sizes in px instead of em (plans/opendaw-plugins.md step 5.5).

## 11. Open checks

1. A worker from a sandboxed frame (`wasmWorker`, the openDrum display renderer): allowed from an opaque origin with
   a blob or data URL, to be confirmed with the CSP of script views.
2. Pointer lock while dragging a knob inside a frame needs `allow-pointer-lock` in the sandbox. To confirm it does not
   widen anything else.
3. File pickers: a host dialog for every file the editor asks for (`services.importFiles` already is one).

## 12. Decisions (André, 2026-12-04)

1. The package is `@opendaw/plugin-ui` in `packages/studio/plugin-ui`.
2. The factory methods leave `ui` entirely (phase 3), no thin wrappers.
3. Key track, chord track and tempo map are mirrored into a frame, `keyAt`, `chordAt` and `tempoAt` stay synchronous.
4. The four studio panels are built right after phase 4 as shared views (section 7), checked on the real devices, no
   example plugin.
5. The moved components reach overlays through a host registry (`UiHost`), the studio installs its own, a frame's
   runtime installs one that sends coordinates.
