---
title: The Editor
group: Guide
order: 10
---

# The Editor

The editor draws the controls area of a device. The host draws everything around it: the frame, the header with
the device's name, icon and menu, and the meter. A plugin without an editor gets the generic controls, a knob for
every number parameter and a button for every switch.

The editor is a TypeScript module named by `"editor"` in plugin.json (`"editor": "editor.js"`). The kit builds it
from `editor/index.tsx`. Its default export is a function from the editor's context to an element:

```tsx
import css from "./Editor.sass?inline"
import {createElement} from "@opendaw/lib-jsx"
import {Html} from "@opendaw/lib-dom"
import type {PluginEditorContext} from "@opendaw/studio-adapters"
import {DefaultFactory} from "@opendaw/plugin-ui"

const className = Html.adoptStyleSheet(css, "GainEditor")

export default (context: PluginEditorContext): HTMLElement => {
    const factory = DefaultFactory.of(context)
    const gain = context.parameters.number("gain")
    return (
        <div className={className}>
            {factory.knob(gain)}
        </div>
    )
}
```

The function runs once per device editor. The controls area is 192 px tall. The element takes the width it needs,
the device grows with it.

## Where the editor runs

An installed plugin's editor always runs in a sandboxed frame: an iframe with scripts only, no network, no storage,
no access to the studio's page. The context is the same object there. The frame sends what the editor asks for to
the studio, the studio checks it and answers. Some rules follow from this:

1. Dialogs, windows, menus the editor opens itself, file pickers, text inputs and `services.select` need a user
   gesture. Call them from a click, a key press or a menu entry's action. A request without a gesture is refused.
