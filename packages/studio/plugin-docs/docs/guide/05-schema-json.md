---
title: schema.json
group: Guide
order: 5
---

# schema.json

The data of the plugin: a list of box types. One is the device box, the one plugin.json names in `boxType`. A plugin
can own more box types, one box per lane or per step, which the device box collects. A project stores a device as
these boxes and nothing else.

```json
[
    {
        "type": "box",
        "class": {
            "name": "com.example.gain:MyGainDeviceBox",
            "fields": {
                "1": {"type": "pointer", "name": "host", "pointerType": "AudioEffectHost", "mandatory": true},
                "2": {"type": "int32", "name": "index", "constraints": "index", "unit": ""},
                "3": {"type": "string", "name": "label"},
                "4": {"type": "boolean", "name": "enabled", "value": true},
                "5": {"type": "boolean", "name": "minimized", "value": false},
                "10": {
                    "type": "float32", "name": "gain",
                    "pointerRules": {"accepts": ["Modulation", "Automation", "MIDIControl", "MacroMapping"], "mandatory": false},
                    "value": 0, "constraints": {"min": -24, "max": 24, "scaling": "linear"}, "unit": "dB",
                    "parameter": {"unit": "db", "fractionDigits": 1, "anchor": 0.5}
                }
            }
        },
        "pointerRules": {"accepts": ["Device", "Selection", "MetaData", "SideChain"], "mandatory": false},
        "tags": {"type": "device", "device-type": "audio-effect"}
    }
]
```

## The rules that never change

1. **Keys are forever.** A project stores fields by their key. Never reuse a key with another type, never renumber.
   Add new fields with new keys, mark old ones `"deprecated": true` (see [Migrations](./15-migrations.md)).
2. **Every box type name starts with the plugin id and a colon**: `com.example.gain:MyGainDeviceBox`,
   `com.example.steps:StepBox`.
3. **The device box keeps the common fields of its kind** (keys 1 to 5), exactly as listed below. openDAW refuses a
   plugin whose fields 1 to 5 differ. The plugin's own fields start at key 10.

## The device box per kind

Copy the fields 1 to 5, the box's `pointerRules` and its `tags` exactly.

| Kind | Field 1 `host` points to | Field 2 | Field 3 | 4 and 5 | Box accepts |
|---|---|---|---|---|---|
| `audio-effect` | `AudioEffectHost` | `index` (int32, `"index"`) | `label` (string) | `enabled`, `minimized` | `Device`, `Selection`, `MetaData`, `SideChain` |
| `midi-effect` | `MIDIEffectHost` | `index` (int32, `"index"`) | `label` (string) | `enabled`, `minimized` | `Device`, `Selection`, `MetaData` |
| `instrument` | `InstrumentHost` | `label` (string) | `icon` (string) | `enabled`, `minimized` | `Device`, `Selection`, `MetaData`, `SideChain` |

An instrument:

```json
"fields": {
    "1": {"type": "pointer", "name": "host", "pointerType": "InstrumentHost", "mandatory": true},
    "2": {"type": "string", "name": "label"},
    "3": {"type": "string", "name": "icon"},
    "4": {"type": "boolean", "name": "enabled", "value": true},
    "5": {"type": "boolean", "name": "minimized", "value": false}
}
```

### Tags

The device box carries `"type": "device"` and `"device-type"` with its kind. Two more tags are allowed:

| Tag | On | Meaning |
|---|---|---|
| `content` | instruments | `"notes"` (default) gives the device a note track, `"audio"` an audio track (an instrument that plays samples on the timeline) |
| `copyable` | every device | `false` keeps the device out of copy and paste |

The plugin's other box types carry no tags.

## Fields

Every field has a `type` and a `name`. Names are identifiers (`gain`, `lowShelf`). A name with hyphens is reached in
camel case (`low-shelf` as `lowShelf`). Keys are integers from 1 to 32767.

| `type` | Holds | Properties |
|---|---|---|
| `float32` | a number | `value` (default, or `"-Infinity"` for a silent decibel value), `unit`, `constraints`, `parameter` |
| `int32` | an integer | `value`, `unit`, `constraints`, `parameter` |
| `boolean` | true or false | `value`, `parameter` |
| `string` | text | `value`, `values` (the only values it takes, chosen from a list) |
| `bytes` | binary data | `value` |
| `pointer` | a reference to another box or field | `pointerType`, `mandatory`, `fallback` |
| `field` | a target other boxes point into (a collection) | `pointerRules` |
| `array` | a fixed number of elements | `element` (a field), `length` |
| `object` | a group of fields | `class` with `name` and `fields` |
| `reserved` | nothing, holds a retired key free | |

