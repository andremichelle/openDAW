---
title: Migrations
group: Guide
order: 14
---

# Migrations

A project stores a device as the values of its schema fields, by their numeric keys. When a new version of a plugin
reads those values differently, a migration upgrades the boxes saved by an older version. It is optional:
`"migrate": "migrate.js"` in plugin.json, written in `migrate/index.ts`.

## Releasing a new version

1. Raise `version` in plugin.json.
2. A field key is forever. Never remove a key, never give it another type, never reuse it for another field. Add new
   fields with new keys. Projects saved with the older version open with the new one.
3. A field you no longer use is marked `"deprecated": true` (below), or replaced by `{"type": "reserved", "name": ""}`
   when its old value is not needed any more.
4. When old values mean something else now (a range changed, a list of choices was reordered), write a migration.

A change of `constraints` keeps the stored values as they are. openDAW does not clamp them into the new range when a
project opens, the migration brings them into it.

## When it runs

openDAW runs the migration when a project or a preset opens that holds boxes of the plugin. It is called once for
every box of the plugin's types, the device box and each of the plugin's own boxes. It runs again on boxes it has
already seen (a project opened twice, a preset dropped again), so it has to be safe to run twice.

## The migration module

The default export is a `PluginSandboxMigrations.Migrate`: a function of the context and the box.

```ts
import type {PluginSandboxMigrations} from "@opendaw/studio-adapters"

const migrate: PluginSandboxMigrations.Migrate = (context, box) => {
    if (box.name !== "com.example.tremolo:TremoloDeviceBox") {return}
    const depth = context.field(box, "depth")
    const value = depth.getValue()
    if (typeof value === "number" && value > 0.9) {depth.setValue(0.9)}
}

export default migrate
```

`box` is a `PluginSandboxMigrations.Target`: `name` is the box type, `uuid` the box's uuid as text. Check `name`
first when the plugin has more than one box type.

## The context

`PluginSandboxMigrations.Context` has three members.

| Member | Use |
|---|---|
| `field(box, path)` | a `PluginSandboxMigrations.FieldHandle` of the box's field at `path` |
| `remapAutomation(field, map)` | maps every automation value of a parameter, unit values (0 to 1) in and out |
| `remapModulations(field, depth)` | maps the depth of every modulation aimed at a parameter, -1 to 1 in and out |

### field

`field(box, path)` takes the `box` the migration was called with and a path of schema names joined with `.`, list
elements by their index (`"highPass.frequency"`, `"steps.3"`). A hyphenated name is written in camel case
(`mode-index` is `"modeIndex"`). Deprecated fields are included. Only plain values are reachable: numbers, booleans,
strings and bytes. Pointers are not. It throws for another box and for a path the box does not have.

A `FieldHandle` has:

1. `path`, the path it was asked for.
2. `getValue()`, the value the project holds, or the one the migration wrote. Its type is
   `PluginSandboxMigrations.Value`: a number, a boolean, a string, or bytes as an array of numbers from -128 to 127.
3. `setValue(value)`, writes a value of the field's own type. A value of another type fails the migration of the box.
   The value is written as it is, keep it inside the field's range.

`getValue()` returns the union type, so narrow it before you compute with it:

```ts
const value = handle.getValue()
if (typeof value === "number") {handle.setValue(value * 100.0)}
```

### remapAutomation

Automation stores unit values, the position of a value inside the field's range from 0 to 1. When the range of a
parameter changes, `remapAutomation(field, map)` maps every automation event of it. `map` gets the old unit value and
returns the new one. Write the new unit value from what the old one meant:

```ts
// old range 0..2, new range 0..4, the value itself kept
context.remapAutomation(shape, unit => Math.round(unit * 2) / 4)
```

A range that only scales with the values keeps the unit values. Going from 0..1 to 0..100 and multiplying the value
by 100 leaves 0.5 at 0.5, so no remap is needed.

### remapModulations

A modulation aimed at a parameter has a depth from -1 to 1, measured in the parameter's unit range.
`remapModulations(field, depth)` maps the depth of every modulation aimed at the field, and the automation of those
depths along with it. Scale it like the unit values:

```ts
context.remapModulations(shape, depth => depth * 2 / 4)
```

Both maps must return a finite number for every input, otherwise the migration of the box fails. Calling a remap
twice on one field applies the second map to the result of the first.

## The sandbox

A plugin from a file runs its migration in a hidden frame without the studio's origin. It has no network and no
storage of the studio, and it does not see the project. openDAW sends it a copy of each box's values and the
automation and modulation values aimed at its fields, then writes back the values the migration set and the
automation and modulation values it mapped.

This decides what a migration can do:

1. It reads and writes the plain values of the box it was called with, nothing else. It cannot read the device box
   while it migrates one of the plugin's own boxes. Give that box its own `version` field when it needs one.
2. It cannot create, delete or move boxes or pointers. Automation and modulation stay on the field they target, so
   keep a parameter's key when its range changes and remap it.
3. It is synchronous. Changes after a `Promise` resolves are lost.
4. It answers within 5 seconds.
5. The kit bundles everything it imports into `migrate.js`. Import openDAW types with `import type`.

## Deterministic and safe to run twice

openDAW may ask about the same box more than once and remembers answers by the box's values. The migration must give
the same answer for the same values, with no randomness and no clock. It must change nothing the second time.

Keep a version field for that:

```json
"99": {"type": "int32", "name": "version", "constraints": "any", "unit": "", "script": false}
```

Its default is 0, so a box saved before the field existed loads as version 0. `"create": {"version": 2}` in
plugin.json gives a new device the current version (see [plugin.json](./04-plugin-json.md)). `"script": false`
hides it from scripts. The migration checks the version, upgrades one step at a time and sets the version after each
step. A second run finds the current version and does nothing.

A migration that only clamps a value into its range, like the one above, is safe to run twice without a version.

## Deprecated fields

`"deprecated": true` on a field keeps its key taken and its value readable:

1. A project saved before loads the stored value into it, a new box holds the schema's default.
2. openDAW never saves it again. After the next save the value is gone.
3. Scripts, the editor's generic controls and the DSP module do not see it.
4. The migration reads it with `field(box, path).getValue()` and copies its value into the new field. `setValue` on
   it is allowed in a migration, to clear it.

```json
"13": {"type": "boolean", "name": "stereo", "value": false, "deprecated": true},
"14": {"type": "int32", "name": "mode", "value": 0, "constraints": {"min": 0, "max": 2}, "unit": ""}
```

Use it for plain fields whose type or meaning changed. A parameter keeps its key, because its automation and
modulation cannot move to another field.

## Failures

When a migration throws, does not answer in time or writes a value of the wrong type, openDAW logs the error, shows
`<box type> could not be updated to this version and may sound different` and opens the project anyway. A box whose
migration threw keeps its old values. A box whose answer failed while it was written back may be updated in part.

## A complete example

A tremolo in version 1.0.0 had these fields:

1. `depth` (key 11), a parameter from 0 to 1 (`"constraints": "unipolar"`).
2. `shape` (key 12), a parameter from 0 to 2: Sine, Triangle, Square.
3. `stereo` (key 13), a boolean: both channels in phase or not.

Version 2.0.0 lets depth reach 200 %, adds two shapes and replaces `stereo` by a `mode` with three choices.

The schema of 2.0.0, its own fields:

```json
"11": {
    "type": "float32", "name": "depth",
    "pointerRules": {"accepts": ["Modulation", "Automation", "MIDIControl", "MacroMapping"], "mandatory": false},
    "value": 0.5, "constraints": {"min": 0, "max": 2, "scaling": "linear"}, "unit": "%"
},
"12": {
    "type": "int32", "name": "shape",
    "pointerRules": {"accepts": ["Modulation", "Automation", "MIDIControl", "MacroMapping"], "mandatory": false},
    "value": 0, "constraints": {"min": 0, "max": 4}, "unit": "",
    "parameter": {"labels": ["Sine", "Triangle", "Square", "Saw", "Random"]}
},
"13": {"type": "boolean", "name": "stereo", "value": false, "deprecated": true},
"14": {"type": "int32", "name": "mode", "value": 0, "constraints": {"min": 0, "max": 2}, "unit": "",
    "parameter": {"labels": ["Mono", "Stereo", "Ping Pong"]}},
"99": {"type": "int32", "name": "version", "constraints": "any", "unit": "", "script": false}
```

plugin.json:

```json
"version": "2.0.0",
"migrate": "migrate.js",
"create": {"version": 1}
```

The new shapes come after the old ones, so a stored shape keeps its value. Its unit value changes, because the
range grew from 0..2 to 0..4. A stored depth keeps its value too (the unit `%` shows 0.4 as 40 %), and its unit value
halves, because the range grew from 0..1 to 0..2.

`migrate/index.ts`:

```ts
import type {PluginSandboxMigrations} from "@opendaw/studio-adapters"

const DeviceBox = "com.example.tremolo:TremoloDeviceBox"
const OldShapeMax = 2
const NewShapeMax = 4

const migrate: PluginSandboxMigrations.Migrate = (context, box) => {
    if (box.name !== DeviceBox) {return}
    const version = context.field(box, "version")
    if (version.getValue() !== 0) {return}
    const depth = context.field(box, "depth")
    context.remapAutomation(depth, unit => Math.min(Math.max(unit, 0.0), 1.0) / 2)
    context.remapModulations(depth, amount => amount / 2)
    const shape = context.field(box, "shape")
    context.remapAutomation(shape, unit => Math.round(Math.min(Math.max(unit, 0.0), 1.0) * OldShapeMax) / NewShapeMax)
    context.remapModulations(shape, amount => amount * OldShapeMax / NewShapeMax)
    const stereo = context.field(box, "stereo")
    context.field(box, "mode").setValue(stereo.getValue() === true ? 1 : 0)
    stereo.setValue(false)
    version.setValue(1)
}

export default migrate
```

What happens to a box saved with 1.0.0:

1. `version` is 0, the box was saved before the field existed.
2. A depth of 0.4 stays 0.4 (40 %). Its automation event at unit 1.0 (100 % of 0..1) becomes 0.5 (100 % of 0..2),
   its modulation depths halve.
3. A shape of 2 (Square) stays 2. Its automation event at unit 1.0 (Square of 0..2) becomes 0.5 (Square of 0..4).
4. `stereo` true becomes `mode` 1 (Stereo).
5. `version` becomes 1. A second run returns at the version check.

A new 2.0.0 device starts with version 1 from `create` and is never migrated. The next release that needs a migration
adds a step `if (version.getValue() === 1) {... version.setValue(2)}` after this one and raises `create` to 2.