2. `context.ui.recordSample` also needs a gesture.
3. `context.ui.dialog` takes the view form in a frame, and the view and a window's content must be exports of the
   editor module (see [Dialogs and windows](#dialogs-and-windows)).
4. At most one modal (a dialog, a select, a notification asking for an answer) is open per frame.

Stock plugins run their editor on the studio's page. Write every editor for the frame.

## JSX and modules

The kit compiles TSX with `createElement` from `@opendaw/lib-jsx` as the JSX factory. Import `createElement` in every
file that uses JSX. An element in JSX is a plain DOM element, typed by its binding:

```tsx
const label: HTMLElement = <span className="label"/>
const canvas: HTMLCanvasElement = <canvas/>
```

Four libraries are shared: `@opendaw/lib-std`, `@opendaw/lib-jsx`, `@opendaw/lib-dom` and `@opendaw/plugin-ui`. The
build leaves them out of editor.js and the host hands over its own instances when it loads the module. A second copy
would not share state with the studio (the controls of plugin-ui rely on that). Everything else the editor imports
is bundled into editor.js: your own files and libraries like `@opendaw/lib-dsp`. Types from `@opendaw/studio-adapters`
are imported with `import type`, they leave nothing in the bundle.

## Styles

Styles live in a sass file next to the editor, imported as a string with `?inline` and installed with
`Html.adoptStyleSheet`. The top selector `component` stands for the class it returns:

```sass
component
  display: grid
  grid-template-columns: auto 1fr
  gap: 4px
  padding: 4px 8px
  canvas
    width: 120px
    height: 64px
```

```tsx
import css from "./Editor.sass?inline"
import {Html} from "@opendaw/lib-dom"

const className = Html.adoptStyleSheet(css, "TremoloEditor")
```

The editor's root element is 192 pixels high, like every device, and its width is `min-content`: the frame takes
the width the root reports. A row of knobs measures right, but a grid or flex layout with `auto` tracks can report
less than its controls need, and they overlap. Give such a root `width: max-content`, or fixed track sizes. The grid and the controls of the stock devices are in
[House Design](./11-house-design.md).

The `editor/env.d.ts` of the template declares the `*.sass?inline` module for the type checker. The frame carries the
studio's fonts, colours and CSS variables, so the house controls look the same as in the stock devices.

## Parameters

A parameter is an automatable field of the device box: a `float32`, `int32` or `bool` field whose pointer rules
accept `Automation` (see [schema.json](./05-schema-json.md)). `context.parameters.number(path)` and
`context.parameters.boolean(path)` return it as a `PluginEditorContext.Parameter`. The path is the field's schema
name, with dots into nested objects (`"highPass.frequency"`). `context.parameters.key(path)` returns its schema
key, for an order that follows the schema.

```tsx
const rate = context.parameters.number("rate")
const bypass = context.parameters.boolean("bypass")
```

A parameter has two values. `getValue` is the stored value. `getControlledValue` is the value with automation and
modulation applied, the one a display draws. `getUnitValue` and `getControlledUnitValue` map them to 0 to 1 with the
parameter's `valueMapping`. `getPrintValue` returns the text and unit the studio shows, `stringMapping` prints and
parses it. `name` is the name the studio shows, `anchor` is where a knob's arc starts.

`subscribe` notifies on every change, `catchupAndSubscribe` calls at once and then on every change. Both notify for
automation and modulation as well:

```tsx
lifecycle.own(rate.catchupAndSubscribe(display.update))
```

`setValue`, `setUnitValue` and `setPrintValue` write the value. They only work inside `context.edit`.
`setValueAt(value, position)` makes the change take effect at a position, for example at `context.project.nextBar()`,
the next bar while playing. Without a position it takes effect at once.

## Fields and edits

Fields without automation are plain fields. `context.fields.number(name)`, `context.fields.boolean(name)` and
`context.fields.string(name)` return a `PluginEditorContext.Value`, an observable value with `getValue`, `setValue`,
`subscribe` and `catchupAndSubscribe`. `context.fields.pointer(path)` returns a `PluginEditorContext.Pointer`, the
path takes names and array indices (`"patterns.3.groove"`). Each takes the plugin's own box as a second argument to
read that box's fields instead of the device's. `fieldName` is the field's name in the schema.

Every write to the project happens inside `context.edit`. One call is one undo step:

```tsx
const seed = context.fields.number("seed")
context.edit(() => seed.setValue(Math.floor(Math.random() * 999999)))
```

Write all changes of one user action inside one `edit`, never one `edit` per item in a loop.

A drag changes a value many times. Pass `false` as the second argument to join each change to the step before it,
then call `context.mark()` when the drag ends. `context.revert()` drops the edits since the last mark, for a cancelled
drag:

```tsx
const drag = (value: number): void => context.edit(() => position.setValue(value), false)
const release = (): void => context.mark()
const cancel = (): void => context.revert()
```

The house controls and the host's behaviours below write inside an edit themselves.

## The house controls

`DefaultFactory.of(context)` returns a `DefaultFactory`, the studio's own controls drawn by `@opendaw/plugin-ui` and
changed through the host. Each control has the automation menu and MIDI learn when it shows a parameter, and every
change is one undo step.

### Knobs, sliders and labels

- `factory.knob(parameter, options)` is the house knob with the parameter's name above it and its value below.
  `label` replaces the title, `anchor` the start of the arc, `color` the colour of the title, `offset` moves it
  down by that many em, `guide` sets how dragging snaps.
- `factory.volumeSlider(parameter, options)` is the house volume slider of a decibel parameter, `markers` long or
  short at a decibel.
- `factory.parameterLabel(parameter, options)` shows the value as a framed label. A number is dragged and typed (with
  `flyout`), a boolean toggles on a click, `menu` names a number's values to choose from. `automation: false` leaves
  out the automation menu.
- `factory.valueLabel(spec, observe)` is a plain number, not a field: you give `min`, `max`, `step`, `print`, an
  optional `parse`, `get` and `set` in a `PluginEditorContext.ValueLabel`. The host wraps `set` in an edit. `observe`
  tells the label when to redraw, for example `project.subscribeToUpdates`.
- `factory.choiceLabel(spec, observe, options)` chooses one of `names` from a menu (a `PluginEditorContext.ChoiceLabel`).
  While `available` says false, the menu shows `unavailable`.
- `factory.numberInput(target, options)` is a typed number of a field, a parameter or a model of your own, with
  `step`, `maxChars`, `min`, `max`, `guard` and `strings` (a `StringMapping` that shows and reads the value).

```tsx
const factory = DefaultFactory.of(context)
const {parameters, fields} = context
return (
    <div className={className}>
        {factory.knob(parameters.number("drive"), {color: "orange"})}
        {factory.parameterLabel(parameters.number("mode"), {menu: ["Soft", "Hard", "Fold"]})}
        {factory.numberInput(fields.number("length"), {maxChars: 2, min: 1, max: 64})}
    </div>
)
```

### Switches and choices

- `factory.toggle(parameter)` is a switch of a boolean parameter.
- `factory.checkbox(target, content, options)` shows a boolean field, parameter or model as text or an icon
  (`{icon: "Checkbox"}`). With `title` it becomes a labelled column like a knob, `rows` sets its rows.
- `factory.radioGroup(target, choices, options)` picks one of `choices` for a parameter, a field or a model. A
  `PluginEditorContext.Choice` shows its `label`, an `icon` of the studio or an `element` of your own, with an
  optional `tooltip`.
- `factory.parameterDropDown(parameter, names)` chooses an integer parameter's value from a menu of `names`.

For a boolean parameter, `toggle` is the house switch, with the automation menu. `checkbox` with `title` fits into a
row of knobs, labelled like them. `radioGroup` shows the `choices` you pass, it does not read the parameter's
`labels`, so a choice of names repeats them.
- `factory.dropDown(field, values, options)` chooses one of `values` for a string field.

```tsx
{factory.radioGroup(fields.number("overSampling"), [
    {value: 0, label: "2"}, {value: 1, label: "4"}, {value: 2, label: "8"}
])}
{factory.checkbox(parameters.boolean("invert"), {icon: "Checkbox"}, {framed: false, activeColor: "red", title: "Inv"})}
```

A model of your own, a `DefaultObservableValue` from lib-std, works with `radioGroup`, `numberInput`, `checkbox` and
`dropDown` for state that is not stored in the project, such as the page a sequencer shows:

```tsx
const page = lifecycle.own(new DefaultObservableValue<int>(0))
factory.radioGroup(page, [0, 1, 2, 3].map(value => ({value, label: String(value + 1)})), {framed: false})
```

### Buttons and menus

- `factory.button(content, onClick, options)` is a button with text, an icon or an element of your own.
- `factory.menuButton(label, entries, options)` opens a menu of `entries` on a press.
- `factory.valueMenu(text, entries, observe)` is a menu shown as a value label.
- `factory.icon(name)` is one of the studio's icons by its name, coloured by the CSS colour of its parent.
- `factory.column(title, content, options)` is the house column: a title above a control, the rows of a knob by
  default (`DefaultFactory.KnobRows`).

```tsx
{factory.button({icon: "Random"}, () => context.edit(() => seed.setValue(seed.getValue() + 1)), {tooltip: "Reseed"})}
```

### Grooves, sidechains and canvases

- `factory.grooveMenu(pointer, observe)` and `factory.grooveButton(pointer, label, options)` choose the groove a
  pointer field of type `Groove` refers to. See [Grooves](./12-samples-soundfonts-in-the-editor.md#grooves).
- `factory.sidechainButton(pointer)` chooses the output a `SideChain` pointer listens to. See
  [Sidechain](./12-samples-soundfonts-in-the-editor.md#sidechain).
- `factory.canvas(paint)` is a canvas the factory draws with `paint` (see [Canvases](#canvases-and-the-theme)).

## Behaviours for your own elements

The factory covers the common controls. For an element of your own, `context.ui` gives it the studio's behaviour.
Each returns a `Subscription` or the element, own it with the lifecycle.

- `ui.parameter(element, parameter, options)` makes the element change a parameter: a number by dragging, the wheel
  and typing, a boolean by a click, with the value flyout and the automation and MIDI learn menu. `change: false`
  keeps only the menu, `automation: false` leaves it out, `offset` draws the automation frame further out.
- `ui.choice(element, target, value)` sets `value` on a click, in one edit.
- `ui.menu(element, entries)` opens a menu below the element on a press.
- `ui.openMenu(anchor, entries)` opens a menu below an anchor at once, for a table cell choosing a value.
- `ui.contextMenu(element, entries, exclusive)` opens a menu on a right click. `entries` gets the pointer position.
  `exclusive` keeps the menus of the elements around it closed.
- `ui.automationEntries(parameter)` returns Create Automation or Remove Automation, for your own menus.
- `ui.tooltip(element, text)` shows a tooltip while the pointer rests on the element.
- `ui.floatingInput(anchor, value, options)` shows the studio's text input. It resolves with the typed text and
  rejects when cancelled.
- `ui.isParameter(target)` and `ui.isValue(target)` tell a parameter and a plain field from a model of your own.

```tsx
const tile: HTMLElement = <div className="tile">Off</div>
lifecycle.ownAll(
    ui.choice(tile, parameters.number("pattern"), -1),
    ui.tooltip(tile, () => "Stops the pattern"),
    ui.contextMenu(tile, () => ui.automationEntries(parameters.number("pattern")))
)
```

```tsx
const editLevel = (anchor: HTMLElement): void => {
    ui.floatingInput(anchor, String(level.getValue()), {unit: "%", numeric: true}).then(text => {
        const value = Number.parseFloat(text)
        if (Number.isFinite(value)) {context.edit(() => level.setValue(value / 100))}
    }, EmptyExec)
}
```

A menu is a list of `PluginEditorContext.MenuEntry`: a `label`, an `action`, `checked`, `selectable: false` to
disable it, `separatorBefore`, an `icon`, `children` for a submenu, `header` for a header row with an icon and a
colour, and `shortcut` naming one of the plugin's shortcuts to show beside the label.

## The device's menu and header

`ui.deviceMenu(entries, options)` adds entries to the menu in the device's header, before the studio's entries or
after them with `last: true`. An action of a device menu entry counts as a user gesture, so it may open a dialog or a
file picker:

```tsx
ui.deviceMenu(() => [{
    label: "Reverse", separatorBefore: true, action: () => context.edit(() => {
        const start = parameters.number("sampleStart").getValue()
        parameters.number("sampleStart").setValue(parameters.number("sampleEnd").getValue())
        parameters.number("sampleEnd").setValue(start)
    })
}], {last: true})
```

`ui.header(element)` places an element in the device's header beside its name. It is reserved for the button that
opens the plugin's bigger editor window: parameters and mode switches like Mono and Poly go into the body. Call `deviceMenu` and `header` on the editor's own context, not on a scope's or a window's.

`ui.notify(message, icon, origin)` shows the studio's notification, placed at `origin` when given.

## Dialogs and windows

`ui.dialog(head, view, input, receive)` opens a modal dialog. The view is a function the editor module exports. It
builds the dialog's body with a context of its own from `input` (a JSON value), and hands values back with `send`,
which arrive at `receive`. A `PluginEditorContext.DialogButton` closes the dialog with the `close` it gets:

```tsx
import {DefaultObservableValue, JSONValue, Procedure} from "@opendaw/lib-std"

export const RenameView = (context: PluginEditorContext, input: JSONValue,
                           send: Procedure<JSONValue>): PluginEditorContext.DialogBody => {
    const name = new DefaultObservableValue<string>(typeof input === "string" ? input : "")
    const field: HTMLInputElement = <input value={name.getValue()}/>
    field.oninput = () => name.setValue(field.value)
    return {
        element: <div className="rename">{field}</div>,
        buttons: [
            {text: "Cancel", action: close => close()},
            {text: "Ok", primary: true, action: close => {
                send(name.getValue())
                close()
            }}
        ]
    }
}

export default (context: PluginEditorContext): HTMLElement => {
    const label = context.fields.string("label")
    const button = DefaultFactory.of(context).button("Rename", () =>
        context.ui.dialog({headline: "Rename", icon: "Pencil"}, RenameView, label.getValue(), value => {
            if (typeof value === "string") {context.edit(() => label.setValue(value))}
        }))
    return <div className={className}>{button}</div>
}
```

In a frame the dialog runs in a frame of its own, so the view must be an export of the editor module. `growWidth`
in the `PluginEditorContext.DialogHead` lets the dialog grow with its content. The other form,
`ui.dialog(spec, content)` with the buttons in a `PluginEditorContext.Dialog` and a content function, works only on
the studio's page (stock plugins). Use the view form.

`ui.window(spec, content)` opens the plugin's window of this device, with a title, an icon and a size. The window
closes with the device or the project. `content` builds it with a context of its own, it too must be an export of
the editor module:

```tsx
export const ZoneWindow = (context: PluginEditorContext): HTMLElement => <div className={windowClass}>...</div>

export default (context: PluginEditorContext): HTMLElement => {
    const open = (): void => context.ui.window({title: "Zones", icon: "Waveform", width: 960, height: 540}, ZoneWindow)
    context.ui.header(DefaultFactory.of(context).button("Editor", open, {framed: false, color: "green"}))
    return <div className={className}/>
}
```

A dialog or a window cannot open another dialog or window.

`context.services.select(spec)` is a dialog choosing one of `choices`, it resolves with the chosen value or none:

```tsx
const choice = await context.services.select({
    headline: "Import", message: "Choose the preset to import.",
    choices: names.map((text, value) => ({text, value})), okText: "Import"
})
choice.ifSome(index => context.edit(() => preset.setValue(index)))
```

## Canvases and the theme

`factory.canvas(paint)` returns a `PluginEditorContext.Display`: its `element` to place and `update` to draw it again
at the next frame. `paint` gets a `PluginEditorContext.Canvas` in device pixels: `context`, `devicePixelRatio`,
`width` and `height`. The canvas also draws again when its size changes. Set its size in the stylesheet.

`context.theme` gives the studio's colours and fonts: `color(name, opacity, brightness)` by a colour name of the
studio, `display(opacity)` the stroke of a display, `displayFill()` its fill for dots and marks, `grid(opacity)` its
grid, `font(size, weight)` the house font for a canvas.

```tsx
const {lifecycle, parameters, theme} = context
const rate = parameters.number("rate")
const depth = parameters.number("depth")
const display = factory.canvas(({context: graphics, devicePixelRatio, width, height}) => {
    graphics.beginPath()
    for (let x = 0; x <= width; x++) {
        const gain = 1.0 - depth.getControlledValue() * 0.5
            * (1.0 - Math.cos(x / width * rate.getControlledValue() * Math.PI * 2.0))
        const y = height * (1.0 - gain)
        if (x === 0) {graphics.moveTo(x, y)} else {graphics.lineTo(x, y)}
    }
    graphics.lineWidth = devicePixelRatio
    graphics.strokeStyle = theme.display(0.75)
    graphics.stroke()
})
lifecycle.own(rate.catchupAndSubscribe(display.update))
lifecycle.own(depth.catchupAndSubscribe(display.update))
```

## Reading the project

`context.project` reads the project around the device. It never writes, except where noted.

### Transport and tempo

`isPlaying`, `position` (the playhead in ppqn) and `bpm` are observable values. `tempoAt(position)` returns the tempo
at a position, `subscribeToTempo` notifies when the tempo map changes. `nextBar()` returns the next bar while playing
and none when stopped. `sampleRate` is the rate the studio's audio runs at.

```tsx
lifecycle.own(project.position.subscribe(() => playhead.update()))
```

### Key, chords and notes

`keyAt(position)` returns the key of the project's key track, `chordAt(position)` the chord of the chord track or
none. `subscribeToKeys` and `subscribeToChords` notify when they change. `isNoteOn(key)` tells whether the unit plays
a note now, from its input or its playing regions, `subscribeToNotes` notifies when a note starts or stops.
`noteName(note)` returns the name the unit's input gives a note (a Playfield pad), `padKey()` the key of the
Playfield pad the device plays on. `subscribeToUpdates` notifies once per frame after any edit of the project.

### Broadcasts from the DSP

The DSP sends values to the editor through broadcasts it binds with `bind_broadcast`, `bind_broadcast_float` and
`bind_broadcast_int_array` (see [The DSP](./06-dsp.md)). The editor receives them on the device's address, extended
by a key:

- `project.floats(key, procedure)` receives an array of floats.
- `project.integers(key, procedure)` receives an array of integers.
- `project.float(key, procedure)` receives a single float, such as a phase.

Pass `undefined` as the key for the device's own address, which carries the peaks of an audio effect.

```tsx
lifecycle.own(project.floats(1001, positions => {
    playheads.width = playheads.clientWidth
    for (const position of positions) {
        if (position === -1) {break}
        drawPlayhead(position)
    }
}))
```

`project.override(key, value)` sends a transient value to the DSP, which reads it with `observe_field(&[key])` at a
key that is no field of the schema. It is not stored and leaves no undo step, for a string plucked while it is tuned.

### Playing and storing

`audition(pitch, velocity, duration)` plays a note on the device's unit. It returns a `Terminable` that ends the note,
or ends it after `duration` in ppqn. `savePreset({uuid, name, description})` stores the unit, without its effects,
as a local instrument preset of this plugin.

`exportNotes(name, duration, notes, target)` writes a note region at the playhead, or a clip in the first free slot
with `target: "clip"`, in one edit. It returns false when the unit has no notes track. `selectedNotes()` returns the
notes of the first selected note region or clip as `PluginEditorContext.Notes` (`kind`, `duration`, `notes`), each a
`PluginEditorContext.Note` with `position`, `duration`, `pitch` and `velocity`:

```tsx
ui.deviceMenu(() => [{
    label: "Export to Note Region", action: () => {
        if (!project.exportNotes("Pattern 1", 3840, notesOf(0))) {ui.notify("The track has no note lane", "Warning")}
    }
}, {
    label: "Import Selected Region", selectable: project.selectedNotes().nonEmpty(),
    action: () => project.selectedNotes().ifSome(({duration, notes}) => context.edit(() => writePattern(notes, duration)))
}])
```

## The plugin's own boxes

A plugin can declare more box types in schema.json and keep them in a collection field of the device, such as the
lanes of a sequencer. `context.boxes` works on them. A box is a `PluginEditorContext.Box` with its type `name`,
`field(name)`, `isAttached()` and `delete()`.

- `boxes.collect(field)` returns the boxes pointing into a collection field, in their index order.
- `boxes.append(name, field, procedure)` makes a new box of one of the plugin's types after the others, `procedure`
  sets its fields.
- `boxes.move(box, index)` moves a box and renumbers the others.
- `boxes.remove(box)` deletes a box, the others close the gap. `box.delete()` deletes it without renumbering.
- `boxes.uuidOf(box)` returns its uuid as text.
- `boxes.targetOf(pointer)` returns the uuid of the box a pointer refers to, `boxes.targetField(pointer)` the field
  of the plugin's boxes it refers to.
- `boxes.refer(pointer, target)` refers a pointer to a box by uuid or to a field, `undefined` refers it to nothing.
  `pointer.defer()` does the same.

All writes happen inside `context.edit`:

```tsx
const lanesField = context.box.field("lanes").unwrap("lanes")
const lanes = (): ReadonlyArray<PluginEditorContext.Box> => context.boxes.collect(lanesField)
const addLane = (): void => context.edit(() => {
    context.boxes.append("acme.steps:LaneBox", lanesField, lane => context.fields.number("note", lane).setValue(60))
})
const removeLane = (lane: PluginEditorContext.Box): void => context.edit(() => context.boxes.remove(lane))
const noteOf = (lane: PluginEditorContext.Box): number => context.fields.number("note", lane).getValue()
```

New devices can start with boxes listed in `createBoxes` of plugin.json (see [plugin.json](./04-plugin-json.md)).

## The clipboard

`context.clipboard` uses the studio's clipboard. Entries of the plugin's own types carry JSON.

- `clipboard.write(type, data)` puts an entry on the clipboard.
- `clipboard.pastable(type, valid)` tells a menu whether its paste entry has something to paste.
- `clipboard.paste(type, valid, apply)` applies the entry when it has the shape `valid` tests.
- `clipboard.install(element, type, valid, handler)` handles Cmd+C and Cmd+V while the element holds the focus. Give
  the element a `tabIndex` so it can take the focus.
- `clipboard.matches(template, value)` tells whether a value has the shape of a template, a quick `valid`.
- `clipboard.writeBytes(type, data)` and `clipboard.readBytes(type)` put an entry of the plugin's binary format on
  the system clipboard and read it back.

`valid` is a `PluginEditorContext.Valid` type guard. Never trust clipboard data without it:

```tsx
type Lane = ReadonlyArray<number>
const LaneType = "acme.steps.lane"
const isLane = (value: unknown): value is Lane => Array.isArray(value) && value.every(entry => typeof entry === "number")
lifecycle.own(clipboard.install(list, LaneType, isLane, {
    canCopy: () => focused().nonEmpty(),
    copy: () => focused().map(valuesOf),
    paste: values => focused().ifSome(lane => context.edit(() => applyValues(lane, values)))
}))
```

## Shortcuts

Keyboard shortcuts are declared in plugin.json under `"shortcuts"`, so the studio lists them and the user can rebind
them. Each has a `code` (a `KeyboardEvent.code` or `"DeleteAction"`), optional `ctrl`, `shift` and `alt`, and a
`description`:

```json
"shortcuts": {
    "delete-lane": {"code": "DeleteAction", "description": "Delete the focused lane"}
}
```

`context.shortcuts.on(element, id, action)` runs the action when the shortcut is pressed while the element holds the
focus. The action returns true when it handled the key. Name the same id as `shortcut` in a menu entry to show the
keys beside it:

```tsx
lifecycle.own(context.shortcuts.on(list, "delete-lane", () => focused().mapOr(lane => {
    removeLane(lane)
    return true
}, false)))
```

The studio's transport and undo keys keep working while the editor holds the focus.

## Lifecycle and scopes

`context.lifecycle` ends with the editor. Own every subscription with it, `lifecycle.own(...)` or
`lifecycle.ownAll(...)`, so nothing outlives the editor.

A part of the editor that comes and goes, such as the section of a selected tab, needs a lifetime of its own.
`context.scope()` returns a `PluginEditorContext.Scope`: its `context` is a context whose controls end when the scope
ends with `terminate`:

```tsx
const shown: { scope: Option<Terminable> } = {scope: Option.None}
lifecycle.own(selectedTab.catchupAndSubscribe(owner => {
    shown.scope.ifSome(scope => scope.terminate())
    const scope = context.scope()
    shown.scope = Option.wrap(scope)
    replaceChildren(section, sections[owner.getValue()](scope.context))
}))
```

## Workers

`context.wasmWorker(file)` starts one of the plugin's `editorWorkers` in a worker of its own, for heavy work off the
page. It ends with the editor. See [Workers](./09-workers.md).

## Development tools

`context.development` is true in a development build of the studio (localhost and dev.opendaw.studio). Use it for
tools meant for the plugin's developers, such as a menu entry that audits presets:

```tsx
ui.deviceMenu(() => context.development ? [{label: "Audit presets", action: openAudit}] : [], {last: true})
```