Every field can carry `"deprecated": true` (a retired field old projects still hold) and `description` (the
documentation scripts and the SDK show). `"script": false` keeps a field away from scripts (a migration's version
counter).

### Constraints

A number field needs constraints. They give its range and how a knob maps 0 to 1 onto it.

| `float32` constraints | Range |
|---|---|
| `{"min": 20, "max": 20000, "scaling": "exponential"}` | `min` to `max`, a knob moves exponentially |
| `{"min": 0, "max": 100, "scaling": "linear"}` | `min` to `max`, linear |
| `{"min": -72, "mid": -12, "max": 0, "scaling": "decibel"}` | decibels, `mid` sits at the knob's middle |
| `"unipolar"` | 0 to 1 |
| `"bipolar"` | -1 to 1 |
| `"decibel"` | -72 to 0 dB with -12 dB in the middle, minus infinity below |
| `"non-negative"`, `"positive"`, `"any"` | open ranges |

| `int32` constraints | Range |
|---|---|
| `{"min": 1, "max": 16}` | `min` to `max` |
| `{"values": [1, 2, 4, 8]}` | only these values |
| `{"length": 8}` | 0 to 7 |
| `"index"`, `"non-negative"` | 0 and up |
| `"positive"` | 1 and up |
| `"any"` | every integer |

### Units

`unit` is the text shown after the value: `"Hz"`, `"ms"`, `"s"`, `"dB"`, `"st"` (semitones), `"ct"` (cents), or `""`
for none. The value is shown as stored, with one exception: `"%"` shows the value times 100. A percentage is stored
from 0 to 1, so a feedback of 0 to 95 % is
`{"constraints": {"min": 0, "max": 0.95, "scaling": "linear"}, "unit": "%"}` and the DSP gets 0 to 0.95. The
constraints `"unipolar"` and `"bipolar"` show as percent on their own.

`parameter.unit` replaces the shown unit and leaves the field's `unit` for scripts. Decibel fields of the stock
devices show `"db"` there.

A choice of names is an `int32` from 0 to the last index with `parameter.labels`. `{"values": [1, 2, 4, 8]}` with
`labels` names a set of numbers that are not a sequence.

## Parameters

A `float32`, `int32` or `boolean` field becomes a parameter, a control that can be automated, modulated and mapped,
when its `pointerRules` accept `Automation`. Use these rules for every parameter:

```json
"pointerRules": {"accepts": ["Modulation", "Automation", "MIDIControl", "MacroMapping"], "mandatory": false}
```

The DSP binds a parameter and receives its value with automation and modulation applied
([The DSP](./06-dsp.md)). The editor reads it with `context.parameters.number(name)` or
`context.parameters.boolean(name)`. A field without these rules is a plain field: the editor writes it through
`context.fields`, the DSP observes it.

`parameter` refines how a parameter shows. Everything else follows from the field's constraints and unit.

| Property | Meaning |
|---|---|
| `name` | the display name, the field name otherwise. In a list `#` stands for the element's number |
| `curve` | `{"type": "power", "exponent": 2}` or `{"type": "center", "center": 50}`: where a knob's middle lands |
| `labels` | stepped values shown as names: `["Sine", "Triangle", "Saw"]` |
| `off` | the integer shown and typed as "Off" |
| `offset` | added to an integer to show it (1 shows 0 as "1") |
| `range` | `{"min": 0, "max": 65535}`: the knob's range of an integer with `"any"` constraints |
| `format` | `"frequency"` (Hz, kHz above 1000), `"bipolar-percent"` (-100 to 100 %), `"note"` (a key, 60 is C3), `"octaves"` (semitones in octaves) |
| `unitPrefix` | shown and typed with metric prefixes (ms, kHz) |
| `fractionDigits` | the digits after the point |
| `anchor` | the unit value (0 to 1) a knob's arc grows from, 0.5 for a bipolar knob |
| `reset` | what Reset restores when it is not the default, `"-Infinity"` for a silent decibel value |
| `unit` | the unit shown when it differs from the field's |
| `description` | the documentation scripts and the SDK show |
| `script` | the name scripts reach the field by, when the field's name is taken |
| `omit` | `true`: an automatable field that shows no parameter |

