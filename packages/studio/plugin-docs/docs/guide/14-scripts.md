---
title: Scripts
group: Guide
order: 14
---

# Scripts

openDAW has a script editor that builds and changes projects with TypeScript. Its API is documented at
[https://opendaw.studio/docs/scripting/](https://opendaw.studio/docs/scripting/). A plugin's device takes part in
scripts like a stock device. Without any extra code, scripts reach every field of its schema by name. A plugin adds
more with an optional script module.

## Reaching the device by its key

Scripts name a plugin by the `key` of its plugin.json (see [plugin.json](./04-plugin-json.md)).

| Kind | Add one | Reach one |
|---|---|---|
| `instrument` | `project.addInstrumentUnit(key, unitProps, instrumentProps)` | `unit.instrument` |
| `audio-effect` | `unit.addAudioEffect(key, props, index)` | `unit.audioEffects` |
| `midi-effect` | `unit.addMIDIEffect(key, props, index)` | `unit.midiEffects` |

`unit.setInstrument(key, props)` replaces the instrument of a unit. A key of the wrong kind is refused:
`unit.addMIDIEffect` with the key of an audio effect throws.

The device gets the members every device has: `key`, `uuid`, `label`, `enabled`, `minimized`, `audioUnit` and
`remove()`, effects also `index` and `move(index)`, instruments also `icon`. openDAW keeps these itself, a plugin
does not declare them.

```ts
const project = await openDAW.getProject()
const unit = project.instrumentUnits[0]
// @ts-expect-error the script types list only the stock devices
const level = unit.addAudioEffect("Level", {gain: -6})
level.label = "Quiet"
project.openInStudio()
```

### Plugins from a file are untyped

The script editor's types list the stock devices only. A plugin installed from an `.odplug` file is missing from
them, and the editor refuses to run a script with a type error. Put `// @ts-expect-error` above every line that
names the plugin's key or one of its own members. `Reflect.get` and `Reflect.set` reach its members without an
error, and `String(effect.key)` compares its key:

```ts
const project = await openDAW.getProject()
project.instrumentUnits.forEach(unit => unit.audioEffects
    .filter(effect => String(effect.key) === "Level")
    .forEach(effect => Reflect.set(effect, "gain", Reflect.get(effect, "gain") - 3)))
project.openInStudio()
```

## Every schema field by its name

Without a script module, the device shows its schema fields as properties (see [schema.json](./05-schema-json.md)).

1. The property is the field's `name`, a hyphenated name in camel case (`low-cut` becomes `lowCut`). A number or
   boolean field with `parameter.script` is reached by that name instead (Arpeggio's `modeIndex` is `mode`). Use
   it also for a name openDAW already uses (`key`).
2. A field with `"script": false` is hidden (a migration's `version`). Deprecated and reserved fields are hidden.
3. `host`, `index`, `label`, `icon`, `enabled` and `minimized` are the common members above. An instrument has no
   `index` of its own, so an instrument field named `index` is the plugin's.
4. An object of plain fields is a nested object, a list of plain values or of such objects is a frozen array. The
   array cannot grow, its elements are written by index: `effect.levels[3] = 0.5`.
5. A pointer to a sample is a `Sample` or `null`, to a soundfont a `SoundfontFile` or `null`, to a groove a groove
   of the project or `null`, a side chain input a `SideChainSource` or `null`. The pointer schema's `script` names
   it when the field's own name does not fit.
6. A collection field (boxes of the plugin pointing into it) and a list holding pointers are not shown. A script
   module shows them.

Every write is checked like the stock devices':

1. A number must be a finite number (a decibel field also takes `-Infinity`). An integer field rounds it. A value
   outside the field's range is clamped into it. `"positive"` refuses zero and below, a field with `values` or
   `length` constraints refuses every other value.
2. A boolean must be a boolean, a string a string.
3. A string field with `values` takes only one of them.
4. A wrong type throws a `TypeError`, a refused value a `RangeError`, naming the property.

`props` of `addAudioEffect`, `addMIDIEffect` and `addInstrumentUnit` go through the same properties. An unknown
property throws.

## The script module

A plugin adds members to its device with a script module: `"script": "script.js"` in plugin.json, written in
`script/index.ts`. The kit bundles it into `script.js`. Its default export is a function of the type
`PluginScriptModule`:

```ts
import type {PluginScriptContext} from "@opendaw/studio-adapters"

export default (context: PluginScriptContext, facade: object): void => {
    Object.defineProperty(facade, "describe", {
        value: (): string => `${context.box.name} with ${context.collect(context.box.field("steps").unwrap("steps")).length} steps`
    })
}
```

openDAW calls it once for every device facade a script creates, after the schema fields are bound. `facade` is the
device as scripts see it. The module adds getters, setters and methods with `Object.defineProperty` or through
`context.bind`. A member it adds is not typed in the script editor either.

### Rules

1. Do not bind a field the schema already shows. openDAW refuses a name that is taken. Mark a field
   `"script": false` in schema.json when the module composes it itself (Arpeggio's step lists, Sampler's filter,
   Tidal's rate).
2. Every change goes through `context.edit`, except the accessors of `bind` and `choice`, which call it themselves.
   A change that throws inside `edit` undoes everything of that `edit`.
3. Check what a script passes. A value written with `field(...).setValue` is not checked like a bound accessor.
   Throw a `TypeError` or `RangeError` for a wrong value, as the stock devices do.
4. The module imports only `@opendaw/lib-std` from openDAW at runtime. `PluginScriptModules.Shared` lists it, the
   script worker hands its own copy to the module. Import other openDAW packages as types only
   (`import type`). Everything else the module imports is bundled into `script.js`.

### Loading

A script runs with the script modules of the plugins it uses: those whose key appears in quotes in the script text
(`"Level"`, `'Level'` or `` `Level` ``) and those the open project contains. A device of a plugin with a script
module that was not loaded stops the script with `The plugin '<id>' is not loaded for this script, name "<key>" in
the script text`. Name the key in the script to fix it.

### The sandbox

A script that runs with the script module of a plugin from a file runs in a sandboxed worker in a frame without the
studio's origin. It has no network and no storage of the studio. The openDAW API works as usual, it reaches the
studio through the host. Scripts that use only stock devices and plugins from a file without a script module run as
before. See [Packing, Installing and the Sandbox](./16-packing-installing-sandbox.md).

## PluginScriptContext

`PluginScriptContext` is what the module gets. Paths join schema names with `.` and list elements by their index
(`"lowShelf.gain"`, `"patterns.3.length"`). A box argument is the device box or one of the plugin's own boxes.

| Member | Use |
|---|---|
| `box` | the device box |
| `edit(procedure)` | runs `procedure` as part of the script's changes and returns its result |
| `bind(target, spec, redirect)` | defines one checked accessor on `target` per field of `spec` |
| `choice(target, key, field, values)` | an accessor that takes only one of `values` |
| `field(box, path)` | a plain field (number, boolean, string) by its path |
| `number(box, path)` | a number field by its path, throws for another type |
| `readGroove(box, path)` | the groove a groove pointer refers to, or `null` |
| `writeGroove(box, path, groove)` | points a groove pointer at a groove of the project, or at none with `null` |
| `readSample(box, path)` | the sample an audio file pointer refers to, or `null` |
| `writeSample(box, path, sample)` | points an audio file pointer at a sample, or at none with `null` |
| `fields` | the fields as an editor reaches them, `PluginEditorContext.Fields` |
| `boxes` | the plugin's boxes as an editor reaches them, `PluginEditorContext.Boxes` |
| `collect(field)` | the plugin's boxes pointing into a collection field, in index order |
| `append(name, field, procedure)` | a new box of one of the plugin's own types, last in the collection |
| `move(box, index)` | moves a collected box to `index`, the collection renumbered |
| `remove(box)` | deletes a collected box, the others close the gap |
| `cached(box, create)` | one object per box, the same on every call |
| `apply(target, props)` | writes `props` through the setters of `target`, an unknown property throws |

### bind

`bind` takes a `PluginScriptContext.Spec`: script names mapped to a field (`PluginScriptContext.Field`), to an array
of fields or specs, or to a nested spec. A field becomes a checked accessor, an array a frozen array, a nested spec
a nested object. Arpeggio binds its 64 steps as one list of objects:

```ts
import type {PluginScriptContext} from "@opendaw/studio-adapters"

const StepCount = 64
const StepLists: ReadonlyArray<readonly [string, string]> = [["kind", "stepKinds"], ["velocity", "stepVelocities"]]

export default (context: PluginScriptContext, facade: object): void => context.bind(facade, {
    steps: Array.from({length: StepCount}, (_, index) =>
        Object.fromEntries(StepLists.map(([name, list]) => [name, context.field(context.box, `${list}.${index}`)])))
})
```

A script then writes `effect.steps[4].velocity = 80`. The optional `redirect` picks the field an accessor reads and
writes at the moment it is used. Surgeon redirects the values of the selected pattern to its live controls:

```ts
context.bind(facade, {patterns: stored}, field => field === selectedField ? liveField : field)
```

### choice

`choice` binds a number that takes only some values, as its editor shows only those. Tidal's rate has 17 steps:

```ts
export default (context: PluginScriptContext, facade: object): void =>
    context.choice(facade, "rate", context.number(context.box, "rate"), Array.from({length: 17}, (_, index) => index))
```

### field and number

`field(box, path)` returns the field itself for reading and for writing inside `edit`. `number(box, path)` does the
same for a number field and throws for any other. Both throw for a path the box does not have or a field that is no
plain value.

```ts
Object.defineProperty(facade, "reset", {
    value: (): void => context.edit(() => context.number(context.box, "gain").setValue(0))
})
```

### Grooves and samples

`readGroove` and `readSample` return the groove or sample as scripts see them, `writeGroove` and `writeSample` take
one a script passed and change the pointer in one step. A sample that nothing uses any more is removed from the
project. Surgeon reaches the groove of each pattern this way, Sampler the sample of each zone:

```ts
Object.defineProperty(facade, "grooveOf", {
    value: (pattern: number): unknown => context.readGroove(context.box, `patterns.${pattern}.groove`)
})
Object.defineProperty(zone, "sample", {
    enumerable: true,
    get: () => context.readSample(box, "file"),
    set: (sample: unknown) => context.writeSample(box, "file", sample)
})
```

A pointer field the schema shows (step 5 above) needs none of this.

### Collections

A collection is a field of the device box that the plugin's own boxes point into, in index order. `collect` lists
them, `append`, `move` and `remove` change them inside `edit`. `append` refuses a box type that is not the plugin's
and a field that is no collection. `cached` keeps one facade per box, so a script compares them with `===`, and gives
it `uuid`, `box` and `attached` unless the object defines them. `apply` writes the `props` a script passed. A
plugin with a list of steps:

```ts
import type {PluginEditorContext, PluginScriptContext} from "@opendaw/studio-adapters"

export default (context: PluginScriptContext, facade: object): void => {
    const steps = context.box.field("steps").unwrap("steps")
    const stepOf = (box: PluginEditorContext.Box): object => context.cached(box, () => {
        const target = {}
        context.bind(target, {note: context.field(box, "note"), velocity: context.field(box, "velocity")})
        Object.defineProperty(target, "moveTo", {value: (index: number) => context.edit(() => context.move(box, index))})
        Object.defineProperty(target, "remove", {value: () => context.edit(() => context.remove(box))})
        return target
    })
    Object.defineProperty(facade, "steps", {enumerable: true, get: () => context.collect(steps).map(stepOf)})
    Object.defineProperty(facade, "addStep", {
        value: (props?: unknown): object => context.edit(() => context.apply(stepOf(
            context.append("com.example.steps:StepBox", steps, box => context.field(box, "note").setValue(60))), props))
    })
}
```

A script uses it like this:

```ts
// @ts-expect-error a plugin from a file is untyped
const sequencer = unit.addMIDIEffect("Steps")
sequencer.addStep({note: 64, velocity: 90})
sequencer.steps[0].moveTo(1)
```

### fields and boxes

`fields` and `boxes` are the same objects an editor gets (see [The Editor](./10-editor.md)). They let a plugin share
helpers between its editor and its script module. Sampler's zone and group helpers take `{device, fields, boxes}`
from either.

```ts
const access = {device: context.box, fields: context.fields, boxes: context.boxes}
```