```json
"11": {
    "type": "float32", "name": "cutoff",
    "pointerRules": {"accepts": ["Modulation", "Automation", "MIDIControl", "MacroMapping"], "mandatory": false},
    "value": 1000, "constraints": {"min": 20, "max": 20000, "scaling": "exponential"}, "unit": "Hz",
    "parameter": {"format": "frequency", "description": "The cutoff frequency of the filter"}
},
"12": {
    "type": "int32", "name": "waveform",
    "pointerRules": {"accepts": ["Modulation", "Automation", "MIDIControl", "MacroMapping"], "mandatory": false},
    "value": 0, "constraints": {"min": 0, "max": 2}, "unit": "",
    "parameter": {"labels": ["Sine", "Triangle", "Saw"]}
},
"13": {"type": "boolean", "name": "sync", "value": true,
    "pointerRules": {"accepts": ["Modulation", "Automation", "MIDIControl", "MacroMapping"], "mandatory": false}}
```

## Nested fields

`object` groups fields, `array` repeats one. Paths join names with `.` and elements by their index:
`highPass.frequency`, `steps.3`, `patterns.1.length`.

```json
"20": {
    "type": "object", "name": "highPass",
    "class": {"name": "HighPass", "fields": {
        "1": {"type": "float32", "name": "frequency", "value": 20, "constraints": {"min": 20, "max": 2000, "scaling": "exponential"}, "unit": "Hz",
            "pointerRules": {"accepts": ["Modulation", "Automation", "MIDIControl", "MacroMapping"], "mandatory": false}},
        "2": {"type": "boolean", "name": "enabled", "value": false}
    }}
},
"21": {"type": "array", "name": "steps", "length": 16, "element": {"type": "boolean", "name": "step"}}
```

Limits: 16 levels deep, 65536 elements in an array, about a million values in a box.

## Pointers to the project

A `pointer` field refers to something of the project. These pointer types are the ones a plugin uses:

| `pointerType` | Refers to | Editor | DSP |
|---|---|---|---|
| `AudioFile` | a sample | `context.ui.sampleDropZone`, `context.ui.sampleTarget` | `abi::observe_sample` |
| `SoundfontFile` | a soundfont | `context.ui.soundfont` | `abi::observe_soundfont` |
| `Groove` | a groove of the project | `context.ui.grooveEditor`, `DefaultFactory` `grooveMenu` | `abi::observe_groove` |
| `SideChain` | an output to listen to | `DefaultFactory` `sidechainButton` | the sidechain input |
| `NeuralAmpModel` | a Neural Amp Modeler model | `context.ui.neuralAmpModel` | |

```json
"30": {"type": "pointer", "name": "sample", "pointerType": "AudioFile", "mandatory": false},
"31": {"type": "pointer", "name": "groove", "pointerType": "Groove", "mandatory": false, "fallback": false}
```

`"fallback": false` leaves the pointer empty when its target is deleted, instead of pointing at a replacement.

## The plugin's own boxes

A device with a variable number of parts (lanes, zones, steps) keeps one box per part. The device box has a `field`
the parts point into, each part box has a mandatory `pointer` to it and an `index`:

```json
[
    {
        "type": "box",
        "class": {"name": "com.example.steps:StepsDeviceBox", "fields": {
            "...": "fields 1 to 5",
            "10": {"type": "field", "name": "lanes", "pointerRules": {"accepts": ["EuclidLane"], "mandatory": false}}
        }},
        "...": "pointerRules and tags of the kind"
    },
    {
        "type": "box",
        "class": {"name": "com.example.steps:LaneBox", "fields": {
            "1": {"type": "pointer", "name": "device", "pointerType": "EuclidLane", "mandatory": true},
            "2": {"type": "int32", "name": "index", "constraints": "index", "unit": ""},
            "3": {"type": "float32", "name": "level", "value": 1, "constraints": "unipolar", "unit": "",
                "pointerRules": {"accepts": ["Modulation", "Automation", "MIDIControl", "MacroMapping"], "mandatory": false}}
        }}
    }
]
```

Pointer types are a fixed list of the host (the reference lists them). A plugin's collection uses one of them for its
own pair of `field` and `pointer`. The editor and the script module reach the parts with `context.boxes.collect`,
`append`, `move` and `remove`. `createBoxes` in [plugin.json](./04-plugin-json.md) gives a new device its first parts.
The DSP reads them as a table, see [Host Services in the DSP](./08-host-services.md).
